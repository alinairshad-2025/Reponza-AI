"""Accounts: password hashing, login tokens and project ownership.

Passwords are never stored: only a salted scrypt hash (standard library). A login token is a signed
JWT that holds the user id and an expiry; the server checks the signature on every request."""
import base64
import hashlib
import hmac
import re
import secrets
import time
import uuid
from datetime import datetime, timedelta, timezone

import jwt

from app import config, db

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]{2,}$")
MIN_PASSWORD = 8
MAX_PASSWORD = 128


class AccountError(Exception):
    """A problem the person can fix; `status_code` says which kind (400 bad input, 401 wrong login, 409 taken, 429 slow down)."""

    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.status_code = status_code


# ---------- passwords ----------
_N, _R, _P = 2**14, 8, 1


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=_N, r=_R, p=_P)
    return "scrypt${}${}${}${}${}".format(_N, _R, _P, base64.b64encode(salt).decode(), base64.b64encode(digest).decode())


def verify_password(password: str, stored: str) -> bool:
    try:
        _, n, r, p, salt, digest = stored.split("$")
        expected = base64.b64decode(digest)
        actual = hashlib.scrypt(password.encode(), salt=base64.b64decode(salt), n=int(n), r=int(r), p=int(p), dklen=len(expected))
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(actual, expected)


_DUMMY_HASH = hash_password("not-a-real-password")  # so an unknown email takes as long to check as a known one


# ---------- tokens ----------
def _secret() -> str:
    if config.AUTH_SECRET:
        return config.AUTH_SECRET
    path = config.DATA_DIR / ".auth_secret"
    if not path.exists():
        path.write_text(secrets.token_hex(32))
    return path.read_text().strip()


def make_token(user_id: str) -> str:
    now = datetime.now(timezone.utc)
    payload = {"sub": user_id, "iat": now, "exp": now + timedelta(days=config.TOKEN_DAYS)}
    return jwt.encode(payload, _secret(), algorithm="HS256")


def read_token(token: str) -> tuple[str, int] | None:
    """(user id, time it was issued) for a genuine, unexpired token, else None."""
    try:
        data = jwt.decode(token, _secret(), algorithms=["HS256"])
    except jwt.PyJWTError:
        return None
    return (data["sub"], int(data.get("iat", 0))) if data.get("sub") else None


def user_id_from_token(token: str) -> str | None:
    found = read_token(token)
    return found[0] if found else None


# ---------- users ----------
def public(user) -> dict:
    return {"id": user["id"], "name": user["name"], "email": user["email"]}


def normalize_email(email: str) -> str:
    return (email or "").strip().lower()


def check_signup(name: str, email: str, password: str) -> tuple[str, str]:
    name = " ".join((name or "").split())
    if not name:
        raise AccountError("Please enter your name.")
    if len(name) > 60:
        raise AccountError("Your name is too long (60 characters at most).")
    email = normalize_email(email)
    if not EMAIL_RE.match(email) or len(email) > 254:
        raise AccountError("Please enter a valid email address.")
    check_password(password)
    return name, email


def check_password(password: str) -> None:
    if len(password or "") < MIN_PASSWORD:
        raise AccountError(f"Your password needs at least {MIN_PASSWORD} characters.")
    if len(password) > MAX_PASSWORD:
        raise AccountError(f"Your password is too long ({MAX_PASSWORD} characters at most).")


def create_user(name: str, email: str, password: str):
    name, email = check_signup(name, email, password)
    user_id = uuid.uuid4().hex
    with db.connect() as conn:
        if conn.execute("SELECT 1 FROM users WHERE email = ?", (email,)).fetchone():
            raise AccountError("An account with this email already exists. Try signing in.", 409)
        conn.execute(
            "INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)",
            (user_id, name, email, hash_password(password), datetime.now(timezone.utc).isoformat()),
        )
        return conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()


def get_user(user_id: str):
    with db.connect() as conn:
        return conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()


_attempts: dict[str, list[float]] = {}


def _check_not_locked(key: str) -> None:
    now = time.time()
    recent = [t for t in _attempts.get(key, []) if now - t < config.LOGIN_WINDOW_SEC]
    _attempts[key] = recent
    if len(recent) >= config.LOGIN_ATTEMPTS:
        raise AccountError("Too many wrong attempts. Please wait a few minutes and try again.", 429)


def login(email: str, password: str, client: str = ""):
    email = normalize_email(email)
    key = f"{client}|{email}"
    _check_not_locked(key)
    with db.connect() as conn:
        user = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
    ok = verify_password(password or "", user["password_hash"] if user else _DUMMY_HASH)
    if not user or not ok:
        _attempts.setdefault(key, []).append(time.time())
        raise AccountError("Wrong email or password.", 401)
    _attempts.pop(key, None)
    return user


# ---------- who owns which project ----------
def register_project(project_id: str, user_id: str) -> None:
    with db.connect() as conn:
        conn.execute(
            "INSERT INTO project_owners (project_id, user_id) VALUES (?, ?) "
            "ON CONFLICT (project_id) DO UPDATE SET user_id = excluded.user_id",
            (project_id, user_id),
        )


def owns_project(project_id: str, user_id: str) -> bool:
    with db.connect() as conn:
        row = conn.execute("SELECT 1 FROM project_owners WHERE project_id = ? AND user_id = ?", (project_id, user_id)).fetchone()
    return row is not None


def unregister_project(project_id: str) -> None:
    with db.connect() as conn:
        conn.execute("DELETE FROM project_owners WHERE project_id = ?", (project_id,))


# ---------- sign in with Google ----------
def verify_google_token(credential: str) -> dict:
    """Ask Google's public keys whether this sign-in token is genuine and meant for this app."""
    if not config.GOOGLE_CLIENT_ID:
        raise AccountError("Google sign-in is not set up on this server.", 503)
    try:
        from google.auth.transport import requests as google_requests
        from google.oauth2 import id_token

        info = id_token.verify_oauth2_token(credential or "", google_requests.Request(), config.GOOGLE_CLIENT_ID)
    except ValueError:
        raise AccountError("Google sign-in failed. Please try again.", 401)
    except Exception:
        raise AccountError("Could not reach Google to check the sign-in. Please try again.", 503)
    if not info.get("email_verified") or not info.get("email") or not info.get("sub"):
        raise AccountError("Your Google email address is not verified.", 401)
    return info


def login_with_google(credential: str):
    """Sign in (or sign up) with a Google token. A Google email that already has an account is linked to it."""
    info = verify_google_token(credential)
    sub, email = str(info["sub"]), normalize_email(info["email"])
    name = " ".join((info.get("name") or email.split("@")[0]).split())[:60] or "Reponza user"
    with db.connect() as conn:
        user = conn.execute("SELECT * FROM users WHERE google_sub = ?", (sub,)).fetchone()
        if not user:
            user = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
            if user:
                conn.execute("UPDATE users SET google_sub = ? WHERE id = ?", (sub, user["id"]))
            else:
                user_id = uuid.uuid4().hex
                # "!" can never match a real password hash: this account signs in with Google (or sets a password via "forgot password")
                conn.execute(
                    "INSERT INTO users (id, name, email, password_hash, created_at, google_sub) VALUES (?, ?, ?, '!', ?, ?)",
                    (user_id, name, email, datetime.now(timezone.utc).isoformat(), sub),
                )
        return conn.execute("SELECT * FROM users WHERE email = ? OR google_sub = ?", (email, sub)).fetchone()


# ---------- forgot password ----------
def _hash_reset(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def request_reset(email: str, client: str = ""):
    """(user, token) when this email has an account, else None. Too many requests for one address: 429."""
    email = normalize_email(email)
    key = f"reset|{client}|{email}"
    now = time.time()
    recent = [t for t in _attempts.get(key, []) if now - t < config.LOGIN_WINDOW_SEC]
    if len(recent) >= config.RESET_REQUESTS:
        _attempts[key] = recent
        raise AccountError("Too many reset requests. Please wait a few minutes and try again.", 429)
    _attempts[key] = recent + [now]
    with db.connect() as conn:
        user = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
        if not user:
            return None
        conn.execute("DELETE FROM password_resets WHERE user_id = ?", (user["id"],))  # only the newest link works
        token = secrets.token_urlsafe(32)
        conn.execute(
            "INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
            (_hash_reset(token), user["id"], int(now) + config.RESET_MINUTES * 60),
        )
    return user, token


def reset_password(token: str, new_password: str) -> None:
    check_password(new_password)
    bad = AccountError("This reset link is invalid or has expired. Please ask for a new one.")
    if not token:
        raise bad
    with db.connect() as conn:
        row = conn.execute("SELECT * FROM password_resets WHERE token_hash = ?", (_hash_reset(token),)).fetchone()
        if not row or row["used"] or row["expires_at"] < time.time():
            raise bad
        conn.execute(
            "UPDATE users SET password_hash = ?, pw_changed_at = ? WHERE id = ?",
            (hash_password(new_password), int(time.time()), row["user_id"]),
        )
        conn.execute("DELETE FROM password_resets WHERE user_id = ?", (row["user_id"],))  # the link works once
