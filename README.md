# Reponza AI

## Backend setup

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate           # Windows   (Mac/Linux: source .venv/bin/activate)
pip install -r requirements.txt
copy .env.example .env           # then put your key:  GEMINI_API_KEY=...
uvicorn app.main:app --reload --port 8000
```

API docs: http://localhost:8000/docs  |  Tests: `pytest -q` (no API key needed)

## Endpoints
| Method | Path | Purpose |
|---|---|---|
| POST | /api/projects/github | `{ "url": "https://github.com/user/repo" }` |
| POST | /api/projects/zip | multipart field `file` |
| GET | /api/projects/{id}/tree | nested file tree |
| GET | /api/projects/{id}/overview | name, languages, lines, dependencies |
| GET | /api/projects/{id}/file?path=... | file content for the code viewer |
| DELETE | /api/projects/{id} | remove project |
| GET | /api/llm/check | tests API key + model names |
| POST | /api/projects/{id}/index | start indexing (background) |
| GET | /api/projects/{id}/index/status | state, done/total, truncated |
| POST | /api/projects/{id}/ask | `{ "question": "..." }` -> statements with confidence + file refs |

## Confidence rules (evidence-based, not model probability)
- **High**: statement is directly visible in the cited code/config/docs
- **Medium**: implied by names, imports or structure
- **Low**: weak evidence, or no valid supporting excerpt
