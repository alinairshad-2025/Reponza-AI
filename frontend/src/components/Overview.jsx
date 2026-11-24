import { useState } from "react";

function Dependencies({ path, items }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, 24);
  return (
    <div className="dep-group">
      <h3>{path}</h3>
      {items.length === 0 ? (
        <p className="muted">No packages listed.</p>
      ) : (
        <ul className="chips">
          {shown.map((d) => <li key={d}>{d}</li>)}
        </ul>
      )}
      {items.length > 24 && (
        <button type="button" className="link-btn" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${items.length}`}
        </button>
      )}
    </div>
  );
}

export default function Overview({ overview }) {
  const langs = overview.languages.slice(0, 8);
  const maxLines = Math.max(1, ...langs.map((l) => l.lines));
  const manifests = Object.entries(overview.dependencies);

  return (
    <div className="overview">
      <h2>{overview.name}</h2>
      <p className="muted">
        {overview.file_count.toLocaleString()} readable files and {overview.total_lines.toLocaleString()} lines of code.
        Build and library folders are skipped.
      </p>

      <section>
        <h3>Languages</h3>
        {langs.length === 0 ? (
          <p className="muted">No recognised languages found.</p>
        ) : (
          <ul className="lang-list">
            {langs.map((l) => (
              <li key={l.language}>
                <span className="lang-name">{l.language}</span>
                <span className="lang-bar" aria-hidden="true">
                  <span style={{ width: `${Math.max(3, (l.lines / maxLines) * 100)}%` }} />
                </span>
                <span className="lang-count">{l.lines.toLocaleString()} lines in {l.files} {l.files === 1 ? "file" : "files"}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h3>Libraries it depends on</h3>
        {manifests.length === 0 ? (
          <p className="muted">No requirements.txt or package.json found in this project.</p>
        ) : (
          manifests.map(([path, items]) => <Dependencies key={path} path={path} items={items} />)
        )}
      </section>
    </div>
  );
}
