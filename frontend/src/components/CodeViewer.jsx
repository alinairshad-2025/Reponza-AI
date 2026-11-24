import { useEffect, useRef } from "react";
import Editor from "@monaco-editor/react";
import { monacoLanguage } from "../lang.js";

const TONE_LABEL = { high: "High confidence", medium: "Medium confidence", low: "Low confidence" };

function beforeMount(monaco) {
  monaco.editor.defineTheme("reponza", {
    base: "vs",
    inherit: true,
    rules: [],
    colors: {
      "editor.background": "#fbfcfe",
      "editorGutter.background": "#fbfcfe",
      "editorLineNumber.foreground": "#9aa3b7",
      "editorLineNumber.activeForeground": "#4a5368",
    },
  });
}

export default function CodeViewer({ file, loading, error, highlight }) {
  const editorRef = useRef(null);
  const monacoRef = useRef(null);
  const decorations = useRef(null);

  function applyHighlight() {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco) return;
    decorations.current?.clear();
    decorations.current = null;
    if (!highlight || !file || highlight.path !== file.path) return;
    const model = editor.getModel();
    if (!model) return;
    const last = model.getLineCount();
    const start = Math.min(Math.max(1, highlight.start), last);
    const end = Math.min(Math.max(start, highlight.end), last);
    decorations.current = editor.createDecorationsCollection([
      {
        range: new monaco.Range(start, 1, end, 1),
        options: {
          isWholeLine: true,
          className: `mark-${highlight.tone}`,
          linesDecorationsClassName: `gutter-${highlight.tone}`,
        },
      },
    ]);
    editor.revealLineInCenter(start);
  }

  useEffect(applyHighlight, [highlight, file]);

  if (!file && !loading) {
    return (
      <div className="empty">
        <h2>Pick a file to read</h2>
        <p>Choose one from the list on the left, or click a file reference under any answer.</p>
      </div>
    );
  }

  return (
    <div className="viewer">
      <div className="viewer-head">
        <span className="viewer-path">{file?.path || "Loading…"}</span>
        {highlight && file && highlight.path === file.path && (
          <span className={`badge badge-${highlight.tone}`}>
            Lines {highlight.start}-{highlight.end} · {TONE_LABEL[highlight.tone] || "referenced"}
          </span>
        )}
      </div>
      {error ? (
        <div className="empty">
          <h2>This file cannot be shown</h2>
          <p>{error}</p>
        </div>
      ) : (
        <div className="viewer-body">
          {loading && <div className="viewer-loading"><span className="spinner" aria-hidden="true" />Loading file…</div>}
          <Editor
            height="100%"
            path={file?.path}
            value={file?.content ?? ""}
            language={monacoLanguage(file?.language)}
            theme="reponza"
            beforeMount={beforeMount}
            onMount={(editor, monaco) => {
              editorRef.current = editor;
              monacoRef.current = monaco;
              applyHighlight();
            }}
            loading={<div className="viewer-loading"><span className="spinner" aria-hidden="true" />Starting the code viewer…</div>}
            options={{
              readOnly: true,
              minimap: { enabled: false },
              fontSize: 13,
              fontFamily: '"JetBrains Mono", Consolas, "Courier New", monospace',
              scrollBeyondLastLine: false,
              renderLineHighlight: "none",
              automaticLayout: true,
              padding: { top: 12, bottom: 12 },
              domReadOnly: true,
            }}
          />
        </div>
      )}
    </div>
  );
}
