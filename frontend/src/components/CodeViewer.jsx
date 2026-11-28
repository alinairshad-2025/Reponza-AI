import { useCallback, useEffect, useRef } from "react";
import Editor from "@monaco-editor/react";
import { monacoLanguage } from "../lang.js";
import Icon from "./Icons.jsx";
import Mascot from "./Mascot.jsx";
import { Marker } from "./Brand.jsx";

const TONE_LABEL = { high: "High confidence", medium: "Medium confidence", low: "Low confidence" };

function beforeMount(monaco) {
  monaco.editor.defineTheme("reponza-light", {
    base: "vs", inherit: true, rules: [],
    colors: {
      "editor.background": "#FFFFFF", "editorGutter.background": "#FFFFFF",
      "editorLineNumber.foreground": "#9AA3BC", "editorLineNumber.activeForeground": "#4B5470",
    },
  });
  monaco.editor.defineTheme("reponza-dark", {
    base: "vs-dark", inherit: true, rules: [],
    colors: {
      "editor.background": "#11172B", "editorGutter.background": "#11172B",
      "editorLineNumber.foreground": "#4F5A7D", "editorLineNumber.activeForeground": "#A5AFCB",
    },
  });
}

export default function CodeViewer({ file, loading, error, highlight, theme = "light", onExplain, spotlight = false, onToggleSpotlight }) {
  const editorRef = useRef(null);
  const monacoRef = useRef(null);
  const decorations = useRef(null);
  // Always holds the latest props, so Monaco event handlers never use stale values.
  const latest = useRef({ file, highlight, spotlight });
  latest.current = { file, highlight, spotlight };

  const applyHighlight = useCallback(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco) return;
    decorations.current?.clear();
    decorations.current = null;
    const { file: f, highlight: h, spotlight: spot } = latest.current;
    if (!h || !f || h.path !== f.path) return;
    const model = editor.getModel();
    if (!model) return;
    const last = model.getLineCount();
    const start = Math.min(Math.max(1, h.start), last);
    const end = Math.min(Math.max(start, h.end), last);
    const list = [
      {
        range: new monaco.Range(start, 1, end, 1),
        options: { isWholeLine: true, className: `mark-${h.tone}`, linesDecorationsClassName: `gutter-${h.tone}` },
      },
    ];
    // Reading spotlight: dim every line outside the cited range, like a reading ruler.
    if (spot) {
      if (start > 1) list.push({ range: new monaco.Range(1, 1, start, 1), options: { inlineClassName: "spot-dim" } });
      if (end < last) list.push({ range: new monaco.Range(end + 1, 1, last, model.getLineMaxColumn(last)), options: { inlineClassName: "spot-dim" } });
    }
    decorations.current = editor.createDecorationsCollection(list);
    editor.revealLineInCenter(start);
  }, []);

  useEffect(() => { applyHighlight(); }, [highlight, file, spotlight, applyHighlight]);

  function handleMount(editor, monaco) {
    editorRef.current = editor;
    monacoRef.current = monaco;
    // Monaco drops decorations whenever the model or its text is replaced (this happens when a
    // file's content arrives after the editor was created), so apply them again after each change.
    editor.onDidChangeModel(applyHighlight);
    editor.onDidChangeModelContent(applyHighlight);
    applyHighlight();
  }

  if (!file && !loading) {
    return (
      <div className="empty">
        <Mascot size={110} mood="idle" look />
        <h2>Pick a <Marker variant={1}>file</Marker> to read</h2>
        <p>Choose one from the list, press Ctrl+K to search, or click a file reference in one of my answers.</p>
      </div>
    );
  }

  const crumbs = (file?.path || "").split("/").filter(Boolean);
  const marked = highlight && file && highlight.path === file.path;

  return (
    <div className="viewer">
      <div className="viewer-head">
        <div className="crumbs" aria-label="File path">
          {crumbs.length ? crumbs.map((c, i) => (
            <span key={i} className={i === crumbs.length - 1 ? "crumb-last" : ""}>{i > 0 && <Icon name="chevron" size={11} className="crumb-sep" />}{c}</span>
          )) : <span>Loading…</span>}
        </div>
        {marked && (
          <span className={`tone-pill tone-pill-${highlight.tone}`}>Lines {highlight.start}-{highlight.end} · {TONE_LABEL[highlight.tone] || "referenced"}</span>
        )}
        {marked && onToggleSpotlight && (
          <button type="button" className={`toggle${spotlight ? " toggle-on" : ""}`} aria-pressed={spotlight} onClick={onToggleSpotlight}
                  title="Dim every line except the ones my answer used">
            <Icon name="eye" size={14} />Spotlight
          </button>
        )}
        {onExplain && file && !error && (
          <button type="button" className="btn btn-small" onClick={onExplain}>Explain this file</button>
        )}
      </div>
      {error ? (
        <div className="empty">
          <Mascot size={96} mood="oops" />
          <h2>I can’t show this file</h2>
          <p>{error}</p>
        </div>
      ) : (
        <div className="viewer-body">
          {loading && <div className="viewer-loading"><span className="spinner" aria-hidden="true" />Opening the file…</div>}
          <Editor
            height="100%"
            path={file?.path}
            value={file?.content ?? ""}
            language={monacoLanguage(file?.language)}
            theme={theme === "dark" ? "reponza-dark" : "reponza-light"}
            beforeMount={beforeMount}
            onMount={handleMount}
            loading={<div className="viewer-loading"><span className="spinner" aria-hidden="true" />Starting the code viewer…</div>}
            options={{
              readOnly: true, minimap: { enabled: false }, fontSize: 13,
              fontFamily: '"JetBrains Mono", Consolas, "Courier New", monospace', fontLigatures: false,
              scrollBeyondLastLine: false, renderLineHighlight: "none", automaticLayout: true,
              padding: { top: 12, bottom: 12 }, domReadOnly: true,
            }}
          />
        </div>
      )}
    </div>
  );
}
