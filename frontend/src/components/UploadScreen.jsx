import { useRef, useState } from "react";
import { api } from "../api.js";
import Mascot from "./Mascot.jsx";
import Icon from "./Icons.jsx";
import { MarkerProgress } from "./Brand.jsx";

const GITHUB_RE = /^https:\/\/github\.com\/[^/\s]+\/[^/\s]+/;
// Small public repositories to try (fills the box, nothing is opened until the person presses Open).
const EXAMPLES = ["pallets/itsdangerous", "pallets/markupsafe", "expressjs/cors"];
const repoName = (url) => url.replace(/\/+$/, "").split("/").pop().replace(/\.git$/, "");

export default function UploadScreen({ onCreated, notice }) {
  const [mode, setMode] = useState("github");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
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
    <main className="home">
      <section className="home-main" aria-busy={Boolean(busy)}>
        <div className="home-center">
          <Mascot mood={mood} size={64} look title="Panda, your guide" />
          <h1>What code do you want to read?</h1>

          {notice && <p className="banner banner-info" role="status">{notice}</p>}
          {error && <p className="banner banner-error" role="alert">{error}</p>}

          <div className="composer-home">
            {mode === "github" ? (
              <form onSubmit={submitUrl}>
                <label htmlFor="repo-url" className="sr-only">GitHub repository</label>
                <input id="repo-url" ref={urlInput} type="url" placeholder="Paste a GitHub link" value={url}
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
                  <p>Drop a ZIP here</p>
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
              {EXAMPLES.map((e) => (
                <button key={e} type="button" className="ex-chip" onClick={() => { setUrl(`https://github.com/${e}`); urlInput.current?.focus(); }}>{e}</button>
              ))}
            </div>
          )}
        </div>

        <p className="fineprint home-foot">
          Public repositories only. Code excerpts are sent to Google’s Gemini, so don’t upload private or confidential code.
        </p>
      </section>
    </main>
  );
}
