# Deploying Reponza for free

| Part | Where | Why |
|---|---|---|
| Website (React) | **Vercel** (Hobby, free) | static site, free HTTPS |
| Backend (FastAPI) | **FastAPI Cloud** (Hobby, free) — or Render, see the end | made for FastAPI, deploys with one command |
| Accounts | **Neon** (free PostgreSQL) | the backend's disk is temporary, accounts must live elsewhere |
| Language model | Google Gemini API key | as on your computer |

## What to expect on the free plans (read before a demo)

* **FastAPI Cloud Hobby:** one small instance (0.1 CPU, 500 MiB). It **scales to zero when idle**, so the first request after a pause is slow (a few seconds). Included each month: 180 instance-hours, 5 GB outbound data, 500 build minutes. Limits can change: see fastapicloud.com/docs (Billing).
* **Imported projects and their search index are temporary.** They live on the instance's disk, which is cleared when the app scales to zero or is redeployed. Accounts are safe (Neon). A person just opens the repository again; the app already says "that project is no longer on the server" and removes it from the list.
* **Keep the app at ONE replica** (step 5). Projects sit on one instance's disk; a second instance would not know them.
* **Practice and Debug is off online** (no Docker on the host). It works on your own computer.
* Repositories are downloaded as GitHub's zip (the host may have no git). The link check and the file scan still run.

## 1. Put the code on GitHub
Private is fine. `.env` and `backend/data/` are ignored, so no keys are uploaded.

## 2. Accounts database (Neon)
Create a project at neon.com (Singapore region is closest to Pakistan) and copy the **connection string** (`postgresql://…?sslmode=require`). The tables are created automatically on first start.

## 3. Backend on FastAPI Cloud
In a terminal, inside the `backend` folder with your virtual environment on:

```
pip install -r requirements.txt
fastapi login
fastapi deploy
```
* `requirements.txt` has `fastapi[standard]`, which includes the `fastapi` deploy tool. `login` opens the browser.
* `deploy` asks for a team (your Hobby team) and an app name, uploads the code, builds it and prints the address, e.g. `https://reponza-api.fastapicloud.dev`. That is your **backend address**. (`.fastapicloudignore` keeps `.env`, tests and `.venv` out of the upload.)
* The app is found automatically at `app/main.py`.

## 4. Settings (environment variables)
Dashboard: dashboard.fastapicloud.com > your app > **Environment Variables**, or the command line. Secrets are write-only.

```
fastapi cloud env set --secret DATABASE_URL "<the Neon connection string>"
fastapi cloud env set --secret GEMINI_API_KEY "<your key>"
fastapi cloud env set --secret AUTH_SECRET "<a long random value>"
fastapi cloud env set PRACTICE_ENABLED false
fastapi cloud env set FETCH_IN_SANDBOX never
fastapi cloud env set TRUST_PROXY true
fastapi cloud env set DATA_DIR /tmp/reponza
fastapi cloud env set MAX_REPO_MB 100
fastapi cloud env set FRONTEND_ORIGIN https://placeholder.vercel.app
fastapi cloud env set GOOGLE_CLIENT_ID "<your client id>"      # optional
```
* A random `AUTH_SECRET`: `python -c "import secrets; print(secrets.token_urlsafe(48))"`. Without it everybody is signed out whenever the app restarts.
* Afterwards run `fastapi deploy` again (or redeploy in the dashboard) so the settings are used.
* Check `https://<your-backend>.fastapicloud.dev/api/health`: it should show `{"status":"ok"}`.

## 5. One replica only
Dashboard > your app > **Compute** > **Autoscaling**: set the maximum replicas to **1** and click **Update**.

## 6. Website on Vercel
1. vercel.com > **Add New > Project** > pick the repository.
2. **Root Directory:** `frontend`. Framework Vite, build `npm run build`, output `dist`.
3. Environment variable `VITE_API_URL` = your backend address (no trailing slash).
4. Deploy. The address Vercel gives is your **website address** (e.g. `https://reponza.vercel.app`).

## 7. Tell the backend where the website is
Set `FRONTEND_ORIGIN` to the website address (exactly, no trailing slash), then redeploy the backend. Without it the browser blocks every request (a CORS error in the console). Several addresses may be listed, separated by commas.

## 8. Google sign-in (optional)
Google Cloud Console > Google Auth Platform > Clients > your client > add the website address under **Authorized JavaScript origins** (keep `http://localhost:5173`).

## 9. Password-reset emails (optional)
Without SMTP settings the reset link is only printed in the app's logs (`fastapi cloud logs`). For real emails set `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD` (a Google app password) and `SMTP_FROM`.

## Check it works
1. Open the website, create an account, sign out, sign in.
2. Import `pallets/itsdangerous` and ask a question.
3. Leave it 20 minutes, sign in again: the account is still there (the first request is slow while the app wakes up).

## Alternative: Render (Docker)
`render.yaml` and `backend/Dockerfile` are included for Render's free web service (Render may ask for a card to verify your identity). It needs the same settings as step 4 (its dashboard asks for them from `render.yaml`) and the same Neon database.

## The full version for a demo
Everything, including Practice and Debug and the Docker download box, works on your own computer with Docker Desktop.
