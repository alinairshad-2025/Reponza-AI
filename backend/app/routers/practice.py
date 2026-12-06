from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from app.security import current_user
from app.services import practice, sandbox

router = APIRouter(prefix="/api/practice", tags=["practice"])


class RunRequest(BaseModel):
    code: str
    language: str = "python"
    stdin: str = ""                 # text the program can read with input()
    explain: bool = True            # ask the model to explain a failure
    answer_language: str = "auto"   # auto | English | Roman Urdu | Chinese
    give_solution: bool = False     # also return a corrected program (off by default: hints only)


@router.get("/status")
def status(user: dict = Depends(current_user)):
    """Is Docker running and is the sandbox image downloaded? Use it to show a helpful message."""
    return sandbox.docker_status()


@router.post("/run")
def run(body: RunRequest, request: Request, user: dict = Depends(current_user)):
    client = request.client.host if request.client else "unknown"
    try:
        return practice.run_practice(
            body.code, body.language, body.stdin, body.explain, body.answer_language, body.give_solution, client,
        )
    except practice.InvalidRequest as e:
        raise HTTPException(status_code=400, detail=str(e))
    except practice.TooManyRequests as e:
        raise HTTPException(status_code=429, detail=str(e))
    except sandbox.SandboxUnavailable as e:
        raise HTTPException(status_code=503, detail=str(e))
