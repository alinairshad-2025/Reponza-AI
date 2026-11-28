import Icon from "./Icons.jsx";
import { langColor } from "../lang.js";

const base = (path) => path.split("/").pop();

export default function EditorTabs({ tabs, active, languages, onSelect, onClose }) {
  return (
    <div className="tabs" role="tablist" aria-label="Open files">
      <div role="presentation" className={`tab${active === "overview" ? " tab-on" : ""}`}>
        <button type="button" role="tab" aria-selected={active === "overview"} className="tab-main" onClick={() => onSelect("overview")}>
          <Icon name="compass" size={14} />Overview
        </button>
      </div>
      {tabs.map((path) => (
        <div key={path} role="presentation" className={`tab${active === path ? " tab-on" : ""}`}>
          <button type="button" role="tab" aria-selected={active === path} className="tab-main" title={path} onClick={() => onSelect(path)}>
            <span className="dot" style={{ background: langColor(languages[path]) }} aria-hidden="true" />{base(path)}
          </button>
          <button type="button" className="tab-close" aria-label={`Close ${base(path)}`} onClick={() => onClose(path)}><Icon name="x" size={12} /></button>
        </div>
      ))}
    </div>
  );
}
