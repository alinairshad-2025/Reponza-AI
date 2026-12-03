import { useCallback, useEffect, useRef, useState } from "react";
import Editor from "@monaco-editor/react";
import { api } from "../api.js";
import Mascot from "./Mascot.jsx";
import Icon, { IconButton, StopIcon } from "./Icons.jsx";
import { MarkerProgress, Wordmark } from "./Brand.jsx";
import "../practice.css";

// ---------------------------------------------------------------------------------------------
// Practice and Debug: write Python, run it in the backend sandbox, and get a plain-language
// explanation when it fails. The backend decides what went wrong (category, error, line); the model
// only explains it. This screen just shows what POST /api/practice/run returns.
// ---------------------------------------------------------------------------------------------

const CODE_KEY = "reponza.practice.code";
const STDIN_KEY = "reponza.practice.stdin";
const PREFS_KEY = "reponza.practice.prefs";

export const ANSWER_LANGUAGES = [["auto", "Auto"], ["English", "English"], ["Roman Urdu", "Roman Urdu"], ["Chinese", "中文"]];
const DEFAULT_PREFS = { answerLang: "auto", explain: true, solution: false };

export const STARTER = `# Write your Python code here, then press Run (Ctrl+Enter).
def greet(name):
    return "Hello, " + name + "!"


for person in ["Ayesha", "Bilal", "Sara"]:
    print(greet(person))
`;

// Small programs that show each kind of result, so a learner can see what every message looks like.
export const EXAMPLES = [
  { id: "input", label: "Reads input (works)", stdin: "Sara\n", code: 'name = input("What is your name? ")\nprint("Hello,", name)\n' },
  { id: "syntax", label: "Syntax error", code: "def add(a, b)\n    return a + b\n\nprint(add(2, 3))\n" },
  { id: "name", label: "Name error", code: "total = 10\nprint(totl)\n" },
  { id: "type", label: "Type error", code: 'age = 20\nprint("I am " + age + " years old")\n' },
  { id: "index", label: "Index error", code: 'fruits = ["apple", "banana"]\nprint(fruits[2])\n' },
  { id: "zero", label: "Division by zero", code: "def average(numbers):\n    return sum(numbers) / len(numbers)\n\nprint(average([]))\n" },
  { id: "loop", label: "Endless loop (time limit)", code: "count = 0\nwhile True:\n    count += 1\n" },
  { id: "memory", label: "Too much memory", code: 'data = []\nwhile True:\n    data.append("x" * 10_000_000)\n' },
];

const CATEGORY = {
  none: { label: "Ran successfully", tone: "high" },
  syntax_error: { label: "Syntax error", tone: "low" },
  runtime_error: { label: "Runtime error", tone: "low" },
  timeout: { label: "Time limit reached", tone: "medium" },
  memory_limit: { label: "Memory limit reached", tone: "medium" },
  exit_code: { label: "Ended with an error code", tone: "medium" },
};
const categoryInfo = (c) => CATEGORY[c] || { label: "Something went wrong", tone: "low" };

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || "");

// ---- localStorage helpers (guarded: storage can be blocked or full) ----
function readText(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v;
  } catch {
    return fallback;
  }
}
function writeText(key, value) {
  try { localStorage.setItem(key, value); } catch { /* ignore */ }
}
function readPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY));
    if (!p || typeof p !== "object") return DEFAULT_PREFS;
    return {
      answerLang: ANSWER_LANGUAGES.some(([v]) => v === p.answerLang) ? p.answerLang : DEFAULT_PREFS.answerLang,
      explain: typeof p.explain === "boolean" ? p.explain : DEFAULT_PREFS.explain,
      solution: typeof p.solution === "boolean" ? p.solution : DEFAULT_PREFS.solution,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function PlayIcon({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M4.5 2.8v10.4a.6.6 0 0 0 .92.5l8.1-5.2a.6.6 0 0 0 0-1L5.42 2.3a.6.6 0 0 0-.92.5Z" fill="currentColor" />
    </svg>
  );
}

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

function sandboxChip(sandbox) {
  switch (sandbox.state) {
    case "ready": return { tone: "ready", text: "Sandbox ready" };
    case "not_ready": return { tone: "error", text: "Docker not ready" };
    case "unreachable": return { tone: "error", text: "Backend not reachable" };
    default: return { tone: "wait", text: "Checking sandbox…" };
  }
}

// ---- the result of one run ----
function Output({ title, text, tone }) {
  return (
    <section className="pr-block" aria-label={title}>
      <h3>{title}</h3>
      <pre className={`pr-pre${tone === "error" ? " pr-pre-err" : ""}`}>{text}</pre>
    </section>
  );
}

function Explanation({ result, onApplyFix, onShowSolution, busy }) {
  const [copied, setCopied] = useState(false);
  const ex = result.explanation;
  if (!ex) return null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(ex.fixed_code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard blocked: nothing to do */ }
  };
  return (
    <section className="pr-card" aria-label="Explanation">
      <h2>Panda explains</h2>
      <div className="pr-point"><h3>What happened</h3><p>{ex.what_happened}</p></div>
      <div className="pr-point"><h3>Why</h3><p>{ex.why}</p></div>
      <div className="pr-point pr-hint"><h3>Hint</h3><p>{ex.hint}</p></div>
      {ex.fixed_code ? (
        <div className="pr-point">
          <h3>Corrected program</h3>
          <pre className="pr-pre pr-fix">{ex.fixed_code}</pre>
          <div className="pr-actions">
            <button type="button" className="btn btn-small" onClick={() => onApplyFix(ex.fixed_code)}>Put it in the editor</button>
            <button type="button" className="text-btn" onClick={copy}><Icon name={copied ? "check" : "copy"} size={13} />{copied ? "Copied" : "Copy"}</button>
          </div>
        </div>
      ) : (
        <div className="pr-actions">
          <button type="button" className="text-btn" onClick={onShowSolution} disabled={busy}>
            Show me a corrected program
          </button>
          <span className="muted pr-small">I’ll run your code again and include one.</span>
        </div>
      )}
    </section>
  );
}

function ResultView({ result, onJump, onExplain, onApplyFix, onShowSolution, busy, explainOn }) {
  const info = categoryInfo(result.category);
  const err = result.error;
  const failed = result.status === "error";
  const hasOut = Boolean(result.stdout);
  const hasErr = Boolean(result.stderr);
  const canExplain = failed && !result.explanation && !result.explanation_error && !explainOn;

  return (
    <div className="pr-result">
      <div className="pr-sum">
        <Mascot head size={32} mood={failed ? "oops" : "happy"} />
        <span className={`tone-pill tone-pill-${info.tone}`}>{info.label}</span>
        <span className="pr-meta">{result.duration_ms} ms · exit code {result.exit_code ?? "none"}</span>
      </div>

      {err && (
        <p className={`pr-errline pr-errline-${info.tone}`} role="alert">
          <span><b>{err.type}</b>{err.message ? `: ${err.message}` : ""}</span>
          {err.line ? (
            <button type="button" className="link-btn" onClick={() => onJump(err.line)}>line {err.line}</button>
          ) : null}
        </p>
      )}

      {hasOut && <Output title="Output" text={result.stdout} />}
      {hasErr && <Output title="Error output" text={result.stderr} tone="error" />}
      {!hasOut && !hasErr && !failed && <p className="muted">The program finished without printing anything.</p>}
      {result.truncated && (
        <p className="banner banner-info" role="status">
          The program printed more than I keep, so the output is cut at {result.limits?.max_output_kb ?? 64} KB.
        </p>
      )}

      {result.explanation_error && (
        <p className="banner banner-info" role="status">I couldn’t explain this one: {result.explanation_error}</p>
      )}
      {canExplain && (
        <div className="pr-actions">
          <button type="button" className="btn btn-small" disabled={busy} onClick={onExplain}>Explain this error</button>
          <span className="muted pr-small">I’ll run it again and ask Panda about it.</span>
        </div>
      )}
      <Explanation result={result} onApplyFix={onApplyFix} onShowSolution={onShowSolution} busy={busy} />

      {result.limits && (
        <p className="fineprint">
          Limits for every run: {result.limits.time_seconds} seconds, {result.limits.memory_mb} MB of memory, {result.limits.max_output_kb} KB of output.
        </p>
      )}
    </div>
  );
}

export default function PracticeScreen({ theme, onToggleTheme, onBack, hasProject = false }) {
  const [code, setCode] = useState(() => readText(CODE_KEY, STARTER));
  const [stdin, setStdin] = useState(() => readText(STDIN_KEY, ""));
  const [prefs, setPrefs] = useState(readPrefs);
  const [sandbox, setSandbox] = useState({ state: "checking", message: "" });
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(null);
  const [runError, setRunError] = useState(null); // { message, info }
  const [errorLine, setErrorLine] = useState(null);
  const [undo, setUndo] = useState(null); // { code, stdin, label }

  const editorRef = useRef(null);
  const monacoRef = useRef(null);
  const marks = useRef(null);
  const abortRef = useRef(null);
  const runningRef = useRef(false);
  const aliveRef = useRef(true);
  // Always holds the latest values, so Monaco's key command and window handlers never use stale ones.
  const latest = useRef({ code, stdin, prefs, errorLine, sandbox });
  latest.current = { code, stdin, prefs, errorLine, sandbox };

  useEffect(() => { writeText(CODE_KEY, code); }, [code]);
  useEffect(() => { writeText(STDIN_KEY, stdin); }, [stdin]);
  useEffect(() => { writeText(PREFS_KEY, JSON.stringify(prefs)); }, [prefs]);

  useEffect(() => {
    aliveRef.current = true;
    document.title = "Practice and Debug · Reponza";
    return () => {
      aliveRef.current = false;
      abortRef.current?.abort();
      document.title = "Reponza AI";
    };
  }, []);

  // Asks the backend if Docker and the sandbox image are ready. Returns true when they are.
  const checkSandbox = useCallback(async () => {
    setSandbox({ state: "checking", message: "" });
    try {
      const s = await api.practiceStatus();
      const ready = Boolean(s.docker_available && s.image_ready);
      if (aliveRef.current) {
        setSandbox(ready
          ? { state: "ready", message: "" }
          : { state: "not_ready", message: s.message || "Docker is not ready. Start Docker Desktop and try again." });
      }
      return ready;
    } catch (e) {
      if (aliveRef.current) setSandbox({ state: "unreachable", message: e.message });
      return false;
    }
  }, []);
  useEffect(() => { checkSandbox(); }, [checkSandbox]);

  // ---- editor marks: the line where the last run failed ----
  const applyMarks = useCallback(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco) return;
    marks.current?.clear();
    marks.current = null;
    const line = latest.current.errorLine;
    const model = editor.getModel();
    if (!line || !model) return;
    const n = Math.min(Math.max(1, line), model.getLineCount());
    marks.current = editor.createDecorationsCollection([
      { range: new monaco.Range(n, 1, n, 1), options: { isWholeLine: true, className: "pr-err-line", linesDecorationsClassName: "pr-err-gutter" } },
    ]);
    editor.revealLineInCenterIfOutsideViewport(n);
  }, []);
  useEffect(() => { applyMarks(); }, [errorLine, applyMarks]);

  const jumpToLine = useCallback((line) => {
    const editor = editorRef.current;
    if (!editor) return;
    const n = Math.min(Math.max(1, line), editor.getModel()?.getLineCount() ?? line);
    editor.revealLineInCenter(n);
    editor.setPosition({ lineNumber: n, column: 1 });
    editor.focus();
  }, []);

  // ---- running ----
  const run = useCallback(async (override = {}) => {
    if (runningRef.current) return;
    const { code: src, stdin: input, prefs: p } = latest.current;
    if (!src.trim()) {
      setRunError({ message: "Write some code first, then run it." });
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    runningRef.current = true;
    setRunning(true);
    setRunError(null);
    try {
      // If the sandbox was not ready a moment ago, look again first. This way a run is never sent (and
      // its error never explained by the model) while Docker is switched off.
      const known = latest.current.sandbox.state;
      if ((known === "not_ready" || known === "unreachable") && !(await checkSandbox())) {
        if (aliveRef.current) setRunError({ message: "The sandbox isn’t ready, so I didn’t run your code. Fix the problem shown at the top, then press Run again." });
        return;
      }
      const res = await api.practiceRun({
        code: src,
        language: "python",
        stdin: input,
        explain: override.explain ?? p.explain,
        answer_language: p.answerLang,
        give_solution: override.solution ?? p.solution,
      }, controller.signal);
      if (!aliveRef.current) return;
      setResult(res);
      setErrorLine(res.error?.line ?? null);
    } catch (e) {
      if (!aliveRef.current) return;
      if (e?.name === "AbortError") {
        setRunError({ message: "Stopped. Run it again whenever you like.", info: true });
      } else {
        setRunError({ message: e.message });
        if (e.status === 503) checkSandbox(); // Docker may have stopped: refresh the chip
      }
    } finally {
      runningRef.current = false;
      abortRef.current = null;
      if (aliveRef.current) setRunning(false);
    }
  }, [checkSandbox]);

  const runRef = useRef(run);
  runRef.current = run;
  const stop = () => abortRef.current?.abort();

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        runRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function handleMount(editor, monaco) {
    editorRef.current = editor;
    monacoRef.current = monaco;
    // Monaco swallows Ctrl+Enter (it inserts a line), so the editor needs its own command.
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => runRef.current());
    editor.onDidChangeModelContent(applyMarks);
    applyMarks();
  }

  // ---- changing the code from outside the editor (examples, reset, applying a fix) ----
  function replaceCode(nextCode, nextStdin, label, { clearResult = true } = {}) {
    setUndo({ code, stdin, label });
    setCode(nextCode);
    if (nextStdin !== undefined) setStdin(nextStdin);
    setErrorLine(null);
    setRunError(null);
    if (clearResult) setResult(null);
  }
  function loadExample(id) {
    const ex = EXAMPLES.find((x) => x.id === id);
    if (ex) replaceCode(ex.code, ex.stdin ?? "", `Loaded the example “${ex.label}”.`);
  }
  const reset = () => replaceCode(STARTER, "", "Went back to the starter program.");
  const applyFix = (fixed) => replaceCode(fixed, undefined, "Put the corrected program in the editor.", { clearResult: false });
  function doUndo() {
    if (!undo) return;
    setCode(undo.code);
    setStdin(undo.stdin);
    setErrorLine(null);
    setUndo(null);
  }

  const setPref = (key, value) => setPrefs((p) => ({ ...p, [key]: value }));
  const chip = sandboxChip(sandbox);
  const mood = running ? "reading" : result?.status === "error" ? "oops" : result ? "happy" : "idle";
  const sandboxBroken = sandbox.state === "not_ready" || sandbox.state === "unreachable";

  return (
    <div className="app practice">
      <header className="topbar">
        <div className="brand"><span className="brand-mark" aria-hidden="true">R</span><Wordmark /></div>
        <nav className="modes" aria-label="Modes">
          <button type="button" className="mode" onClick={onBack} title={hasProject ? "Back to your project" : "Back to the home page"}>Explain</button>
          <button type="button" className="mode mode-on" aria-current="page">Practice and Debug</button>
        </nav>
        <span className="spacer" />
        <span className={`chip chip-${chip.tone}`} role="status">{chip.text}</span>
        <IconButton icon={theme === "dark" ? "sun" : "moon"} label={theme === "dark" ? "Switch to the light theme" : "Switch to the dark theme"} onClick={onToggleTheme} />
      </header>

      {sandboxBroken && (
        <p className="banner banner-error banner-bar" role="alert">
          <span>{sandbox.message}</span>
          <button type="button" className="btn btn-small" onClick={checkSandbox}>Check again</button>
        </p>
      )}

      <div className="pr-panes">
        {/* ---------- left: the editor ---------- */}
        <section className="pr-col" aria-label="Your code">
          <div className="pr-bar">
            <span className="pr-file"><Icon name="file" size={14} />main.py</span>
            <span className="spacer" />
            <label className="pr-pick">
              <span className="sr-only">Load an example</span>
              <select value="" onChange={(e) => loadExample(e.target.value)} disabled={running}>
                <option value="">Examples…</option>
                {EXAMPLES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
              </select>
            </label>
            <button type="button" className="btn btn-small" onClick={reset} disabled={running}>Reset</button>
            {running ? (
              <button type="button" className="btn btn-primary pr-run" onClick={stop}><StopIcon />Stop</button>
            ) : (
              <button type="button" className="btn btn-primary pr-run" onClick={() => run()} title={`Run (${isMac ? "⌘" : "Ctrl"}+Enter)`}>
                <PlayIcon />Run
              </button>
            )}
          </div>

          {undo && (
            <p className="banner banner-info banner-bar pr-undo" role="status">
              <span>{undo.label}</span>
              <span className="pr-undo-actions">
                <button type="button" className="btn btn-small" onClick={doUndo}>Undo</button>
                <IconButton icon="x" label="Dismiss" onClick={() => setUndo(null)} />
              </span>
            </p>
          )}

          <div className="pr-editor">
            <Editor
              height="100%"
              path="main.py"
              language="python"
              value={code}
              theme={theme === "dark" ? "reponza-dark" : "reponza-light"}
              beforeMount={beforeMount}
              onMount={handleMount}
              onChange={(v) => { setCode(v ?? ""); setErrorLine(null); }}
              loading={<div className="viewer-loading"><span className="spinner" aria-hidden="true" />Starting the code editor…</div>}
              options={{
                minimap: { enabled: false }, fontSize: 13,
                fontFamily: '"JetBrains Mono", Consolas, "Courier New", monospace', fontLigatures: false,
                scrollBeyondLastLine: false, automaticLayout: true, tabSize: 4, insertSpaces: true,
                padding: { top: 12, bottom: 12 }, renderLineHighlight: "line",
              }}
            />
          </div>

          <div className="pr-under">
            <div className="pr-field">
              <label htmlFor="pr-stdin" className="pr-label">Input for <code>input()</code> (one line per call)</label>
              <textarea id="pr-stdin" className="pr-stdin" rows={2} value={stdin} spellCheck="false" placeholder="Leave empty if your program doesn’t ask for input"
                        onChange={(e) => setStdin(e.target.value)} />
            </div>
            <div className="pr-options">
              <button type="button" className={`toggle${prefs.explain ? " toggle-on" : ""}`} aria-pressed={prefs.explain}
                      onClick={() => setPref("explain", !prefs.explain)} title="When a run fails, ask Panda to explain the mistake">
                Explain errors
              </button>
              <button type="button" className={`toggle${prefs.solution && prefs.explain ? " toggle-on" : ""}`} aria-pressed={prefs.solution && prefs.explain}
                      disabled={!prefs.explain} onClick={() => setPref("solution", !prefs.solution)}
                      title="Also show a corrected program. Off by default, so you get a hint and try the fix yourself first">
                Include the solution
              </button>
              <label className="lang-pick">
                <span className="sr-only">Explain in</span>
                <select value={prefs.answerLang} onChange={(e) => setPref("answerLang", e.target.value)}>
                  {ANSWER_LANGUAGES.map(([v, l]) => <option key={v} value={v}>{v === "auto" ? "Explain in: Auto" : l}</option>)}
                </select>
              </label>
            </div>
            <p className="fineprint">
              Your code runs in a locked-down Docker box (no internet). Only code you type here is run, never code from an imported repository.
              When a run fails, the code and the error are sent to Google’s Gemini API to be explained, so please don’t paste private code.
            </p>
          </div>
        </section>

        {/* ---------- right: the result ---------- */}
        <section className="pr-col pr-col-result" aria-label="Result" aria-busy={running}>
          {running && <MarkerProgress label="Running your code" />}
          <div className="pr-scroll">
            {running && (
              <p className="pr-running" role="status"><span className="spinner" aria-hidden="true" />Running your code…</p>
            )}
            {runError && (
              <p className={`banner ${runError.info ? "banner-info" : "banner-error"}`} role={runError.info ? "status" : "alert"}>{runError.message}</p>
            )}
            {result ? (
              <ResultView result={result} busy={running} explainOn={prefs.explain}
                          onJump={jumpToLine} onExplain={() => run({ explain: true })}
                          onShowSolution={() => run({ explain: true, solution: true })} onApplyFix={applyFix} />
            ) : !running && !runError && (
              <div className="pr-empty">
                <Mascot mood={mood} size={92} look title="Panda, your guide" />
                <h2>Run your code to see what happens</h2>
                <p>
                  Press <b>Run</b> or <kbd>{isMac ? "⌘" : "Ctrl"}</kbd> + <kbd>Enter</kbd>. If something goes wrong I’ll tell you what happened and why,
                  and give you a hint instead of the answer. Try an example from the list to see how each kind of error looks.
                </p>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
