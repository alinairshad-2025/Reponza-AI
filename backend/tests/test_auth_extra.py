"""Sign in with Google, and forgot / reset password."""
import os
import tempfile
import time

import pytest

os.environ.setdefault("DATA_DIR", tempfile.mkdtemp())

from fastapi.testclient import TestClient  # noqa: E402

from app import config, db  # noqa: E402
from app.main import app  # noqa: E402
from app.services import accounts, mailer  # noqa: E402


def fresh():
    return TestClient(app)


def signup(client, email, password="longenough1", name="Alina"):
    return client.post("/api/auth/signup", json={"name": name, "email": email, "password": password})


def login(client, email, password):
    return client.post("/api/auth/login", json={"email": email, "password": password})


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


# ---------------- Google ----------------
@pytest.fixture()
def google(monkeypatch):
    """Pretend Google says whatever `claims` holds, and that the server has a client id."""
    claims = {"sub": "g-100", "email": "gina@example.com", "email_verified": True, "name": "Gina Google"}
    monkeypatch.setattr(config, "GOOGLE_CLIENT_ID", "client-id.apps.googleusercontent.com")
    monkeypatch.setattr("google.oauth2.id_token.verify_oauth2_token", lambda *a, **k: dict(claims))
    return claims


def test_config_tells_the_page_whether_google_is_set_up(monkeypatch):
    monkeypatch.setattr(config, "GOOGLE_CLIENT_ID", "")
    assert fresh().get("/api/auth/config").json() == {"google_client_id": None}
    monkeypatch.setattr(config, "GOOGLE_CLIENT_ID", "abc")
    assert fresh().get("/api/auth/config").json() == {"google_client_id": "abc"}


def test_google_creates_an_account_and_returns_a_token(google):
    c = fresh()
    r = c.post("/api/auth/google", json={"credential": "tok"})
    assert r.status_code == 200
    body = r.json()
    assert body["user"]["email"] == "gina@example.com" and body["user"]["name"] == "Gina Google"
    assert c.get("/api/auth/me", headers=bearer(body["token"])).status_code == 200


def test_google_signing_in_again_gives_the_same_account(google):
    c = fresh()
    first = c.post("/api/auth/google", json={"credential": "tok"}).json()["user"]
    second = c.post("/api/auth/google", json={"credential": "tok"}).json()["user"]
    assert first["id"] == second["id"]


def test_google_links_to_an_existing_password_account_with_the_same_email(google):
    google.update(sub="g-200", email="both@example.com")
    c = fresh()
    mine = signup(c, "both@example.com", "my-own-password").json()["user"]
    via_google = c.post("/api/auth/google", json={"credential": "tok"}).json()["user"]
    assert via_google["id"] == mine["id"]
    assert login(c, "both@example.com", "my-own-password").status_code == 200  # the password still works


def test_google_only_account_has_no_usable_password(google):
    google.update(sub="g-300", email="onlygoogle@example.com")
    c = fresh()
    c.post("/api/auth/google", json={"credential": "tok"})
    assert login(c, "onlygoogle@example.com", "!").status_code == 401
    assert login(c, "onlygoogle@example.com", "anything-else").status_code == 401


def test_google_refuses_an_unverified_email(google):
    google["email_verified"] = False
    r = fresh().post("/api/auth/google", json={"credential": "tok"})
    assert r.status_code == 401 and "not verified" in r.json()["detail"]


def test_google_refuses_a_token_that_does_not_check_out(monkeypatch):
    monkeypatch.setattr(config, "GOOGLE_CLIENT_ID", "client-id")
    def bad(*a, **k):
        raise ValueError("Token used too late")
    monkeypatch.setattr("google.oauth2.id_token.verify_oauth2_token", bad)
    r = fresh().post("/api/auth/google", json={"credential": "forged"})
    assert r.status_code == 401 and fresh().get("/api/auth/me").status_code == 401


def test_google_says_so_when_it_is_not_set_up(monkeypatch):
    monkeypatch.setattr(config, "GOOGLE_CLIENT_ID", "")
    assert fresh().post("/api/auth/google", json={"credential": "x"}).status_code == 503


# ---------------- forgot / reset password ----------------
@pytest.fixture()
def outbox(monkeypatch):
    sent = []
    monkeypatch.setattr(mailer, "send_email", lambda to, subject, body: sent.append({"to": to, "subject": subject, "body": body}))
    return sent


def token_from(mail):
    return mail["body"].split("?reset=")[1].split()[0]


def test_forgot_answers_the_same_for_unknown_and_known_emails(outbox):
    c = fresh()
    signup(c, "known@example.com")
    a = c.post("/api/auth/forgot", json={"email": "known@example.com"})
    b = c.post("/api/auth/forgot", json={"email": "nobody@example.com"})
    assert a.status_code == b.status_code == 200 and a.json() == b.json() == {"ok": True}
    assert [m["to"] for m in outbox] == ["known@example.com"]      # only the real account got an email
    assert "?reset=" in outbox[0]["body"] and str(config.RESET_MINUTES) in outbox[0]["body"]


def test_reset_changes_the_password_once(outbox):
    c = fresh()
    signup(c, "reset@example.com", "old-password-1")
    c.post("/api/auth/forgot", json={"email": "reset@example.com"})
    token = token_from(outbox[0])
    assert c.post("/api/auth/reset", json={"token": token, "password": "brand-new-pass"}).status_code == 200
    assert login(c, "reset@example.com", "old-password-1").status_code == 401
    assert login(c, "reset@example.com", "brand-new-pass").status_code == 200
    again = c.post("/api/auth/reset", json={"token": token, "password": "another-pass-9"})
    assert again.status_code == 400 and "invalid or has expired" in again.json()["detail"]


def test_reset_signs_out_logins_made_before_it(outbox):
    c = fresh()
    old = signup(c, "old@example.com", "old-password-1").json()["token"]
    c.post("/api/auth/forgot", json={"email": "old@example.com"})
    time.sleep(1.1)  # token times are whole seconds
    c.post("/api/auth/reset", json={"token": token_from(outbox[0]), "password": "brand-new-pass"})
    assert c.get("/api/auth/me", headers=bearer(old)).status_code == 401
    fresh_token = login(c, "old@example.com", "brand-new-pass").json()["token"]
    assert c.get("/api/auth/me", headers=bearer(fresh_token)).status_code == 200


def test_reset_rejects_bad_tokens_and_weak_passwords(outbox):
    c = fresh()
    signup(c, "weak@example.com")
    c.post("/api/auth/forgot", json={"email": "weak@example.com"})
    token = token_from(outbox[0])
    assert c.post("/api/auth/reset", json={"token": "made-up", "password": "brand-new-pass"}).status_code == 400
    assert c.post("/api/auth/reset", json={"token": "", "password": "brand-new-pass"}).status_code == 400
    assert c.post("/api/auth/reset", json={"token": token, "password": "short"}).status_code == 400
    assert c.post("/api/auth/reset", json={"token": token, "password": "brand-new-pass"}).status_code == 200  # still valid after the failed tries


def test_an_expired_link_does_not_work(outbox):
    c = fresh()
    signup(c, "late@example.com")
    c.post("/api/auth/forgot", json={"email": "late@example.com"})
    with db.connect() as conn:
        conn.execute("UPDATE password_resets SET expires_at = ?", (int(time.time()) - 5,))
    r = c.post("/api/auth/reset", json={"token": token_from(outbox[0]), "password": "brand-new-pass"})
    assert r.status_code == 400


def test_only_the_newest_link_works(outbox):
    c = fresh()
    signup(c, "twice@example.com")
    c.post("/api/auth/forgot", json={"email": "twice@example.com"})
    c.post("/api/auth/forgot", json={"email": "twice@example.com"})
    first, second = token_from(outbox[0]), token_from(outbox[1])
    assert c.post("/api/auth/reset", json={"token": first, "password": "brand-new-pass"}).status_code == 400
    assert c.post("/api/auth/reset", json={"token": second, "password": "brand-new-pass"}).status_code == 200


def test_the_link_token_is_not_stored_as_it_was_sent(outbox):
    c = fresh()
    signup(c, "stored@example.com")
    c.post("/api/auth/forgot", json={"email": "stored@example.com"})
    token = token_from(outbox[0])
    with db.connect() as conn:
        stored = [row[0] for row in conn.execute("SELECT token_hash FROM password_resets")]
    assert token not in stored and len(stored) >= 1


def test_too_many_reset_requests_are_refused(outbox):
    c = fresh()
    for _ in range(config.RESET_REQUESTS):
        assert c.post("/api/auth/forgot", json={"email": "spam@example.com"}).status_code == 200
    assert c.post("/api/auth/forgot", json={"email": "spam@example.com"}).status_code == 429


def test_a_google_only_person_can_set_a_password_through_reset(google, outbox):
    google.update(sub="g-400", email="gset@example.com")
    c = fresh()
    c.post("/api/auth/google", json={"credential": "tok"})
    c.post("/api/auth/forgot", json={"email": "gset@example.com"})
    assert c.post("/api/auth/reset", json={"token": token_from(outbox[0]), "password": "now-i-have-one"}).status_code == 200
    assert login(c, "gset@example.com", "now-i-have-one").status_code == 200


def test_without_smtp_settings_the_link_is_printed_for_the_developer(monkeypatch, caplog):
    monkeypatch.setattr(config, "SMTP_HOST", "")
    with caplog.at_level("WARNING", logger="reponza.mail"):
        mailer.send_email("someone@example.com", "Hello", "Open http://localhost:5173/?reset=abc")
    assert "?reset=abc" in caplog.text and "NOT sent" in caplog.text
