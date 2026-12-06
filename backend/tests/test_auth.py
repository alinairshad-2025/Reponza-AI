"""Sign up, sign in, tokens, and who may see which project."""
import io
import os
import tempfile
import zipfile

os.environ.setdefault("DATA_DIR", tempfile.mkdtemp())

from fastapi.testclient import TestClient  # noqa: E402

from app import config  # noqa: E402
from app.main import app  # noqa: E402
from app.services import accounts  # noqa: E402

GOOD = {"name": "Alina Irshad", "email": "alina@example.com", "password": "longenough1"}


def fresh():
    return TestClient(app)


def signup(client, **over):
    return client.post("/api/auth/signup", json={**GOOD, **over})


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


def zip_bytes():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("demo-main/app.py", "print('hi')\n")
    return buf.getvalue()


def test_signup_returns_token_and_user_without_password():
    r = signup(fresh(), email="a1@example.com")
    assert r.status_code == 201
    body = r.json()
    assert body["user"]["name"] == "Alina Irshad" and body["user"]["email"] == "a1@example.com"
    assert set(body["user"]) == {"id", "name", "email"}   # no password, no hash
    assert body["token"]


def test_password_is_stored_hashed():
    signup(fresh(), email="hash@example.com", password="secret-pass-1")
    from app import db
    with db.connect() as conn:
        stored = conn.execute("SELECT password_hash FROM users WHERE email = ?", ("hash@example.com",)).fetchone()[0]
    assert "secret-pass-1" not in stored and stored.startswith("scrypt$")


def test_signup_rejects_bad_input():
    c = fresh()
    assert signup(c, email="nope").status_code == 400
    assert signup(c, email="b@example.com", password="short").status_code == 400
    assert signup(c, email="c@example.com", name="   ").status_code == 400
    assert signup(c, email="d@example.com", name="x" * 61).status_code == 400
    assert signup(c, email="e@example.com", password="x" * 129).status_code == 400


def test_duplicate_email_is_refused_even_with_different_case():
    c = fresh()
    assert signup(c, email="dup@example.com").status_code == 201
    r = signup(c, email="  DUP@Example.com ")
    assert r.status_code == 409 and "already exists" in r.json()["detail"]


def test_login_works_and_email_is_case_insensitive():
    c = fresh()
    signup(c, email="login@example.com")
    r = c.post("/api/auth/login", json={"email": "LOGIN@example.com", "password": GOOD["password"]})
    assert r.status_code == 200 and r.json()["user"]["email"] == "login@example.com"


def test_wrong_password_and_unknown_email_give_the_same_message():
    c = fresh()
    signup(c, email="same@example.com")
    a = c.post("/api/auth/login", json={"email": "same@example.com", "password": "wrong-password"})
    b = c.post("/api/auth/login", json={"email": "nobody@example.com", "password": "wrong-password"})
    assert a.status_code == b.status_code == 401
    assert a.json()["detail"] == b.json()["detail"] == "Wrong email or password."


def test_too_many_wrong_attempts_slow_down():
    c = fresh()
    signup(c, email="lock@example.com")
    for _ in range(config.LOGIN_ATTEMPTS):
        assert c.post("/api/auth/login", json={"email": "lock@example.com", "password": "bad-password"}).status_code == 401
    r = c.post("/api/auth/login", json={"email": "lock@example.com", "password": GOOD["password"]})
    assert r.status_code == 429


def test_me_needs_a_valid_token():
    c = fresh()
    token = signup(c, email="me@example.com").json()["token"]
    assert c.get("/api/auth/me").status_code == 401
    assert c.get("/api/auth/me", headers=bearer("garbage")).status_code == 401
    r = c.get("/api/auth/me", headers=bearer(token))
    assert r.status_code == 200 and r.json()["user"]["email"] == "me@example.com"


def test_token_for_a_deleted_or_tampered_account_is_refused():
    c = fresh()
    token = signup(c, email="tamper@example.com").json()["token"]
    assert c.get("/api/auth/me", headers=bearer(token[:-3] + "abc")).status_code == 401
    assert c.get("/api/auth/me", headers=bearer(accounts.make_token("no-such-user"))).status_code == 401


def test_api_needs_sign_in():
    c = fresh()
    assert c.get("/api/practice/status").status_code == 401
    assert c.post("/api/projects/github", json={"url": "https://github.com/a/b"}).status_code == 401
    assert c.get("/api/projects/" + "a" * 32 + "/tree").status_code == 401
    assert c.get("/api/health").status_code == 200  # the health check stays open


def test_a_project_belongs_to_the_person_who_made_it():
    owner, other = fresh(), fresh()
    owner.headers.update(bearer(signup(owner, email="owner@example.com").json()["token"]))
    other.headers.update(bearer(signup(other, email="other@example.com").json()["token"]))
    r = owner.post("/api/projects/zip", files={"file": ("demo.zip", zip_bytes(), "application/zip")})
    assert r.status_code == 201
    pid = r.json()["project_id"]
    assert owner.get(f"/api/projects/{pid}/tree").status_code == 200
    for path in ("tree", "overview", "index/status"):
        assert other.get(f"/api/projects/{pid}/{path}").status_code == 404
    assert other.post(f"/api/projects/{pid}/ask", json={"question": "hi"}).status_code == 404
    assert other.delete(f"/api/projects/{pid}").status_code == 404
    assert owner.delete(f"/api/projects/{pid}").status_code == 204
