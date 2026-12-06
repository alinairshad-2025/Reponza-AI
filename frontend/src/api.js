const BASE = import.meta.env.VITE_API_URL || "http://localhost:8000";

// The login token lives in localStorage and is sent with every request.
const TOKEN_KEY = "reponza.token";
export const getToken = () => { try { return localStorage.getItem(TOKEN_KEY) || ""; } catch { return ""; } };
export const setToken = (t) => { try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ } };

// App.jsx registers what should happen when the server says "please sign in" (an expired or removed login).
let onUnauthorized = null;
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function request(path, { publicRoute = false, ...options } = {}) {
  const token = getToken();
  const headers = { ...(options.headers || {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  let res;
  try {
    res = await fetch(`${BASE}${path}`, { ...options, headers });
  } catch (e) {
    if (e?.name === "AbortError") throw e; // the user pressed Stop

    throw new ApiError(
      `Cannot reach the backend at ${BASE}. Start it with: uvicorn app.main:app --reload --port 8000`,
      0
    );
  }
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body.detail) detail = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
    } catch {
      /* keep default message */
    }
    if (res.status === 401 && !publicRoute && onUnauthorized) onUnauthorized();
    throw new ApiError(detail, res.status);
  }
  return res.status === 204 ? null : res.json();
}

const json = (method, body) => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const api = {
  // Accounts (publicRoute: a wrong password must show a message, not sign the person out)
  signup: (name, email, password) => request("/api/auth/signup", { ...json("POST", { name, email, password }), publicRoute: true }),
  login: (email, password) => request("/api/auth/login", { ...json("POST", { email, password }), publicRoute: true }),
  me: () => request("/api/auth/me", { publicRoute: true }),
  authConfig: () => request("/api/auth/config", { publicRoute: true }),
  google: (credential) => request("/api/auth/google", { ...json("POST", { credential }), publicRoute: true }),
  forgot: (email) => request("/api/auth/forgot", { ...json("POST", { email }), publicRoute: true }),
  reset: (token, password) => request("/api/auth/reset", { ...json("POST", { token, password }), publicRoute: true }),

  createFromGithub: (url) => request("/api/projects/github", json("POST", { url })),
  createFromZip: (file) => {
    const form = new FormData();
    form.append("file", file);
    return request("/api/projects/zip", { method: "POST", body: form });
  },
  tree: (id) => request(`/api/projects/${id}/tree`),
  overview: (id) => request(`/api/projects/${id}/overview`),
  file: (id, path) => request(`/api/projects/${id}/file?path=${encodeURIComponent(path)}`),
  startIndex: (id) => request(`/api/projects/${id}/index`, { method: "POST" }),
  indexStatus: (id) => request(`/api/projects/${id}/index/status`),
  ask: (id, question, signal) => request(`/api/projects/${id}/ask`, { ...json("POST", { question }), signal }),

  // Practice and Debug
  practiceStatus: () => request("/api/practice/status"),
  practiceRun: (body, signal) => request("/api/practice/run", { ...json("POST", body), signal }),
};
