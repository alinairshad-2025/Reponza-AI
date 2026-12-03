import { useRef, useState } from "react";
import { api } from "../api.js";
import { getRecent, removeRecent, timeAgo } from "../storage.js";
import Mascot from "./Mascot.jsx";
import Icon, { IconButton } from "./Icons.jsx";
import { Marker, MarkerProgress, Wordmark } from "./Brand.jsx";

const GITHUB_RE = /^https:\/\/github\.com\/[^/\s]+\/[^/\s]+/;
// Small public repositories to try (fills the box, nothing is opened until the person presses Open).
const EXAMPLES = ["pallets/itsdangerous", "pallets/markupsafe", "expressjs/cors"];
const repoName = (url) => url.replace(/\/+$/, "").split("/").pop().replace(/\.git$/, "");

export default function UploadScreen({ onCreated, notice, theme, onToggleTheme, onPractice }) {
  const [mode, setMode] = useState("github");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [recent, setRecent] = useState(getRecent);
  const [collapsed, setCollapsed] = useState(false);
  const fileInput = useRef(null);
  const urlInput = useRef(null);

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

  const modeTabs = (
    <div className="segmented" role="tablist" aria-label="How to open a project">
      <button type="button" role="tab" aria-selected={mode === "github"} className={mode === "github" ? "on" : ""} onClick={() => setMode("github")}>
        <Icon name="link" />GitHub link
      </button>
      <button type="button" role="tab" aria-selected={mode === "zip"} className={mode === "zip" ? "on" : ""} onClick={() => setMode("zip")}>
        <Icon name="upload" />ZIP file
      </button>
    </div>
  );

  return (
    <main className={`home${collapsed ? " is-collapsed" : ""}`}>
      <aside className="home-side" aria-label="Projects">
        <div className="home-brand"><Mascot head size={30} /><span className="side-label"><Wordmark /></span></div>
        <button type="button" className="side-item on" onClick={() => { setMode("github"); setTimeout(() => urlInput.current?.focus(), 0); }}>
          <Icon name="plus" /><span className="side-label">New project</span>
        </button>
        {onPractice && (
          <button type="button" className="side-item" onClick={onPractice}>
            <Icon name="code" /><span className="side-label">Practice and Debug</span>
          </button>
        )}

        {recent.length > 0 ? (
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
        ) : (
          <div className="side-empty"><b>No projects yet</b>Open a repository on the right to start your first one.</div>
        )}

        <div className="side-foot">
          <button type="button" className="side-item" aria-expanded={!collapsed} onClick={() => setCollapsed((c) => !c)}>
            <Icon name="panelLeft" /><span className="side-label">Collapse</span>
          </button>
          <div className="side-user"><Mascot head size={28} /><span className="side-label"><b>Guest</b><small>Not signed in</small></span></div>
        </div>
      </aside>

      <section className="home-main" aria-busy={Boolean(busy)}>
        <header className="home-top">
          <div className="home-top-brand"><Mascot head size={28} /><Wordmark /></div>
          <IconButton icon={theme === "dark" ? "sun" : "moon"} label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"} onClick={onToggleTheme} />
        </header>

        <div className="home-center">
          <div className="home-hero">
            <Mascot mood={mood} size={110} look title="Panda, your guide" />
            <p className="bubble" role="status">{bubble}</p>
          </div>
          <h1>Read someone else’s code without <Marker>getting lost</Marker>.</h1>
          <p className="lead">
            Give me a GitHub link or a ZIP and ask anything about it. I’ll point to the exact lines my answer came from, and tell you how sure I am.
          </p>

          {notice && <p className="banner banner-info" role="status">{notice}</p>}
          {error && <p className="banner banner-error" role="alert">{error}</p>}

          <div className="composer-home">
            {mode === "github" ? (
              <form onSubmit={submitUrl}>
                <label htmlFor="repo-url" className="sr-only">GitHub repository</label>
                <input id="repo-url" ref={urlInput} type="url" placeholder="Paste a public GitHub link, like https://github.com/user/repo" value={url}
                       onChange={(e) => setUrl(e.target.value)} disabled={Boolean(busy)} autoComplete="off" spellCheck="false" />
                <div className="composer-foot">
                  {modeTabs}
                  <button className="btn btn-primary" type="submit" disabled={Boolean(busy)}>Open repository</button>
                </div>
              </form>
            ) : (
              <div>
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
                <div className="composer-foot">{modeTabs}</div>
              </div>
            )}
          </div>

          {busy && (
            <div className="progress" role="status">
              <p>{busy}</p>
              <MarkerProgress label="Working on it" />
            </div>
          )}

          {mode === "github" && !busy && (
            <div className="chips-row">
              <span className="try">Try one</span>
              {EXAMPLES.map((e) => (
                <button key={e} type="button" className="ex-chip" onClick={() => { setUrl(`https://github.com/${e}`); urlInput.current?.focus(); }}>{e}</button>
              ))}
            </div>
          )}
        </div>

        <p className="fineprint home-foot">
          Public repositories only. Questions and code excerpts are sent to Google’s Gemini API, so please don’t upload private or confidential code.
        </p>
      </section>
    </main>
  );
}
