import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "../api.js";
import { useIndexStatus } from "../useIndexStatus.js";
import FileTree from "./FileTree.jsx";
import CodeViewer from "./CodeViewer.jsx";
import Overview from "./Overview.jsx";
import ChatPanel from "./ChatPanel.jsx";

function statusChip(status, error) {
  if (error) return { tone: "error", text: "Backend not reachable" };
  if (!status) return { tone: "wait", text: "Checking…" };
  switch (status.state) {
    case "ready": return { tone: "ready", text: "Ready for questions" };
    case "indexing":
      return { tone: "wait", text: status.total ? `Indexing ${status.done} of ${status.total}` : "Preparing the code…" };
    case "error": return { tone: "error", text: "Indexing failed" };
    default: return { tone: "wait", text: "Starting…" };
  }
}

export default function Workspace({ projectId, onNewProject, onLost }) {
  const [overview, setOverview] = useState(null);
  const [tree, setTree] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [tab, setTab] = useState("overview");
  const [file, setFile] = useState(null);
  const [fileError, setFileError] = useState("");
  const [fileLoading, setFileLoading] = useState(false);
  const [highlight, setHighlight] = useState(null);
  const requestId = useRef(0);
  const { status, error: statusError, start } = useIndexStatus(projectId);

  useEffect(() => {
    let alive = true;
    Promise.all([api.overview(projectId), api.tree(projectId)])
      .then(([o, t]) => {
        if (!alive) return;
        setOverview(o);
        setTree(t);
      })
      .catch((e) => {
        if (!alive) return;
        if (e instanceof ApiError && e.status === 404) onLost();
        else setLoadError(e.message);
      });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  const openFile = useCallback(
    async (path, mark = null) => {
      setTab("code");
      setHighlight(mark ? { ...mark, path } : null);
      if (file && file.path === path && !fileError) return;
      const id = ++requestId.current;
      setFileLoading(true);
      setFileError("");
      try {
        const f = await api.file(projectId, path);
        if (id === requestId.current) setFile(f);
      } catch (e) {
        if (id === requestId.current) {
          setFile({ path, content: "", language: null });
          setFileError(e.message);
        }
      } finally {
        if (id === requestId.current) setFileLoading(false);
      }
    },
    [projectId, file, fileError]
  );

  const chip = statusChip(status, statusError);
  const ready = status?.state === "ready";

  return (
    <div className="workspace">
      <header className="topbar">
        <span className="wordmark">Reponza</span>
        <span className="project-name" title={overview?.name}>{overview?.name || "Loading project…"}</span>
        <nav className="modes" aria-label="Modes">
          <button type="button" className="mode mode-active" aria-current="page">Explain</button>
          <button type="button" className="mode" disabled title="Coming soon">Practice and Debug</button>
        </nav>
        <span className={`chip chip-${chip.tone}`} role="status">{chip.text}</span>
        <button type="button" className="btn btn-quiet" onClick={onNewProject}>New project</button>
      </header>

      {status?.state === "error" && (
        <p className="banner banner-error banner-bar" role="alert">
          Indexing stopped: {status.error}
          <button type="button" className="btn btn-quiet" onClick={start}>Try again</button>
        </p>
      )}
      {statusError && <p className="banner banner-error banner-bar" role="alert">{statusError}</p>}
      {loadError && <p className="banner banner-error banner-bar" role="alert">{loadError}</p>}
      {ready && status.truncated && (
        <p className="banner banner-info banner-bar" role="status">
          Only the first {status.chunk_count} sections of code were indexed, so answers may miss parts of this project.
        </p>
      )}

      <div className="panes">
        <aside className="pane pane-files">
          {tree ? <FileTree tree={tree} selected={file?.path} onSelect={(p) => openFile(p)} /> : <p className="muted pad">Loading files…</p>}
        </aside>

        <main className="pane pane-main">
          <div className="tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === "overview"} className={`tab${tab === "overview" ? " tab-active" : ""}`} onClick={() => setTab("overview")}>Overview</button>
            <button type="button" role="tab" aria-selected={tab === "code"} className={`tab${tab === "code" ? " tab-active" : ""}`} onClick={() => setTab("code")}>Code</button>
          </div>
          <div className="pane-body">
            {tab === "overview"
              ? overview ? <Overview overview={overview} /> : <p className="muted pad">Reading the project…</p>
              : <CodeViewer file={file} loading={fileLoading} error={fileError} highlight={highlight} />}
          </div>
        </main>

        <aside className="pane pane-chat">
          <ChatPanel projectId={projectId} ready={ready} onOpenSource={openFile} />
        </aside>
      </div>
    </div>
  );
}
