import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { badgeFor } from "../confidence.js";

const STARTERS = [
  "What does this project do?",
  "Where does the app start running?",
  "Which libraries does it depend on?",
  "How is the code organised?",
];

// Turns `code` in an answer into <code> elements.
function inline(text) {
  return text.split("`").map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part));
}

function Statement({ statement, onOpenSource }) {
  const badge = badgeFor(statement);
  return (
    <div className={`statement tone-${badge.tone}`}>
      <span className={`badge badge-${badge.tone}`}>{badge.label}</span>
      <p>{inline(statement.text)}</p>
      {statement.sources.length > 0 && (
        <div className="sources">
          {statement.sources.map((s) => (
            <button
              key={`${s.path}:${s.start_line}-${s.end_line}`}
              type="button"
              className={`source-chip tone-${badge.tone}`}
              onClick={() => onOpenSource(s.path, { start: s.start_line, end: s.end_line, tone: badge.tone })}
              title="Open this file at the referenced lines"
            >
              {s.path}:{s.start_line}-{s.end_line}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Answer({ message, onOpenSource }) {
  if (message.error) {
    return <div className="bubble bubble-ai"><p className="banner banner-error" role="alert">{message.error}</p></div>;
  }
  return (
    <div className="bubble bubble-ai">
      {message.statements.map((s, i) => <Statement key={i} statement={s} onOpenSource={onOpenSource} />)}
      {message.retrieved?.length > 0 && (
        <details className="looked-at">
          <summary>Code the AI looked at ({message.retrieved.length} sections)</summary>
          <ul>
            {message.retrieved.map((r, i) => (
              <li key={i}>
                <button type="button" className="link-btn" onClick={() => onOpenSource(r.path, null)}>
                  {r.path}:{r.start_line}-{r.end_line}
                </button>
                <span className="muted"> match {r.score.toFixed(2)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export default function ChatPanel({ projectId, ready, onOpenSource }) {
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef(null);

  useEffect(() => {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    endRef.current?.scrollIntoView({ block: "end", behavior: reduce ? "auto" : "smooth" });
  }, [messages, busy]);

  async function send(text) {
    const question = text.trim();
    if (!question || busy || !ready) return;
    setMessages((m) => [...m, { role: "user", text: question }]);
    setDraft("");
    setBusy(true);
    try {
      const result = await api.ask(projectId, question);
      setMessages((m) => [...m, { role: "assistant", ...result }]);
    } catch (e) {
      setMessages((m) => [...m, { role: "assistant", error: e.message }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="chat" aria-label="Ask about this project">
      <div className="chat-scroll">
        {messages.length === 0 && (
          <div className="chat-empty">
            <h2>Ask about this project</h2>
            <p className="muted">
              Write in English, Roman Urdu or Chinese. Answers show which files they came from.
            </p>
            <div className="starters">
              {STARTERS.map((s) => (
                <button key={s} type="button" className="btn btn-quiet" disabled={!ready} onClick={() => send(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m, i) =>
          m.role === "user" ? (
            <div key={i} className="bubble bubble-user">{m.text}</div>
          ) : (
            <Answer key={i} message={m} onOpenSource={onOpenSource} />
          )
        )}
        {busy && (
          <div className="bubble bubble-ai" role="status">
            <span className="spinner" aria-hidden="true" />Reading the code. This can take up to a minute.
          </div>
        )}
        <div ref={endRef} />
      </div>

      <form
        className="chat-form"
        onSubmit={(e) => { e.preventDefault(); send(draft); }}
      >
        <textarea
          rows={2}
          value={draft}
          placeholder={ready ? "Ask a question about the code" : "Available when indexing finishes"}
          disabled={!ready}
          maxLength={1000}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(draft); }
          }}
          aria-label="Your question"
        />
        <button className="btn btn-primary" type="submit" disabled={!ready || busy || !draft.trim()}>
          Ask
        </button>
      </form>
    </section>
  );
}
