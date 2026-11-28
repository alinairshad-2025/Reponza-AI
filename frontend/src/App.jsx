import { useState } from "react";
import UploadScreen from "./components/UploadScreen.jsx";
import Workspace from "./components/Workspace.jsx";
import { useTheme } from "./theme.js";
import { addRecent, getLastProject, removeRecent, setLastProject } from "./storage.js";

export default function App() {
  const [projectId, setProjectId] = useState(getLastProject);
  const [notice, setNotice] = useState("");
  const { theme, toggle } = useTheme();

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

  if (!projectId) return <UploadScreen onCreated={open} notice={notice} theme={theme} onToggleTheme={toggle} />;
  return (
    <Workspace
      key={projectId}
      projectId={projectId}
      theme={theme}
      onToggleTheme={toggle}
      onNewProject={() => close()}
      onLost={() => close("That project is no longer on the server, so I took it off your list. Open it again to continue.", projectId)}
    />
  );
}
