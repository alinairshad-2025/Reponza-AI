import { useState } from "react";
import UploadScreen from "./components/UploadScreen.jsx";
import Workspace from "./components/Workspace.jsx";

const KEY = "reponza.project";

function readStored() {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export default function App() {
  const [projectId, setProjectId] = useState(readStored);
  const [notice, setNotice] = useState("");

  const open = (id) => {
    try { localStorage.setItem(KEY, id); } catch { /* storage unavailable */ }
    setNotice("");
    setProjectId(id);
  };

  const close = (message = "") => {
    try { localStorage.removeItem(KEY); } catch { /* storage unavailable */ }
    setNotice(message);
    setProjectId(null);
  };

  if (!projectId) return <UploadScreen onCreated={open} notice={notice} />;
  return (
    <Workspace
      key={projectId}
      projectId={projectId}
      onNewProject={() => close()}
      onLost={() => close("That project is no longer on the server. Open it again to continue.")}
    />
  );
}
