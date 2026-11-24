import { useEffect, useMemo, useState } from "react";

function collectFiles(node, out = []) {
  if (node.type === "file") out.push(node);
  else node.children.forEach((c) => collectFiles(c, out));
  return out;
}

function ancestors(path) {
  const parts = path.split("/").slice(0, -1);
  return parts.map((_, i) => parts.slice(0, i + 1).join("/"));
}

function Chevron({ open }) {
  return (
    <svg className={`chev${open ? " chev-open" : ""}`} width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M4 2.5 8 6 4 9.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Row({ node, depth, openDirs, toggle, selected, onSelect }) {
  const pad = { paddingLeft: 12 + depth * 14 };
  if (node.type === "dir") {
    const open = openDirs.has(node.path);
    return (
      <>
        <button type="button" className="tree-row tree-dir" style={pad} onClick={() => toggle(node.path)} aria-expanded={open}>
          <Chevron open={open} />
          <span>{node.name}</span>
        </button>
        {open &&
          node.children.map((c) => (
            <Row key={c.path} node={c} depth={depth + 1} openDirs={openDirs} toggle={toggle} selected={selected} onSelect={onSelect} />
          ))}
      </>
    );
  }
  return (
    <button
      type="button"
      className={`tree-row tree-file${selected === node.path ? " tree-selected" : ""}`}
      style={{ paddingLeft: 12 + depth * 14 + 18 }}
      onClick={() => onSelect(node.path)}
      aria-current={selected === node.path ? "true" : undefined}
    >
      <span>{node.name}</span>
    </button>
  );
}

export default function FileTree({ tree, selected, onSelect }) {
  const [query, setQuery] = useState("");
  const [openDirs, setOpenDirs] = useState(() => new Set(tree.children.filter((c) => c.type === "dir").map((c) => c.path)));

  // Keep the folders of the open file expanded (e.g. when a file is opened from an answer).
  useEffect(() => {
    if (!selected) return;
    setOpenDirs((prev) => new Set([...prev, ...ancestors(selected)]));
  }, [selected]);

  const toggle = (path) =>
    setOpenDirs((prev) => {
      const next = new Set(prev);
      next.has(path) ? next.delete(path) : next.add(path);
      return next;
    });

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    return collectFiles(tree).filter((f) => f.path.toLowerCase().includes(q)).slice(0, 60);
  }, [query, tree]);

  return (
    <nav className="tree" aria-label="Project files">
      <div className="tree-search">
        <input type="search" placeholder="Find a file" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Find a file" />
      </div>
      <div className="tree-scroll">
        {matches ? (
          matches.length ? (
            matches.map((f) => (
              <button
                key={f.path}
                type="button"
                className={`tree-row tree-file tree-flat${selected === f.path ? " tree-selected" : ""}`}
                onClick={() => onSelect(f.path)}
              >
                <span>{f.path}</span>
              </button>
            ))
          ) : (
            <p className="muted pad">No file matches "{query}".</p>
          )
        ) : tree.children.length ? (
          tree.children.map((c) => (
            <Row key={c.path} node={c} depth={0} openDirs={openDirs} toggle={toggle} selected={selected} onSelect={onSelect} />
          ))
        ) : (
          <p className="muted pad">This project has no readable source files.</p>
        )}
      </div>
    </nav>
  );
}
