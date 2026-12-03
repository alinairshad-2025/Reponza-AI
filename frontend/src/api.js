const BASE = import.meta.env.VITE_API_URL || "http://localhost:8000";

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function request(path, options = {}) {
  let res;
  try {
    res = await fetch(`${BASE}${path}`, options);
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
