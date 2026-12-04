import { useState } from "react";
import UploadScreen from "./components/UploadScreen.jsx";
import Workspace from "./components/Workspace.jsx";
import Landing from "./components/Landing.jsx";
import PracticeScreen from "./components/PracticeScreen.jsx";
import { useTheme } from "./theme.js";
import Sidebar from "./components/Sidebar.jsx";
import { addRecent, getLastProject, getRecent, getSidebarCollapsed, removeRecent, setLastProject, setSidebarCollapsed } from "./storage.js";

const ENTERED_KEY = "reponza.entered";

// landing: show the marketing page first (main.jsx turns it on; tests render <App /> without it).
export default function App({ landing = false }) {
  const [entered, setEntered] = useState(() => !landing || sessionStorage.getItem(ENTERED_KEY) === "1");
  const [projectId, setProjectId] = useState(getLastProject);
  const [notice, setNotice] = useState("");
  const [view, setView] = useState("explain"); // "explain" (home / project) | "practice"
  const [recent, setRecent] = useState(getRecent);
  const [collapsed, setCollapsed] = useState(getSidebarCollapsed);
  const { theme, toggle } = useTheme();

  const enter = () => { // TODO: when the login / sign-up pages exist, route there first ("login" | "signup")
    sessionStorage.setItem(ENTERED_KEY, "1");
    setEntered(true);
  };

  const open = (id, name) => {
    if (name) setRecent(addRecent(id, name));
    setLastProject(id);
    setNotice("");
    setProjectId(id);
    setView("explain");
  };

  const close = (message = "", forget = null) => {
    if (forget) setRecent(removeRecent(forget));
    setLastProject(null);
    setNotice(message);
    setProjectId(null);
  };

  if (!entered) return <Landing onEnter={enter} theme={theme} onToggleTheme={toggle} />;

  const practice = view === "practice";
  const toggleSidebar = () => setCollapsed((c) => { setSidebarCollapsed(!c); return !c; });
  const forgetRecent = (id) => (id === projectId ? close("", id) : setRecent(removeRecent(id)));
  // The project screen stays mounted (just hidden) while Practice and Debug is open,
  // so open files and the chat are still there when the person comes back.
  return (
    <div className="shell">
      <Sidebar view={view} projectId={projectId} recent={recent} collapsed={collapsed} onToggle={toggleSidebar}
               onNew={() => { setView("explain"); close(); }} onExplain={() => setView("explain")} onPractice={() => setView("practice")}
               onOpen={(r) => open(r.id, r.name)} onForget={forgetRecent} theme={theme} onToggleTheme={toggle} />
      <div className="shell-main">
        {practice && <PracticeScreen theme={theme} />}
        <div style={{ display: practice ? "none" : "contents" }}>
          {!projectId ? (
            <UploadScreen onCreated={open} notice={notice} />
          ) : (
            <Workspace
              key={projectId}
              projectId={projectId}
              theme={theme}
              active={!practice}
              onToggleTheme={toggle}
              onPractice={() => setView("practice")}
              onNewProject={() => close()}
              onLost={() => close("That project is no longer on the server, so I took it off your list. Open it again to continue.", projectId)}
            />
          )}
        </div>
      </div>
    </div>
  );
}
