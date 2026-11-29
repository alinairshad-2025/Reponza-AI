# Reponza AI - frontend

Needs Node 18+ and the backend running on http://localhost:8000.

```bash
cd frontend
npm install
npm run dev          # opens http://localhost:5173
npm test             # UI tests (no backend needed)
```

Open it as **http://localhost:5173** (not 127.0.0.1): the backend only allows that origin.
If the backend runs elsewhere, copy `.env.example` to `.env` and change `VITE_API_URL`.
The code viewer (Monaco) and the fonts load from the internet.

## What is in the interface
- **Panda**, the mascot. Put her pictures in `public/mascot/panda/` (`idle.png` is required; `happy.png`, `reading.png`, `oops.png` are optional). Until then the old cat shows. Her eyes/tilt follow the pointer and she changes mood while she works.
- **Welcome screen** with recent projects (so you never lose a project again).
- **Workspace**: file list, tabs for several open files, overview with a language bar and "good places to start", chat.
- **Answers** show a confidence label, clickable file references and a small preview of the cited code.
- **Composer**: use the open file as context, choose the answer language, Stop button.
- **Command palette** (Ctrl+K): jump to a file, run an action or type a question.
- **Light and dark theme**, resizable panels, status bar.

## Shortcuts
| Keys | Action |
|---|---|
| Ctrl/Cmd + K | Command palette |
| Ctrl/Cmd + B | Show or hide the file list |
| Ctrl/Cmd + J | Show or hide the chat |
| Enter / Shift + Enter | Send / new line in the chat |
