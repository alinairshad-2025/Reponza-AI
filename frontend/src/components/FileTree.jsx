import { useEffect, useMemo, useState } from "react";
import Icon from "./Icons.jsx";
import { langColor } from "../lang.js";

export function flattenFiles(node, out = []) {
  if (node.type === "file") out.push(node);
  else node.children.forEach((c) => flattenFiles(c, out));
  return out;
}

const ancestors = (path) => {
  const parts = path.split("/").slice(0, -1);
  return parts.map((_, i) => parts.slice(0, i + 1).join("/"));
};

function Row({ node, depth, openDirs, toggle, selected, onSelect }) {
  const pad = { paddingLeft: 10 + depth * 14 };
  if (node.type === "dir") {
    const open = openDirs.has(node.path);
    return (
      <>
        <button type="button" className="tree-row tree-dir" style={pad} onClick={() => toggle(node.path)} aria-expanded={open}>
          <Icon name="chevron" size={12} className={`chev${open ? " chev-open" : ""}`} />
          <span>{node.name}</span>
        </button>
        {open && node.children.map((c) => (
          <Row key={c.path} node={c} depth={depth + 1} openDirs={openDirs} toggle={toggle} selected={selected} onSelect={onSelect} />
        ))}
      </>
    );
  }
  return (
    <button type="button" className={`tree-row tree-file${selected === node.path ? " tree-selected" : ""}`}
            style={{ paddingLeft: 10 + depth * 14 + 18 }} onClick={() => onSelect(node.path)}
            aria-current={selected === node.path ? "true" : undefined} title={node.path}>
      <span className="dot" style={{ background: langColor(node.language) }} aria-hidden="true" />
      <span className="tree-name">{node.name}</span>
    </button>
  );
}

export default function FileTree({ tree, selected, onSelect }) {
  const [query, setQuery] = useState("");
  const [openDirs, setOpenDirs] = useState(() => new Set(tree.children.filter((c) => c.type === "dir").map((c) => c.path)));

  // Keep the folders of the open file expanded (for example when it was opened from an answer).
  useEffect(() => {
    if (selected) setOpenDirs((prev) => new Set([...prev, ...ancestors(selected)]));
  }, [selected]);

  const toggle = (path) => setOpenDirs((prev) => {
    const next = new Set(prev);
    next.has(path) ? next.delete(path) : next.add(path);
    return next;
  });

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? flattenFiles(tree).filter((f) => f.path.toLowerCase().includes(q)).slice(0, 60) : null;
  }, [query, tree]);

  return (
    <nav className="tree" aria-label="Project files">
      <div className="tree-head">
        <span className="pane-title">Files</span>
      </div>
      <div className="tree-search">
        <Icon name="search" size={14} />
        <input type="search" placeholder="Find a file" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Find a file" />
      </div>
      <div className="tree-scroll">
        {matches ? (
          matches.length ? matches.map((f) => (
            <button key={f.path} type="button" className={`tree-row tree-file tree-flat${selected === f.path ? " tree-selected" : ""}`} onClick={() => onSelect(f.path)}>
              <span className="dot" style={{ background: langColor(f.language) }} aria-hidden="true" />
              <span className="tree-name">{f.path}</span>
            </button>
          )) : <p className="muted pad">Nothing called “{query}”.</p>
        ) : tree.children.length ? (
          tree.children.map((c) => <Row key={c.path} node={c} depth={0} openDirs={openDirs} toggle={toggle} selected={selected} onSelect={onSelect} />)
        ) : (
          <p className="muted pad">There are no readable source files in this project.</p>
        )}
      </div>
    </nav>
  );
}
