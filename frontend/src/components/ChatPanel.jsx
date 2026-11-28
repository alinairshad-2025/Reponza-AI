import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { api } from "../api.js";
import { badgeFor } from "../confidence.js";
import Mascot from "./Mascot.jsx";
import Icon, { StopIcon } from "./Icons.jsx";
import { Marker } from "./Brand.jsx";

export const LANGUAGES = [["auto", "Auto"], ["English", "English"], ["Roman Urdu", "Roman Urdu"], ["Chinese", "中文"]];
const STARTERS = [
  ["compass", "What does this project do?"],
  ["code", "Where does the app start running?"],
  ["box", "Which libraries does it depend on?"],
  ["list", "How is the code organised?"],
];
const THINKING = ["Looking through the code…", "Checking which files matter…", "Lining up the references…"];
const base = (p) => p.split("/").pop();

// What is really sent to the server: the user's words plus, optionally, the open file and a language request.
export function buildQuestion(text, { path, lang } = {}) {
  let q = text.trim();
  if (path) q = `About ${path}: ${q}`;
  if (lang && lang !== "auto") q += `\n(Please answer in ${lang}.)`;
  return q;
}

// Turns `code` in an answer into <code> elements.
const inline = (text) => text.split("`").map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part));

function Thinking() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((n) => (n + 1) % THINKING.length), 2600);
    return () => clearInterval(t);
  }, []);
  return <p className="thinking" role="status"><span className="spinner" aria-hidden="true" />{THINKING[i]}</p>;
}

function Snippet({ path, start, end, tone, loadFile }) {
  const [state, setState] = useState({ status: "loading" });
  useEffect(() => {
    let alive = true;
    loadFile(path)
      .then((f) => alive && setState({ status: "ready", lines: f.content.split("\n") }))
      .catch((e) => alive && setState({ status: "error", message: e.message }));
    return () => { alive = false; };
  }, [path, loadFile]);
  if (state.status === "loading") return <p className="snippet-note"><span className="spinner" aria-hidden="true" />Fetching the lines…</p>;
  if (state.status === "error") return <p className="snippet-note">Couldn’t load the lines: {state.message}</p>;
  const last = Math.min(end, start + 15);
  const shown = state.lines.slice(start - 1, last);
  return (
    <pre className={`snippet snippet-${tone}`} aria-label={`Lines ${start} to ${end} of ${path}`}>
      {shown.map((line, i) => (
        <div key={i} className="snippet-line"><span className="ln">{start + i}</span><span>{line || " "}</span></div>
      ))}
      {last < end && <div className="snippet-more">… {end - last} more lines in the editor</div>}
    </pre>
  );
}

function RefChip({ source, tone, onOpenSource, loadFile }) {
  const [open, setOpen] = useState(false);
  const label = `${source.path}:${source.start_line}-${source.end_line}`;
  return (
    <div className={`ref tone-${tone}`}>
      <div className="ref-row">
        <button type="button" className="ref-open" title="Open in the editor"
                onClick={() => onOpenSource(source.path, { start: source.start_line, end: source.end_line, tone })}>
          <Icon name="file" size={13} />{label}
        </button>
        <button type="button" className="ref-toggle" aria-expanded={open} aria-label={`${open ? "Hide" : "Show"} the code of ${label}`} onClick={() => setOpen(!open)}>
          <Icon name="chevron" size={12} className={open ? "chev-open" : ""} />
        </button>
      </div>
      {open && <Snippet path={source.path} start={source.start_line} end={source.end_line} tone={tone} loadFile={loadFile} />}
    </div>
  );
}

function Statement({ statement, index, onOpenSource, loadFile }) {
  const badge = badgeFor(statement);
  return (
    <div className={`statement tone-${badge.tone}`} style={{ "--i": index }}>
      <span className="tone-label">{badge.label}</span>
      <p>{inline(statement.text)}</p>
      {statement.sources.length > 0 && (
        <div className="refs">
          {statement.sources.map((s) => (
            <RefChip key={`${s.path}:${s.start_line}-${s.end_line}`} source={s} tone={badge.tone} onOpenSource={onOpenSource} loadFile={loadFile} />
          ))}
        </div>
      )}
    </div>
  );
}

export function Turn({ who, mood, children }) {
  return (
    <div className={`turn turn-${who}`}>
      <div className={`avatar${who === "user" ? " avatar-you" : ""}`}>{who === "user" ? "You" : <Mascot head size={28} mood={mood} />}</div>
      <div className="turn-body">{children}</div>
    </div>
  );
}

export function Answer({ message, onOpenSource, loadFile }) {
  const [copied, setCopied] = useState(false);
  if (message.error) {
    return <Turn who="ai" mood="oops"><p className="banner banner-error" role="alert">{message.error}</p></Turn>;
  }
  if (message.stopped) {
    return <Turn who="ai" mood="idle"><p className="muted">Stopped. Ask again whenever you like.</p></Turn>;
  }
  const copy = async () => {
    const text = message.statements.map((s) => s.text).join("\n\n");
    try { await navigator.clipboard?.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* clipboard blocked */ }
  };
  return (
    <Turn who="ai" mood="idle">
      {message.statements.map((s, i) => <Statement key={i} index={i} statement={s} onOpenSource={onOpenSource} loadFile={loadFile} />)}
      <div className="answer-foot">
        <button type="button" className="text-btn" onClick={copy}><Icon name={copied ? "check" : "copy"} size={13} />{copied ? "Copied" : "Copy answer"}</button>
        {message.retrieved?.length > 0 && (
          <details className="looked-at">
            <summary>Code I looked at ({message.retrieved.length} {message.retrieved.length === 1 ? "section" : "sections"})</summary>
            <ul>
              {message.retrieved.map((r, i) => (
                <li key={i}>
                  <button type="button" className="link-btn" onClick={() => onOpenSource(r.path, null)}>{r.path}:{r.start_line}-{r.end_line}</button>
                  <span className="muted"> match {r.score.toFixed(2)}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </Turn>
  );
}

const ChatPanel = forwardRef(function ChatPanel({ projectId, projectName, ready, activePath, onOpenSource, loadFile }, ref) {
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [language, setLanguage] = useState("auto");
  const [useFile, setUseFile] = useState(true);
  const endRef = useRef(null);
  const areaRef = useRef(null);
  const abortRef = useRef(null);
  const counter = useRef(0);

  useEffect(() => { setUseFile(true); }, [activePath]);
  useEffect(() => {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    endRef.current?.scrollIntoView?.({ block: "end", behavior: reduce ? "auto" : "smooth" });
  }, [messages, busy]);
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 150)}px`;
  }, [draft]);

  const send = useCallback(async (text, opts = {}) => {
    const q = text.trim();
    if (!q || busy || !ready) return;
    const path = "path" in opts ? opts.path : (useFile ? activePath : null);
    const lang = "lang" in opts ? opts.lang : language;
    setMessages((m) => [...m, { id: ++counter.current, role: "user", text: q, path, lang }]);
    setDraft("");
    setBusy(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const result = await api.ask(projectId, buildQuestion(q, { path, lang }), ctrl.signal);
      if (ctrl.signal.aborted) return;
      setMessages((m) => [...m, { id: ++counter.current, role: "assistant", ...result }]);
    } catch (e) {
      if (e?.name === "AbortError" || ctrl.signal.aborted) return;
      setMessages((m) => [...m, { id: ++counter.current, role: "assistant", error: e.message }]);
    } finally {
      if (abortRef.current === ctrl) { abortRef.current = null; setBusy(false); }
    }
  }, [busy, ready, useFile, activePath, language, projectId]);

  const stop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
    setMessages((m) => [...m, { id: ++counter.current, role: "assistant", stopped: true }]);
  };

  useImperativeHandle(ref, () => ({ ask: (text, opts) => send(text, opts), focus: () => areaRef.current?.focus() }), [send]);

  const mood = busy ? "reading" : "idle";
  return (
    <section className="chat" aria-label="Ask about this project">
      <div className="chat-scroll">
        {messages.length === 0 && (
          <div className="chat-welcome">
            <Mascot size={118} mood={ready ? "happy" : "reading"} look />
            <h2>{ready ? <>Ask me about <Marker>this project</Marker></> : "Reading the code…"}</h2>
            <p className="muted">
              {ready
                ? <>I’ve read <strong>{projectName || "this project"}</strong>. Ask where something lives, how it works or what a file does, in English, Roman Urdu or Chinese.</>
                : "I’ll be ready as soon as I’ve finished indexing. You can browse the files in the meantime."}
            </p>
            <div className="starters">
              {STARTERS.map(([icon, text]) => (
                <button key={text} type="button" className="starter" disabled={!ready} onClick={() => send(text, { path: null })}>
                  <Icon name={icon} />{text}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m) => m.role === "user" ? (
          <Turn key={m.id} who="user">
            <p className="user-text">{m.text}</p>
            {(m.path || (m.lang && m.lang !== "auto")) && (
              <div className="turn-ctx">
                {m.path && <span className="ctx-note"><Icon name="file" size={12} />{base(m.path)}</span>}
                {m.lang && m.lang !== "auto" && <span className="ctx-note">{m.lang}</span>}
              </div>
            )}
          </Turn>
        ) : <Answer key={m.id} message={m} onOpenSource={onOpenSource} loadFile={loadFile} />)}
        {busy && <Turn who="ai" mood="reading"><Thinking /></Turn>}
        <div ref={endRef} />
      </div>

      <form className="composer" onSubmit={(e) => { e.preventDefault(); send(draft); }}>
        <Mascot head size={44} mood={mood} look className="peek" />
        <textarea ref={areaRef} rows={2} value={draft} disabled={!ready} maxLength={800} aria-label="Your question"
                  placeholder={ready ? "Ask a question about the code" : "Available when indexing finishes"}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(draft); } }} />
        <div className="composer-bar">
          <div className="composer-left">
            {activePath && useFile && (
              <span className="ctx-chip" title={activePath}>
                <Icon name="file" size={12} />{base(activePath)}
                <button type="button" aria-label="Don’t use this file as context" onClick={() => setUseFile(false)}><Icon name="x" size={11} /></button>
              </span>
            )}
            {activePath && !useFile && (
              <button type="button" className="ctx-add" onClick={() => setUseFile(true)}>+ {base(activePath)}</button>
            )}
            <label className="lang-pick">
              <span className="sr-only">Answer language</span>
              <select value={language} onChange={(e) => setLanguage(e.target.value)}>
                {LANGUAGES.map(([v, l]) => <option key={v} value={v}>{v === "auto" ? "Answer in: Auto" : l}</option>)}
              </select>
            </label>
          </div>
          {busy ? (
            <button type="button" className="send send-stop" aria-label="Stop" onClick={stop}><StopIcon /></button>
          ) : (
            <button type="submit" className="send" aria-label="Ask" disabled={!ready || !draft.trim()}><Icon name="send" size={15} /></button>
          )}
        </div>
      </form>
      <p className="composer-hint">Enter to send, Shift+Enter for a new line</p>
    </section>
  );
});

export default ChatPanel;
