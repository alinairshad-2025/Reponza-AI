import { useMemo, useState } from "react";
import Icon from "./Icons.jsx";
import { flattenFiles } from "./FileTree.jsx";
import { langColor } from "../lang.js";

// Files that are usually good places to start reading, picked by name (no AI involved).
const RULES = [
  [/^readme(\.[a-z]+)?$/i, "Start here: the project’s own description"],
  [/^(main|app|index|run|server|manage|cli)\.(py|js|jsx|ts|tsx|go|java|rs|rb|php)$/i, "Likely entry point"],
  [/^(package\.json|requirements\.txt|pyproject\.toml|pom\.xml|go\.mod|cargo\.toml)$/i, "Libraries and project setup"],
  [/^(dockerfile|docker-compose\.ya?ml|makefile)$/i, "How it is built and run"],
  [/^(conftest|test_.+|.+\.test\.[jt]sx?|.+_test\.(py|go))$/i, "Tests show how it is meant to be used"],
];
export function notableFiles(tree) {
  const files = flattenFiles(tree);
  const found = [];
  const seen = new Set();
  for (const [re, why] of RULES) {
    const pick = files.filter((f) => re.test(f.name) && !seen.has(f.path)).sort((a, b) => a.path.split("/").length - b.path.split("/").length)[0];
    if (pick) { seen.add(pick.path); found.push({ path: pick.path, why }); }
  }
  return found.slice(0, 6);
}

function Dependencies({ path, items }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, 24);
  return (
    <div className="dep-group">
      <h3>{path}</h3>
      {items.length === 0 ? <p className="muted">No packages listed.</p> : <ul className="chips">{shown.map((d) => <li key={d}>{d}</li>)}</ul>}
      {items.length > 24 && <button type="button" className="link-btn" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${items.length}`}</button>}
    </div>
  );
}

export default function Overview({ overview, tree, ready, onOpenFile, onAsk }) {
  const langs = overview.languages.slice(0, 8);
  const total = Math.max(1, langs.reduce((n, l) => n + l.lines, 0));
  const manifests = Object.entries(overview.dependencies);
  const start = useMemo(() => notableFiles(tree), [tree]);

  return (
    <div className="overview">
      <header className="ov-head">
        <h1>{overview.name}</h1>
        <p className="muted">
          {overview.file_count.toLocaleString()} readable files and {overview.total_lines.toLocaleString()} lines of code. Build and library folders are skipped.
        </p>
        <button type="button" className="btn btn-primary" disabled={!ready} onClick={onAsk}>
          {ready ? "Ask Panda what this project does" : "Panda is still reading the code…"}
        </button>
      </header>

      <section className="stats" aria-label="Project at a glance">
        <div className="stat"><b>{overview.file_count.toLocaleString()}</b><span>Files</span></div>
        <div className="stat"><b>{overview.total_lines.toLocaleString()}</b><span>Lines</span></div>
        <div className="stat"><b>{overview.languages.length}</b><span>Languages</span></div>
        <div className="stat"><b>{manifests.reduce((n, [, items]) => n + items.length, 0)}</b><span>Libraries</span></div>
      </section>

      <section aria-label="Languages">
        <h2>Languages</h2>
        {langs.length === 0 ? <p className="muted">No recognised languages found.</p> : (
          <>
            <div className="langbar" role="img" aria-label={`Languages by lines of code: ${langs.map((l) => `${l.language} ${Math.round((l.lines / total) * 100)}%`).join(", ")}`}>
              {langs.map((l) => <span key={l.language} style={{ width: `${(l.lines / total) * 100}%`, background: langColor(l.language) }} />)}
            </div>
            <ul className="langlist">
              {langs.map((l) => (
                <li key={l.language}>
                  <span className="dot" style={{ background: langColor(l.language) }} aria-hidden="true" />
                  <span className="lang-name">{l.language}</span>
                  <span className="muted">{Math.round((l.lines / total) * 100)}% · {l.lines.toLocaleString()} lines in {l.files} {l.files === 1 ? "file" : "files"}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {start.length > 0 && (
        <section aria-label="Good places to start">
          <h2>Good places to start</h2>
          <ul className="starts">
            {start.map((s) => (
              <li key={s.path}>
                <button type="button" onClick={() => onOpenFile(s.path)}>
                  <Icon name="file" /><span className="start-path">{s.path}</span><span className="muted">{s.why}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-label="Libraries">
        <h2>Libraries it depends on</h2>
        {manifests.length === 0 ? <p className="muted">No requirements.txt or package.json found in this project.</p>
          : manifests.map(([path, items]) => <Dependencies key={path} path={path} items={items} />)}
      </section>
    </div>
  );
}
