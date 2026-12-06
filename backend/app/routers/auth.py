from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from pydantic import BaseModel

from app import config
from app.security import current_user
from app.services import accounts, mailer

router = APIRouter(prefix="/api/auth", tags=["auth"])


class SignupRequest(BaseModel):
    name: str
    email: str
    password: str


class LoginRequest(BaseModel):
    email: str
    password: str


class GoogleRequest(BaseModel):
    credential: str


class ForgotRequest(BaseModel):
    email: str


class ResetRequest(BaseModel):
    token: str
    password: str


def _session(user) -> dict:
    return {"token": accounts.make_token(user["id"]), "user": accounts.public(user)}


@router.post("/signup", status_code=201)
def signup(body: SignupRequest):
    try:
        return _session(accounts.create_user(body.name, body.email, body.password))
    except accounts.AccountError as e:
        raise HTTPException(status_code=e.status_code, detail=str(e))


@router.post("/login")
def login(body: LoginRequest, request: Request):
    client = request.client.host if request.client else "unknown"
    try:
        return _session(accounts.login(body.email, body.password, client))
    except accounts.AccountError as e:
        raise HTTPException(status_code=e.status_code, detail=str(e))


@router.get("/me")
def me(user: dict = Depends(current_user)):
    return {"user": user}


@router.get("/config")
def public_config():
    """What the sign-in page needs to know (the Google client id is public by design)."""
    return {"google_client_id": config.GOOGLE_CLIENT_ID or None}


@router.post("/google")
def google(body: GoogleRequest):
    try:
        return _session(accounts.login_with_google(body.credential))
    except accounts.AccountError as e:
        raise HTTPException(status_code=e.status_code, detail=str(e))


@router.post("/forgot")
def forgot(body: ForgotRequest, request: Request, background: BackgroundTasks):
    """Always answers the same way, so nobody can use this to find out which emails have accounts."""
    client = request.client.host if request.client else "unknown"
    try:
        found = accounts.request_reset(body.email, client)
    except accounts.AccountError as e:
        raise HTTPException(status_code=e.status_code, detail=str(e))
    if found:
        user, token = found
        link = f"{config.FRONTEND_ORIGIN}/?reset={token}"
        background.add_task(
            mailer.send_email, user["email"], "Reset your Reponza password",
            f"Hi {user['name']},\n\nSomeone asked to reset the password for your Reponza account. "
            f"Open this link to choose a new one (it works once and expires in {config.RESET_MINUTES} minutes):\n\n{link}\n\n"
            "If this was not you, you can ignore this email: your password stays the same.\n",
        )
    return {"ok": True}


@router.post("/reset")
def reset(body: ResetRequest):
    try:
        accounts.reset_password(body.token, body.password)
    except accounts.AccountError as e:
        raise HTTPException(status_code=e.status_code, detail=str(e))
    return {"ok": True}
