# Deploying Reponza for free

| Part | Where | Why |
|---|---|---|
| Website (React) | **Vercel** (free) | static site, fast, free HTTPS |
| Backend (FastAPI) | **Render** (free web service, Docker) | runs Python, no credit card |
| Accounts | **Neon** (free PostgreSQL) | Render's free disk is wiped on every restart, so accounts must live elsewhere |
| Language model | Google Gemini API key | as on your computer |

## What to expect on the free plans (read this before your demo)

* **The backend falls asleep after 15 minutes without visitors** and takes about a minute to wake up. Open the site a few minutes before a demo. A free monitor such as UptimeRobot, pinging `https://<your-api>/api/health` every 5 minutes, keeps it awake (one always-awake service fits inside Render's 750 free hours per month).
* **Imported projects and their search index are temporary.** They sit on Render's disk, which is wiped on restart. Accounts are safe (they are in Neon); a person just opens the repository again. The app already says "that project is no longer on the server" and removes it from the list.
* **Practice and Debug is switched off online** (a free host has no Docker). It works when you run Reponza on your own computer. Repositories are downloaded with the hardened local clone instead of the Docker box; the link check and the file scan still run.
* Free plans change. Check the current limits on each provider's pricing page.

## 1. Put the code on GitHub
Create a repository (it can be private) and push the project. `.env` and `backend/data/` are already ignored by `.gitignore`, so no keys are uploaded.

## 2. Accounts database (Neon)
1. Sign up at neon.com (no card). Create a project.
2. Copy the **connection string** (it starts with `postgresql://` and ends with `?sslmode=require`).
3. Keep it for step 3. The tables are created automatically the first time the backend starts.

## 3. Backend on Render
1. Sign up at render.com, then **New > Blueprint** and pick your repository. It reads `render.yaml`.
2. Fill in the variables Render asks for:
   * `DATABASE_URL` = the Neon connection string
   * `GEMINI_API_KEY` = your key
   * `FRONTEND_ORIGIN` = put `https://placeholder.vercel.app` for now (you set the real one in step 5)
   * `GOOGLE_CLIENT_ID` = your Client ID, or leave empty
3. Deploy. When it is live, open `https://<name>.onrender.com/api/health`: it should show `{"status":"ok"}`. That address is your **backend address**.

## 4. Website on Vercel
1. Sign up at vercel.com, **Add New > Project**, pick the repository.
2. **Root Directory:** `frontend`. Framework: Vite (detected). Build command `npm run build`, output `dist`.
3. Environment variable: `VITE_API_URL` = your backend address from step 3 (no trailing slash).
4. Deploy. The address Vercel gives you (e.g. `https://reponza.vercel.app`) is your **website address**.

## 5. Tell the backend where the website is
In Render > your service > Environment, set `FRONTEND_ORIGIN` to the website address (exactly, no trailing slash, e.g. `https://reponza.vercel.app`) and save. Render redeploys. Several addresses can be listed, separated by commas. Without this the browser blocks every request (a CORS error in the console).

## 6. Google sign-in (optional)
In Google Cloud Console > Google Auth Platform > Clients > your client, add the website address under **Authorized JavaScript origins** (keep `http://localhost:5173` too). Changes can take a few minutes.

## 7. Password-reset emails (optional)
Without SMTP settings the reset link is only printed in Render's **Logs**. For real emails add `SMTP_HOST=smtp.gmail.com`, `SMTP_USER`, `SMTP_PASSWORD` (a Google app password) and `SMTP_FROM` in Render's environment.

## Check it works
1. Open the website, create an account, sign out and sign in again.
2. Import `pallets/itsdangerous` and ask a question.
3. Wait 20 minutes, open the site again and sign in: your account should still exist (the first request is slow while the backend wakes up).

## Keeping the full version for the demo
Everything (including Practice and Debug and the Docker download box) works when you run it on your own computer with Docker Desktop, as during development. A free tunnel such as Cloudflare Tunnel can show that to someone else, but the address changes each run, so the website's `VITE_API_URL` would need to change too.
