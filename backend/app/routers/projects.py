import shutil
import tempfile
from pathlib import Path

from fastapi import APIRouter, File, HTTPException, UploadFile
from pydantic import BaseModel

from app import config
from app.services import ingest, scanner

router = APIRouter(prefix="/api/projects", tags=["projects"])


class GithubRequest(BaseModel):
    url: str


def _repo_or_404(project_id: str) -> Path:
    try:
        return ingest.project_repo_path(project_id)
    except ingest.IngestError as e:
        raise HTTPException(status_code=404, detail=str(e))


@router.post("/github", status_code=201)
def create_from_github(body: GithubRequest):
    try:
        project_id = ingest.clone_github(body.url)
    except ingest.IngestError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return {"project_id": project_id, "status": "ready"}


@router.post("/zip", status_code=201)
async def create_from_zip(file: UploadFile = File(...)):
    if not (file.filename or "").lower().endswith(".zip"):
        raise HTTPException(status_code=400, detail="Please upload a .zip file.")
    with tempfile.NamedTemporaryFile(delete=False, suffix=".zip") as tmp:
        size = 0
        while chunk := await file.read(1024 * 1024):
            size += len(chunk)
            if size > config.MAX_ZIP_BYTES:
                Path(tmp.name).unlink(missing_ok=True)
                raise HTTPException(
                    status_code=413,
                    detail=f"ZIP exceeds {config.MAX_ZIP_BYTES // (1024 * 1024)} MB limit.",
                )
            tmp.write(chunk)
    try:
        project_id = ingest.extract_zip(Path(tmp.name), Path(file.filename).stem)
    except ingest.IngestError as e:
        raise HTTPException(status_code=400, detail=str(e))
    finally:
        Path(tmp.name).unlink(missing_ok=True)
    return {"project_id": project_id, "status": "ready"}


@router.get("/{project_id}/tree")
def get_tree(project_id: str):
    return scanner.build_tree(_repo_or_404(project_id))


@router.get("/{project_id}/overview")
def get_overview(project_id: str):
    return scanner.build_overview(_repo_or_404(project_id))


@router.get("/{project_id}/file")
def get_file(project_id: str, path: str):
    repo = _repo_or_404(project_id)
    try:
        return scanner.read_file(repo, path)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="File not found.")
    except PermissionError:
        raise HTTPException(status_code=403, detail="Invalid path.")
    except ValueError as e:
        raise HTTPException(status_code=415, detail=str(e))


@router.delete("/{project_id}", status_code=204)
def delete_project(project_id: str):
    _repo_or_404(project_id)
    shutil.rmtree(config.PROJECTS_DIR / project_id, ignore_errors=True)
