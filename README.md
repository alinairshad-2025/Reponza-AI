# Reponza AI

## Backend setup

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate           # Windows   (Mac/Linux: source .venv/bin/activate)
pip install -r requirements.txt
copy .env.example .env           # then put your key:  GEMINI_API_KEY=...
uvicorn app.main:app --reload --reload-dir app --port 8000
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
| GET | /api/practice/status | is Docker running and is the sandbox image downloaded? |
| POST | /api/practice/run | run Python in the sandbox: `{ "code": "...", "stdin": "", "explain": true, "answer_language": "auto", "give_solution": false }` |

## Confidence rules (evidence-based, not model probability)
- **High**: statement is directly visible in the cited code/config/docs
- **Medium**: implied by names, imports or structure
- **Low**: weak evidence, or no valid supporting excerpt

## Practice and Debug (sandbox)
Learner code runs in a throw-away Docker container: no network, 256 MB memory, 10 s time limit, 64 processes, read-only
file system, non-root user, 64 KB of output kept. Needs Docker; run once: `docker pull python:3.12-slim`.

`POST /api/practice/run` returns `status` (`ok` / `error`), `category` (`none`, `syntax_error`, `runtime_error`, `timeout`,
`memory_limit`, `exit_code`), `stdout`, `stderr`, `exit_code`, `duration_ms`, `error` (`type`, `message`, `line`) and, for a
failed run, an `explanation` (`what_happened`, `why`, `hint`, `fixed_code` only if `give_solution` is true). The category is
decided by plain code, never by the model. If the model is unavailable, the run result is still returned with
`explanation_error` explaining why there is no explanation. HTTP errors: 400 bad input, 429 too many runs or sandbox busy,
503 Docker missing/not running/image not downloaded.

## Deploying
Free hosting (Vercel + Render + Neon): see [DEPLOY.md](DEPLOY.md).
