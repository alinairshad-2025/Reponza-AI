import { useRef, useState } from "react";
import { api } from "../api.js";

const GITHUB_RE = /^https:\/\/github\.com\/[^/\s]+\/[^/\s]+/;

export default function UploadScreen({ onCreated, notice }) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef(null);

  async function run(message, job) {
    setError("");
    setBusy(message);
    try {
      const { project_id } = await job();
      onCreated(project_id);
    } catch (e) {
      setError(e.message);
      setBusy("");
    }
  }

  function submitUrl(e) {
    e.preventDefault();
    const value = url.trim();
    if (!GITHUB_RE.test(value)) {
      setError("Enter a public GitHub link, like https://github.com/user/repo");
      return;
    }
    run("Downloading the repository. Larger projects can take a minute.", () => api.createFromGithub(value));
  }

  function submitZip(file) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".zip")) {
      setError("That file is not a ZIP. Choose a .zip of your project.");
      return;
    }
    run("Unpacking your ZIP…", () => api.createFromZip(file));
  }

  return (
    <main className="upload">
      <section className="upload-main" aria-busy={Boolean(busy)}>
        <p className="wordmark">Reponza</p>
        <h1>Read someone else's code without getting lost.</h1>
        <p className="lead">
          Open a project and ask questions about it. Every answer points to the files it came from and tells you
          how sure it is.
        </p>

        {notice && <p className="banner banner-info" role="status">{notice}</p>}
        {error && <p className="banner banner-error" role="alert">{error}</p>}

        <form className="field-row" onSubmit={submitUrl}>
          <label htmlFor="repo-url" className="field-label">GitHub repository</label>
          <div className="field-inline">
            <input
              id="repo-url"
              type="url"
              placeholder="https://github.com/user/repo"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              disabled={Boolean(busy)}
            />
            <button className="btn btn-primary" type="submit" disabled={Boolean(busy)}>
              Open repository
            </button>
          </div>
        </form>

        <p className="or">or</p>

        <div
          className={`dropzone${dragging ? " dropzone-active" : ""}`}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (!busy) submitZip(e.dataTransfer.files?.[0]);
          }}
        >
          <p>Drop a ZIP of your project here</p>
          <button
            className="btn btn-quiet"
            type="button"
            disabled={Boolean(busy)}
            onClick={() => fileInput.current?.click()}
          >
            Choose a ZIP file
          </button>
          <input
            ref={fileInput}
            type="file"
            accept=".zip,application/zip"
            hidden
            onChange={(e) => { submitZip(e.target.files?.[0]); e.target.value = ""; }}
          />
        </div>

        {busy && <p className="progress-note" role="status"><span className="spinner" aria-hidden="true" />{busy}</p>}
      </section>

      <aside className="upload-sample" aria-label="Example of an answer">
        <p className="sample-question">Who is allowed to add books?</p>
        <div className="sample-code">
          <div className="code-line"><span className="ln">14</span><span>@books_bp.route("/", methods=["POST"])</span></div>
          <div className="code-line"><span className="ln">15</span><span>def add_book():</span></div>
          <div className="code-line mark-high"><span className="ln">16</span><span>    # Only librarians may add books</span></div>
          <div className="code-line mark-high"><span className="ln">17</span><span>    if session.get("role") != "librarian":</span></div>
          <div className="code-line mark-high"><span className="ln">18</span><span>       abort(403)</span></div>
          <div className="code-line"><span className="ln">19</span><span>    data = request.get_json()</span></div>
        </div>
        <div className="statement tone-high">
          <span className="badge badge-high">High confidence</span>
          <p>Only librarians can add books. The route checks the user's role before saving anything.</p>
          <span className="source-chip tone-high">app/books.py:16-18</span>
        </div>
        <p className="sample-caption">Example answer. The highlighted lines match the confidence colour.</p>
      </aside>
    </main>
  );
}
