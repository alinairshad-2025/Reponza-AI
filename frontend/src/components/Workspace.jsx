import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError } from "../api.js";
import { useIndexStatus } from "../useIndexStatus.js";
import { addRecent, getLayout, getSpotlight, saveLayout, setSpotlight } from "../storage.js";
import FileTree, { flattenFiles } from "./FileTree.jsx";
import EditorTabs from "./EditorTabs.jsx";
import CodeViewer from "./CodeViewer.jsx";
import Overview from "./Overview.jsx";
import ChatPanel from "./ChatPanel.jsx";
import CommandPalette from "./CommandPalette.jsx";
import StatusBar from "./StatusBar.jsx";
import Splitter from "./Splitter.jsx";
import { MarkerProgress } from "./Brand.jsx";
import Mascot from "./Mascot.jsx";
import Icon, { IconButton } from "./Icons.jsx";

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || "");

// Short text in the top bar; the full sentence lives in the tooltip.
function statusChip(status, error) {
  if (error) return { tone: "error", text: "Offline", title: "Backend not reachable" };
  if (!status) return { tone: "wait", text: "Checking", title: "Checking the project" };
  switch (status.state) {
    case "ready": return { tone: "ready", text: "Ready", title: "Ready for questions" };
    case "indexing":
      return status.total
        ? { tone: "wait", text: `Indexing ${Math.round((status.done / status.total) * 100)}%`, title: `Indexing ${status.done} of ${status.total} sections` }
        : { tone: "wait", text: "Preparing", title: "Preparing the code" };
    case "error": return { tone: "error", text: "Failed", title: "Indexing failed" };
    default: return { tone: "wait", text: "Starting", title: "Starting" };
  }
}

export default function Workspace({ projectId, theme, onToggleTheme, onNewProject, onLost, onPractice, active: visible = true }) {
  const [overview, setOverview] = useState(null);
  const [tree, setTree] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [tabs, setTabs] = useState([]);
  const [active, setActive] = useState("overview");
  const [fileState, setFileState] = useState({});
  const [highlight, setHighlight] = useState(null);
  const [layout, setLayout] = useState(getLayout);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [spotlight, setSpotlightOn] = useState(getSpotlight);
  const chatRef = useRef(null);
  const cache = useRef(new Map());
  const { status, error: statusError, start } = useIndexStatus(projectId);

  useEffect(() => { saveLayout(layout); }, [layout]);

  useEffect(() => {
    let alive = true;
    Promise.all([api.overview(projectId), api.tree(projectId)])
      .then(([o, t]) => {
        if (!alive) return;
        setOverview(o);
        setTree(t);
        addRecent(projectId, o.name);
        document.title = `${o.name} · Reponza`;
      })
      .catch((e) => {
        if (!alive) return;
        if (e instanceof ApiError && e.status === 404) onLost();
        else setLoadError(e.message);
      });
    return () => { alive = false; document.title = "Reponza AI"; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  // One fetch per file, shared by the editor tabs and the code previews inside answers.
  const loadFile = useCallback((path) => {
    if (!cache.current.has(path)) {
      const p = api.file(projectId, path);
      cache.current.set(path, p);
      p.catch(() => cache.current.delete(path));
    }
    return cache.current.get(path);
  }, [projectId]);

  const openFile = useCallback(async (path, mark = null) => {
    setTabs((t) => (t.includes(path) ? t : [...t, path]));
    setActive(path);
    setHighlight(mark ? { ...mark, path } : null);
    setFileState((s) => (s[path]?.data ? s : { ...s, [path]: { status: "loading" } }));
    try {
      const data = await loadFile(path);
      setFileState((s) => ({ ...s, [path]: { status: "ready", data } }));
    } catch (e) {
      setFileState((s) => ({ ...s, [path]: { status: "error", error: e.message } }));
    }
  }, [loadFile]);

  const closeTab = (path) => {
    const i = tabs.indexOf(path);
    const next = tabs.filter((p) => p !== path);
    setTabs(next);
    if (active === path) setActive(next[i] ?? next[i - 1] ?? "overview");
  };

  const toggleSpotlight = useCallback(() => setSpotlightOn((on) => { setSpotlight(!on); return !on; }), []);
  const showChat = () => setLayout((l) => (l.showRight ? l : { ...l, showRight: true }));
  const askPanda = useCallback((text, opts) => { showChat(); setTimeout(() => chatRef.current?.ask(text, opts), 0); }, []);
  const explainFile = () => askPanda(`Explain what ${active} does in simple terms: its purpose, its main functions or classes, and how it connects to other files.`, { path: null });
  const summarize = () => askPanda("What does this project do? Summarize its purpose, its structure and its main technologies.", { path: null });

  useEffect(() => {
    if (!visible) return undefined; // Practice and Debug is open on top: leave the shortcuts to it
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === "k") { e.preventDefault(); setPaletteOpen((o) => !o); }
      else if (k === "b") { e.preventDefault(); setLayout((l) => ({ ...l, showLeft: !l.showLeft })); }
      else if (k === "j") { e.preventDefault(); setLayout((l) => ({ ...l, showRight: !l.showRight })); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible]);

  const files = useMemo(() => (tree ? flattenFiles(tree).map((f) => f.path) : []), [tree]);
  const languages = useMemo(() => Object.fromEntries((tree ? flattenFiles(tree) : []).map((f) => [f.path, f.language])), [tree]);
  const chip = statusChip(status, statusError);
  const ready = status?.state === "ready";
  const onFile = active !== "overview";
  const current = onFile ? fileState[active] : null;
  const name = overview?.name;

  const actions = [
    { id: "explain", label: "Explain this file", hint: onFile ? active.split("/").pop() : "", disabled: !onFile || !ready, run: explainFile },
    { id: "summary", label: "Summarize this project", disabled: !ready, run: summarize },
    { id: "spotlight", label: spotlight ? "Turn the reading spotlight off" : "Turn the reading spotlight on", disabled: !onFile, run: toggleSpotlight },
    { id: "theme", label: theme === "dark" ? "Switch to the light theme" : "Switch to the dark theme", run: onToggleTheme },
    { id: "left", label: "Show or hide the file list", hint: isMac ? "⌘B" : "Ctrl B", run: () => setLayout((l) => ({ ...l, showLeft: !l.showLeft })) },
    { id: "right", label: "Show or hide the chat", hint: isMac ? "⌘J" : "Ctrl J", run: () => setLayout((l) => ({ ...l, showRight: !l.showRight })) },
    ...(onPractice ? [{ id: "practice", label: "Open Practice and Debug", run: onPractice }] : []),
    { id: "new", label: "Open another project", run: onNewProject },
  ];

  return (
    <div className="app">
      <header className="topbar">
        <div className="tb-left">
          <div className="brand"><Mascot size={38} title="Reponza" /></div>
          <span className="tb-sep" aria-hidden="true">/</span>
          <div className="tb-project" title={name}><span>{name || "Loading…"}</span></div>
        </div>
        <nav className="modes" aria-label="Modes">
          <button type="button" className="mode mode-on" aria-current="page">Explain</button>
          <button type="button" className="mode" onClick={onPractice} disabled={!onPractice} aria-label="Practice and Debug" title="Practice and Debug">Practice</button>
        </nav>
        <div className="tb-right">
          <button type="button" className="searchbox" onClick={() => setPaletteOpen(true)} aria-label="Search files or ask Panda" title="Search files or ask Panda">
            <Icon name="search" /><span>Search</span><kbd>{isMac ? "⌘K" : "Ctrl K"}</kbd>
          </button>
          <span className={`chip chip-${chip.tone}`} role="status" title={chip.title}>{chip.text}</span>
          <span className="tb-tools">
            <IconButton icon="panelLeft" label="Show or hide the file list" active={layout.showLeft} onClick={() => setLayout((l) => ({ ...l, showLeft: !l.showLeft }))} />
            <IconButton icon="panelRight" label="Show or hide the chat" active={layout.showRight} onClick={() => setLayout((l) => ({ ...l, showRight: !l.showRight }))} />
            <IconButton icon={theme === "dark" ? "sun" : "moon"} label={theme === "dark" ? "Switch to the light theme" : "Switch to the dark theme"} onClick={onToggleTheme} />
          </span>
          <button type="button" className="btn btn-small btn-new" onClick={onNewProject} aria-label="New project" title="Open another project"><Icon name="plus" size={14} />New</button>
        </div>
      </header>

      {status?.state === "indexing" && <MarkerProgress done={status.done} total={status.total} label="Indexing progress" />}
      {status?.state === "error" && (
        <p className="banner banner-error banner-bar" role="alert">Indexing stopped: {status.error}<button type="button" className="btn btn-small" onClick={start}>Try again</button></p>
      )}
      {statusError && <p className="banner banner-error banner-bar" role="alert">{statusError}</p>}
      {loadError && <p className="banner banner-error banner-bar" role="alert">{loadError}</p>}
      {ready && status.truncated && (
        <p className="banner banner-info banner-bar" role="status">Only the first {status.chunk_count} sections of code were indexed, so my answers may miss parts of this project.</p>
      )}

      <div className="panes">
        {layout.showLeft && (
          <>
            <aside className="pane pane-files" style={{ width: layout.left }}>
              {tree ? <FileTree tree={tree} selected={onFile ? active : null} onSelect={(p) => openFile(p)} /> : <p className="muted pad">Loading files…</p>}
            </aside>
            <Splitter label="Resize the file list" onDrag={(dx) => setLayout((l) => ({ ...l, left: clamp(l.left + dx, 180, 440) }))} />
          </>
        )}

        <main className="pane pane-main">
          <EditorTabs tabs={tabs} active={active} languages={languages} onSelect={setActive} onClose={closeTab} />
          <div className="pane-body">
            {!onFile ? (
              overview && tree ? <Overview overview={overview} tree={tree} ready={ready} onOpenFile={(p) => openFile(p)} onAsk={summarize} /> : <p className="muted pad">Reading the project…</p>
            ) : (
              <CodeViewer file={current?.data} loading={current?.status === "loading"} error={current?.error} highlight={highlight} theme={theme}
                          onExplain={ready ? explainFile : undefined} spotlight={spotlight} onToggleSpotlight={toggleSpotlight} />
            )}
          </div>
        </main>

        {layout.showRight && <Splitter label="Resize the chat" onDrag={(dx) => setLayout((l) => ({ ...l, right: clamp(l.right - dx, 320, 680) }))} />}
        <aside className={`pane pane-chat${layout.showRight ? "" : " pane-hidden"}`} style={{ width: layout.right }}>
          <ChatPanel ref={chatRef} projectId={projectId} projectName={name} ready={ready} activePath={onFile ? active : null}
                     onOpenSource={openFile} loadFile={loadFile} />
        </aside>
      </div>

      <StatusBar projectName={name} activePath={onFile ? active : null} language={onFile ? languages[active] : null} highlight={highlight} status={status} />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} files={files} actions={actions} canAsk={ready}
                      onOpenFile={(p) => openFile(p)} onAsk={(q) => askPanda(q)} />
    </div>
  );
}
