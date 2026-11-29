import { useEffect, useMemo, useRef, useState } from "react";
import Icon from "./Icons.jsx";

// Ctrl/Cmd+K: jump to a file, run an action, or just type a question for Panda.
export default function CommandPalette({ open, onClose, files, actions, onOpenFile, onAsk, canAsk }) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const inputRef = useRef(null);

  useEffect(() => {
    if (open) { setQuery(""); setIndex(0); setTimeout(() => inputRef.current?.focus(), 0); }
  }, [open]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out = [];
    if (q && canAsk) out.push({ group: "Ask", label: `Ask Panda: “${query.trim()}”`, run: () => onAsk(query.trim()) });
    actions.filter((a) => !a.disabled && (!q || a.label.toLowerCase().includes(q))).forEach((a) => out.push({ group: "Actions", label: a.label, hint: a.hint, run: a.run }));
    const matched = q ? files.filter((p) => p.toLowerCase().includes(q)) : files.slice(0, 6);
    matched.slice(0, 8).forEach((p) => out.push({ group: "Files", label: p, file: true, run: () => onOpenFile(p) }));
    return out;
  }, [query, files, actions, canAsk, onAsk, onOpenFile]);

  useEffect(() => { setIndex(0); }, [query]);
  if (!open) return null;

  const run = (item) => { onClose(); item.run(); };
  const onKey = (e) => {
    if (e.key === "Escape") { e.preventDefault(); onClose(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setIndex((i) => Math.min(i + 1, items.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setIndex((i) => Math.max(i - 1, 0)); }
    else if (e.key === "Enter" && items[index]) { e.preventDefault(); run(items[index]); }
  };

  let lastGroup = "";
  return (
    <div className="palette-backdrop" onMouseDown={onClose}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Search files or ask Panda" onMouseDown={(e) => e.stopPropagation()}>
        <div className="palette-input">
          <Icon name="search" />
          <input ref={inputRef} value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={onKey}
                 placeholder="Search files, run an action, or type a question" role="combobox" aria-label="Search files, run an action, or ask a question" aria-expanded="true"
                 aria-controls="palette-list" aria-activedescendant={items[index] ? `palette-opt-${index}` : undefined} />
        </div>
        <ul id="palette-list" role="listbox" className="palette-list">
          {items.length === 0 && <li className="palette-empty">Nothing matches. Press Esc to close.</li>}
          {items.map((item, i) => {
            const header = item.group !== lastGroup ? <li key={`h-${item.group}`} role="presentation" className="palette-group">{item.group}</li> : null;
            lastGroup = item.group;
            return [
              header,
              <li key={`o-${i}`} id={`palette-opt-${i}`} role="option" aria-selected={i === index} className={`palette-item${i === index ? " on" : ""}`}
                  onMouseMove={() => setIndex(i)} onClick={() => run(item)}>
                {item.file && <Icon name="file" size={14} />}<span className="palette-label">{item.label}</span>{item.hint && <span className="muted">{item.hint}</span>}
              </li>,
            ];
          })}
        </ul>
        <p className="palette-foot"><kbd>↑</kbd> <kbd>↓</kbd> to move, <kbd>Enter</kbd> to choose, <kbd>Esc</kbd> to close</p>
      </div>
    </div>
  );
}
