import { useRef, useState } from "react";
import { api } from "../api.js";
import { getRecent, removeRecent, timeAgo } from "../storage.js";
import Mascot from "./Mascot.jsx";
import Icon, { IconButton } from "./Icons.jsx";
import { Marker, MarkerProgress, Wordmark } from "./Brand.jsx";

const GITHUB_RE = /^https:\/\/github\.com\/[^/\s]+\/[^/\s]+/;
const repoName = (url) => url.replace(/\/+$/, "").split("/").pop().replace(/\.git$/, "");

export default function UploadScreen({ onCreated, notice, theme, onToggleTheme }) {
  const [mode, setMode] = useState("github");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [recent, setRecent] = useState(getRecent);
  const fileInput = useRef(null);

  async function run(message, name, job) {
    setError("");
    setBusy(message);
    try {
      const { project_id } = await job();
      onCreated(project_id, name);
    } catch (e) {
      setError(e.message);
      setBusy("");
    }
  }

  function submitUrl(e) {
    e.preventDefault();
    const value = url.trim();
    if (!GITHUB_RE.test(value)) {
      setError("That doesn't look like a public GitHub link. It should be like https://github.com/user/repo");
      return;
    }
    run("Fetching the repository. Bigger ones can take a minute.", repoName(value), () => api.createFromGithub(value));
  }

  function submitZip(file) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".zip")) {
      setError("That isn't a ZIP file. Pick a .zip of your project.");
      return;
    }
    run("Unpacking your ZIP…", file.name.replace(/\.zip$/i, ""), () => api.createFromZip(file));
  }

  const mood = error ? "oops" : busy ? "reading" : "happy";
  const bubble = error ? "Hmm, that didn't work." : busy ? "Give me a second…" : "Hi, I'm Panda.";

  return (
    <main className="welcome">
      <header className="welcome-top">
        <div className="brand"><Mascot head size={30} /><Wordmark /></div>
        <IconButton icon={theme === "dark" ? "sun" : "moon"} label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"} onClick={onToggleTheme} />
      </header>

      <div className="welcome-grid">
        <section className="welcome-main" aria-busy={Boolean(busy)}>
          <div className="hero">
            <Mascot mood={mood} size={132} look title="Panda, your guide" />
            <p className="bubble" role="status">{bubble}</p>
          </div>
          <p className="eyebrow">Codebase explainer<i className="cursor" aria-hidden="true" /></p>
          <h1>Read someone else’s code without <Marker>getting lost</Marker>.</h1>
          <p className="lead">
            Give me a GitHub link or a ZIP and ask anything about it. I’ll point to the exact lines my answer came from, and tell you how sure I am.
          </p>

          {notice && <p className="banner banner-info" role="status">{notice}</p>}
          {error && <p className="banner banner-error" role="alert">{error}</p>}

          <div className="segmented" role="tablist" aria-label="How to open a project">
            <button type="button" role="tab" aria-selected={mode === "github"} className={mode === "github" ? "on" : ""} onClick={() => setMode("github")}>
              <Icon name="link" />GitHub link
            </button>
            <button type="button" role="tab" aria-selected={mode === "zip"} className={mode === "zip" ? "on" : ""} onClick={() => setMode("zip")}>
              <Icon name="upload" />ZIP file
            </button>
          </div>

          {mode === "github" ? (
            <form className="open-form" onSubmit={submitUrl}>
              <label htmlFor="repo-url" className="sr-only">GitHub repository</label>
              <input id="repo-url" type="url" placeholder="https://github.com/user/repo" value={url}
                     onChange={(e) => setUrl(e.target.value)} disabled={Boolean(busy)} autoComplete="off" spellCheck="false" />
              <button className="btn btn-primary" type="submit" disabled={Boolean(busy)}>Open repository</button>
            </form>
          ) : (
            <div
              className={`dropzone${dragging ? " dropzone-on" : ""}`}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); if (!busy) submitZip(e.dataTransfer.files?.[0]); }}
            >
              <p>Drop a ZIP of your project here</p>
              <button className="btn" type="button" disabled={Boolean(busy)} onClick={() => fileInput.current?.click()}>Choose a ZIP file</button>
              <input ref={fileInput} type="file" accept=".zip,application/zip" hidden aria-label="ZIP file"
                     onChange={(e) => { submitZip(e.target.files?.[0]); e.target.value = ""; }} />
            </div>
          )}

          {busy && (
            <div className="progress" role="status">
              <p>{busy}</p>
              <MarkerProgress label="Working on it" />
            </div>
          )}

          {recent.length > 0 && (
            <section className="recent" aria-label="Recent projects">
              <h2>Pick up where you left off</h2>
              <ul>
                {recent.map((r) => (
                  <li key={r.id}>
                    <button type="button" className="recent-open" onClick={() => onCreated(r.id, r.name)}>
                      <Icon name="repo" /><span className="recent-name">{r.name}</span><span className="recent-time">{timeAgo(r.at)}</span>
                    </button>
                    <button type="button" className="recent-forget" aria-label={`Remove ${r.name} from the list`}
                            onClick={() => setRecent(removeRecent(r.id))}><Icon name="x" size={14} /></button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <p className="fineprint">
            Public repositories only. Questions and code excerpts are sent to Google’s Gemini API, so please don’t upload private or confidential code.
          </p>
        </section>

        <aside className="sample" aria-label="Example of an answer">
          <div className="winbar" aria-hidden="true"><i /><i /><i /><span>app/books.py</span></div>
          <p className="sample-q">Who is allowed to add books?</p>
          <div className="sample-code" aria-hidden="true">
            <div className="sline"><span className="ln">14</span><span>@books_bp.route("/", methods=["POST"])</span></div>
            <div className="sline"><span className="ln">15</span><span>def add_book():</span></div>
            <div className="sline mark"><span className="ln">16</span><span>    # Only librarians are allowed to add books</span></div>
            <div className="sline mark"><span className="ln">17</span><span>    if session.get("role") != "librarian":</span></div>
            <div className="sline mark"><span className="ln">18</span><span>        return jsonify(error="Librarians only"), 403</span></div>
            <div className="sline"><span className="ln">19</span><span>    data = request.get_json()</span></div>
          </div>
          <div className="statement tone-high">
            <span className="tone-label">High confidence</span>
            <p>Only librarians can add books. The route checks the user’s role before it saves anything.</p>
            <span className="ref-static">app/books.py:16-18</span>
          </div>
          <p className="sample-note">The highlighted lines use the same colour as the confidence label.</p>
        </aside>
      </div>
    </main>
  );
}
