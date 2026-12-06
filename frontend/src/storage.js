// Small helpers around localStorage. Every call is guarded: storage can be blocked or full.
function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ }
}

const RECENT = "reponza.recent";
const LAYOUT = "reponza.layout";
export const LAST_PROJECT = "reponza.project";

export const getLastProject = () => { try { return localStorage.getItem(LAST_PROJECT); } catch { return null; } };
export const setLastProject = (id) => { try { id ? localStorage.setItem(LAST_PROJECT, id) : localStorage.removeItem(LAST_PROJECT); } catch { /* ignore */ } };

export function getRecent() {
  const list = read(RECENT, []);
  return Array.isArray(list) ? list.filter((r) => r && r.id && r.name) : [];
}
export function addRecent(id, name) {
  const rest = getRecent().filter((r) => r.id !== id);
  const next = [{ id, name, at: Date.now() }, ...rest].slice(0, 6);
  write(RECENT, next);
  return next;
}
export function removeRecent(id) {
  const next = getRecent().filter((r) => r.id !== id);
  write(RECENT, next);
  return next;
}

// Recent projects and the last open project are kept per browser. When a different person signs in on
// this browser, start their list empty instead of showing the previous person's projects.
const OWNER = "reponza.owner";
export function scopeToUser(userId) {
  try {
    if (localStorage.getItem(OWNER) !== userId) {
      localStorage.removeItem(RECENT);
      localStorage.removeItem(LAST_PROJECT);
      localStorage.setItem(OWNER, userId);
    }
  } catch { /* ignore */ }
}

// The signed-in person's name and email, kept so the app can open at once while the login is re-checked.
export const getCachedUser = () => read("reponza.user", null);
export const setCachedUser = (user) => { try { user ? localStorage.setItem("reponza.user", JSON.stringify(user)) : localStorage.removeItem("reponza.user"); } catch { /* ignore */ } };

export const getSidebarCollapsed = () => { try { return localStorage.getItem("reponza.sidebar") === "collapsed"; } catch { return false; } };
export const setSidebarCollapsed = (v) => { try { localStorage.setItem("reponza.sidebar", v ? "collapsed" : "open"); } catch { /* ignore */ } };

export const DEFAULT_LAYOUT = { left: 264, right: 430, showLeft: true, showRight: true };
export function getLayout() {
  const l = read(LAYOUT, {});
  return { ...DEFAULT_LAYOUT, ...(l && typeof l === "object" ? l : {}) };
}
export const saveLayout = (layout) => write(LAYOUT, layout);

export function timeAgo(ts, now = Date.now()) {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
}

// The reading spotlight (dim every line except the cited ones) is on unless the user turned it off.
export const getSpotlight = () => { try { return localStorage.getItem("reponza.spotlight") !== "false"; } catch { return true; } };
export const setSpotlight = (on) => { try { localStorage.setItem("reponza.spotlight", on ? "true" : "false"); } catch { /* ignore */ } };
