import Mascot from "./Mascot.jsx";
import Icon, { IconButton } from "./Icons.jsx";

// The app's left sidebar (like Claude's): panda and collapse button, New project, the two screens,
// recent projects, and the theme switch. It stays put while the screen on its right changes.
export default function Sidebar({
  view, projectId, recent, collapsed, onToggle,
  onNew, onExplain, onPractice, onOpen, onForget, theme, onToggleTheme, user, onSignOut,
}) {
  const dark = theme === "dark";
  return (
    <aside className={`sidebar${collapsed ? " is-collapsed" : ""}`} aria-label="Sidebar">
      <div className="side-top">
        <span className="side-panda"><Mascot size={38} title="Reponza" /></span>
        <IconButton icon="panelLeft" label={collapsed ? "Expand the sidebar" : "Collapse the sidebar"} onClick={onToggle} />
      </div>

      <nav className="side-nav" aria-label="Navigation">
        <button type="button" className="side-item side-new" aria-label="New project" title="New project" onClick={onNew}>
          <Icon name="plus" /><span className="side-label">New project</span>
        </button>
        <button type="button" className="side-item" aria-label="Explain" title="Explain" aria-current={view === "explain" ? "page" : undefined} onClick={onExplain}>
          <Icon name="compass" /><span className="side-label">Explain</span>
        </button>
        <button type="button" className="side-item" aria-label="Practice and Debug" title="Practice and Debug" aria-current={view === "practice" ? "page" : undefined} onClick={onPractice}>
          <Icon name="code" /><span className="side-label">Practice and Debug</span>
        </button>
      </nav>

      <div className="side-recent-wrap">
        <h2 className="side-heading">Recent</h2>
        {recent.length === 0 ? (
          <p className="side-none">No projects yet</p>
        ) : (
          <ul className="side-list">
            {recent.map((r) => (
              <li key={r.id} className={`side-recent${view === "explain" && r.id === projectId ? " on" : ""}`}>
                <button type="button" className="side-recent-open" title={r.name} onClick={() => onOpen(r)}>
                  <Icon name="repo" /><span>{r.name}</span>
                </button>
                <button type="button" className="side-forget" aria-label={`Remove ${r.name} from the list`} onClick={() => onForget(r.id)}>
                  <Icon name="x" size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="side-foot">
        <button type="button" className="side-item" aria-label={dark ? "Switch to the light theme" : "Switch to the dark theme"}
                title={dark ? "Switch to the light theme" : "Switch to the dark theme"} onClick={onToggleTheme}>
          <Icon name={dark ? "sun" : "moon"} /><span className="side-label">{dark ? "Light mode" : "Dark mode"}</span>
        </button>
        {user && (
          <div className="side-user">
            <span className="side-avatar" aria-hidden="true">{(user.name || "?").trim().charAt(0).toUpperCase()}</span>
            <span className="side-user-text"><b>{user.name}</b><small>{user.email}</small></span>
            <IconButton icon="logout" label="Sign out" onClick={onSignOut} />
          </div>
        )}
      </div>
    </aside>
  );
}
