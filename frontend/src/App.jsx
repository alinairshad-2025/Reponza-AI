import { useState } from "react";
import UploadScreen from "./components/UploadScreen.jsx";
import Workspace from "./components/Workspace.jsx";
import Landing from "./components/Landing.jsx";
import PracticeScreen from "./components/PracticeScreen.jsx";
import { useTheme } from "./theme.js";
import { addRecent, getLastProject, removeRecent, setLastProject } from "./storage.js";

const ENTERED_KEY = "reponza.entered";

// landing: show the marketing page first (main.jsx turns it on; tests render <App /> without it).
export default function App({ landing = false }) {
  const [entered, setEntered] = useState(() => !landing || sessionStorage.getItem(ENTERED_KEY) === "1");
  const [projectId, setProjectId] = useState(getLastProject);
  const [notice, setNotice] = useState("");
  const [view, setView] = useState("explain"); // "explain" (home / project) | "practice"
  const { theme, toggle } = useTheme();

  const enter = () => { // TODO: when the login / sign-up pages exist, route there first ("login" | "signup")
    sessionStorage.setItem(ENTERED_KEY, "1");
    setEntered(true);
  };

  const open = (id, name) => {
    if (name) addRecent(id, name);
    setLastProject(id);
    setNotice("");
    setProjectId(id);
  };

  const close = (message = "", forget = null) => {
    if (forget) removeRecent(forget);
    setLastProject(null);
    setNotice(message);
    setProjectId(null);
  };

  if (!entered) return <Landing onEnter={enter} theme={theme} onToggleTheme={toggle} />;

  const practice = view === "practice";
  // The project screen stays mounted (just hidden) while Practice and Debug is open,
  // so open files and the chat are still there when the person comes back.
  return (
    <>
      {practice && (
        <PracticeScreen theme={theme} onToggleTheme={toggle} hasProject={Boolean(projectId)} onBack={() => setView("explain")} />
      )}
      <div style={{ display: practice ? "none" : "contents" }}>
        {!projectId ? (
          <UploadScreen onCreated={open} notice={notice} theme={theme} onToggleTheme={toggle} onPractice={() => setView("practice")} />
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
    </>
  );
}
