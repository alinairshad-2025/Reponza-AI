"""FastAPI dependencies: who is calling, and may they use this project?"""
from fastapi import Header, HTTPException

from app.services import accounts


def current_user(authorization: str | None = Header(default=None)) -> dict:
    scheme, _, token = (authorization or "").partition(" ")
    found = accounts.read_token(token.strip()) if scheme.lower() == "bearer" and token.strip() else None
    user = accounts.get_user(found[0]) if found else None
    # A login made before the last password change is no longer good (so a reset signs everybody out).
    if user and found[1] < user["pw_changed_at"]:
        user = None
    if not user:
        raise HTTPException(status_code=401, detail="Please sign in to continue.", headers={"WWW-Authenticate": "Bearer"})
    return accounts.public(user)


def require_project(project_id: str, user: dict) -> None:
    """404 (not 403) for somebody else's project, so ids cannot be used to find out what exists."""
    if not accounts.owns_project(project_id, user["id"]):
        raise HTTPException(status_code=404, detail="Project not found.")

