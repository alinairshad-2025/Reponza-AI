from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel

from app.security import current_user, require_project
from app.services import indexer, ingest, llm, qa

router = APIRouter(prefix="/api", tags=["ai"])


class AskRequest(BaseModel):
    question: str


def _check_project(project_id: str, user: dict) -> None:
    require_project(project_id, user)
    try:
        ingest.project_repo_path(project_id)
    except ingest.IngestError as e:
        raise HTTPException(status_code=404, detail=str(e))


@router.post("/projects/{project_id}/index", status_code=202)
def start_indexing(project_id: str, background: BackgroundTasks, user: dict = Depends(current_user)):
    _check_project(project_id, user)
    try:
        indexer.mark_started(project_id)
    except indexer.IndexBusy:
        raise HTTPException(status_code=409, detail="This project is already being indexed.")
    background.add_task(indexer.run_index, project_id)
    return indexer.read_status(project_id)


@router.get("/projects/{project_id}/index/status")
def index_status(project_id: str, user: dict = Depends(current_user)):
    _check_project(project_id, user)
    return indexer.read_status(project_id)


@router.post("/projects/{project_id}/ask")
def ask(project_id: str, body: AskRequest, user: dict = Depends(current_user)):
    _check_project(project_id, user)
    try:
        return qa.ask(project_id, body.question)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except qa.NotIndexed as e:
        state = str(e)
        detail = (
            "Project is still being indexed. Please wait."
            if state == "indexing"
            else "Project is not indexed yet. Call POST /api/projects/{id}/index first."
        )
        raise HTTPException(status_code=409, detail=detail)
    except llm.LLMError as e:
        raise HTTPException(status_code=e.status_code, detail=str(e))


@router.get("/llm/check")
def llm_check(user: dict = Depends(current_user)):
    """Quick self-test: verifies the API key and both model names before indexing."""
    try:
        client = llm.get_llm()
        vec = client.embed(["hello world"], "RETRIEVAL_QUERY")
        reply = client.generate_text("Reply with exactly one word: OK")
    except llm.LLMError as e:
        raise HTTPException(status_code=e.status_code, detail=str(e))
    return {"embedding_dim": int(vec.shape[1]), "chat_reply": reply.strip()[:50]}
