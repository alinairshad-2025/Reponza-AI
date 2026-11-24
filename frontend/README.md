# Reponza AI - frontend

Needs Node 18+ and the backend running on http://localhost:8000.

```bash
cd frontend
npm install
npm run dev          # opens http://localhost:5173
```

Open it as **http://localhost:5173** (not 127.0.0.1): the backend only allows that origin.
If the backend runs elsewhere, copy `.env.example` to `.env` and change `VITE_API_URL`.

The code viewer (Monaco) loads from a CDN, so it needs an internet connection.
