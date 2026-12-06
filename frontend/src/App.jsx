import { useEffect, useState } from "react";
import UploadScreen from "./components/UploadScreen.jsx";
import Workspace from "./components/Workspace.jsx";
import Landing from "./components/Landing.jsx";
import PracticeScreen from "./components/PracticeScreen.jsx";
import { useTheme } from "./theme.js";
import Sidebar from "./components/Sidebar.jsx";
import AuthScreen from "./components/AuthScreen.jsx";
import { api, getToken, setToken, setUnauthorizedHandler } from "./api.js";
import { addRecent, getCachedUser, getLastProject, getRecent, getSidebarCollapsed, removeRecent, scopeToUser, setCachedUser, setLastProject, setSidebarCollapsed } from "./storage.js";

const ENTERED_KEY = "reponza.entered";

// landing: show the marketing page first (main.jsx turns it on; tests render <App /> without it).
export default function App({ landing = false }) {
  // Somebody who is already signed in on this browser goes straight in; everybody else starts at the landing page.
  const [entered, setEntered] = useState(() => !landing || sessionStorage.getItem(ENTERED_KEY) === "1" || !!getToken());
  // auth: "loading" (checking the saved login) | "out" | "in" | "error" (server not reachable)
  // With a saved login the app opens at once and the login is re-checked in the background.
  const [auth, setAuth] = useState(() => {
    if (!getToken()) return { status: "out" };
    const user = getCachedUser();
    return user ? { status: "in", user } : { status: "loading" };
  });
  const [authMode, setAuthMode] = useState("login");
  const [authNotice, setAuthNotice] = useState("");
  // The link in the "forgot password" email opens the app as /?reset=<token>.
  const [resetToken, setResetToken] = useState(() => new URLSearchParams(window.location.search).get("reset") || "");
  const [projectId, setProjectId] = useState(getLastProject);
  const [notice, setNotice] = useState("");
  const [view, setView] = useState("explain"); // "explain" (home / project) | "practice"
  const [recent, setRecent] = useState(getRecent);
  const [collapsed, setCollapsed] = useState(getSidebarCollapsed);
  const { theme, toggle } = useTheme();

  const enter = (mode) => {
    if (mode === "login" || mode === "signup") setAuthMode(mode);
    sessionStorage.setItem(ENTERED_KEY, "1");
    setEntered(true);
  };

  // Leaving the "choose a new password" page: `changed` is true once the password was saved.
  const finishReset = (changed, nextMode = "login") => {
    window.history.replaceState({}, "", window.location.pathname);
    setResetToken("");
    setAuthMode(nextMode);
    setAuthNotice(changed ? "Your password was changed. Sign in with the new one." : "");
    if (changed) { setToken(""); setCachedUser(null); setAuth({ status: "out" }); }
    setEntered(true);
  };

  // A person has signed in (or up): remember the login and load their own list of projects.
  const startSession = ({ token, user }) => {
    setToken(token);
    setCachedUser(user);
    scopeToUser(user.id);
    setRecent(getRecent());
    setProjectId(getLastProject());
    setNotice("");
    setAuthNotice("");
    setView("explain");
    setAuth({ status: "in", user });
  };

  const signOut = () => {
    setToken("");
    setCachedUser(null);
    sessionStorage.removeItem(ENTERED_KEY);
    setAuthMode("login");
    setProjectId(null);
    setNotice("");
    setView("explain");
    setAuth({ status: "out" });
    if (landing) setEntered(false);
  };

  // On load: is the saved login still good?
  const checkLogin = () => {
    if (!getToken()) return;
    const background = auth.status === "in"; // the app is already open: only react if the login is really gone
    if (!background) setAuth({ status: "loading" });
    api.me()
      .then(({ user }) => {
        if (!background) return startSession({ token: getToken(), user });
        setCachedUser(user);
        setAuth({ status: "in", user });
      })
      .catch((e) => {
        if (e.status === 401) signOut();
        else if (!background) setAuth({ status: "error", message: e.message });
      });
  };
  useEffect(() => {
    setUnauthorizedHandler(signOut);   // the server later says "please sign in" (expired login)
    checkLogin();
    return () => setUnauthorizedHandler(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  if (resetToken) {
    return <AuthScreen mode="reset" resetToken={resetToken} onModeChange={setAuthMode} onResetDone={finishReset} onDone={startSession} theme={theme} onToggleTheme={toggle} />;
  }

  if (!entered) return <Landing onEnter={enter} theme={theme} onToggleTheme={toggle} />;

  if (auth.status === "loading") return <div className="boot" role="status">Checking your login…</div>;
  if (auth.status === "error") {
    return (
      <div className="boot" role="alert">
        <p>{auth.message}</p>
        <button type="button" className="btn btn-primary" onClick={checkLogin}>Try again</button>
        <button type="button" className="btn" onClick={signOut}>Sign out</button>
      </div>
    );
  }
  if (auth.status === "out") {
    return (
      <AuthScreen mode={authMode} onModeChange={setAuthMode} onDone={startSession} theme={theme} onToggleTheme={toggle} notice={authNotice}
                  onBack={landing ? () => { sessionStorage.removeItem(ENTERED_KEY); setEntered(false); } : undefined} />
    );
  }

  const practice = view === "practice";
  const toggleSidebar = () => setCollapsed((c) => { setSidebarCollapsed(!c); return !c; });
  const forgetRecent = (id) => (id === projectId ? close("", id) : setRecent(removeRecent(id)));
  // The project screen stays mounted (just hidden) while Practice and Debug is open,
  // so open files and the chat are still there when the person comes back.
  return (
    <div className="shell">
      <Sidebar view={view} projectId={projectId} recent={recent} collapsed={collapsed} onToggle={toggleSidebar}
               onNew={() => { setView("explain"); close(); }} onExplain={() => setView("explain")} onPractice={() => setView("practice")}
               onOpen={(r) => open(r.id, r.name)} onForget={forgetRecent} theme={theme} onToggleTheme={toggle}
               user={auth.user} onSignOut={signOut} />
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
