import { render, screen, waitFor, cleanup, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi, beforeEach, afterEach, describe, it, expect } from "vitest";

// Monaco needs a browser + CDN: replace it with a stub that exposes the props we care about.
vi.mock("@monaco-editor/react", () => ({
  default: (p) => <pre data-testid="editor" data-path={p.path} data-lang={p.language}>{p.value}</pre>,
}));

import App from "../src/App.jsx";
import { badgeFor } from "../src/confidence.js";

const ID = "a".repeat(32);
const overview = {
  name: "shop", file_count: 3, total_lines: 20,
  languages: [{ language: "Python", files: 2, lines: 18 }, { language: "Markdown", files: 1, lines: 2 }],
  dependencies: { "requirements.txt": ["flask==3.0.0"] },
};
const tree = { name: "repo", path: "", type: "dir", children: [
  { name: "app", path: "app", type: "dir", children: [{ name: "books.py", path: "app/books.py", type: "file", size: 10, language: "Python" }] },
  { name: "README.md", path: "README.md", type: "file", size: 5, language: "Markdown" },
]};
const answer = {
  answer: "x", overall_confidence: "Low",
  statements: [
    { text: "Only librarians can add books via `add_book`.", confidence: "High", sources: [{ path: "app/books.py", start_line: 16, end_line: 18 }] },
    { text: "It probably uses sessions.", confidence: "Medium", sources: [{ path: "app/books.py", start_line: 1, end_line: 5 }] },
    { text: "There is no email feature in the code.", confidence: "Low", sources: [] },
  ],
  retrieved: [{ path: "app/books.py", start_line: 1, end_line: 40, score: 0.6377 }],
};

let calls;
function mockBackend({ states = [{ state: "ready", chunk_count: 3 }], overviewStatus = 200, askStatus = 200 } = {}) {
  calls = [];
  let statusIdx = 0;
  globalThis.fetch = vi.fn(async (url, opts = {}) => {
    const path = String(url).replace("http://localhost:8000", "");
    const method = opts.method || "GET";
    calls.push(`${method} ${path}`);
    const ok = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
    if (path.endsWith("/overview")) return overviewStatus === 200 ? ok(overview) : ok({ detail: "Project not found." }, overviewStatus);
    if (path.endsWith("/tree")) return ok(tree);
    if (path.endsWith("/index/status")) { const s = states[Math.min(statusIdx++, states.length - 1)]; return ok(s); }
    if (path.endsWith("/index") && method === "POST") return ok({ state: "indexing", done: 0, total: 3 }, 202);
    if (path.endsWith("/ask")) return askStatus === 200 ? ok(answer) : ok({ detail: "Gemini rate limit / free quota reached." }, askStatus);
    if (path.includes("/file?path=")) {
      const p = decodeURIComponent(path.split("path=")[1]);
      return ok({ path: p, language: "Python", size: 10, content: "def add_book():\n    pass\n" });
    }
    if (path === "/api/projects/github") return ok({ project_id: ID, status: "ready" }, 201);
    return ok({ detail: "nope" }, 404);
  });
}

beforeEach(() => { localStorage.clear(); window.HTMLElement.prototype.scrollIntoView = vi.fn(); });
afterEach(() => cleanup());

describe("confidence badge", () => {
  it("maps statements to badges", () => {
    expect(badgeFor({ confidence: "High", sources: [{}] })).toEqual({ tone: "high", label: "High confidence" });
    expect(badgeFor({ confidence: "Medium", sources: [{}] }).tone).toBe("medium");
    expect(badgeFor({ confidence: "Low", sources: [{}] }).tone).toBe("low");
    expect(badgeFor({ confidence: "Low", sources: [] })).toEqual({ tone: "none", label: "Not found in code" });
  });
});

describe("upload screen", () => {
  it("rejects a non-GitHub link without calling the backend", async () => {
    mockBackend();
    render(<App />);
    await userEvent.type(screen.getByLabelText("GitHub repository"), "https://example.com/x/y");
    await userEvent.click(screen.getByRole("button", { name: "Open repository" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("public GitHub link");
    expect(calls).toEqual([]);
  });

  it("opens a repository, remembers the project id and shows the workspace", async () => {
    mockBackend();
    render(<App />);
    await userEvent.type(screen.getByLabelText("GitHub repository"), "https://github.com/user/shop");
    await userEvent.click(screen.getByRole("button", { name: "Open repository" }));
    expect(await screen.findByText("Ready for questions")).toBeTruthy();
    expect(localStorage.getItem("reponza.project")).toBe(ID);
    expect(screen.getAllByText("shop").length).toBeGreaterThan(0);
  });

  it("shows backend-down errors in plain words", async () => {
    globalThis.fetch = vi.fn(async () => { throw new TypeError("fetch failed"); });
    render(<App />);
    await userEvent.type(screen.getByLabelText("GitHub repository"), "https://github.com/user/shop");
    await userEvent.click(screen.getByRole("button", { name: "Open repository" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Cannot reach the backend");
  });
});

describe("workspace", () => {
  it("restores the last project, asks a question and shows badges + sources", async () => {
    localStorage.setItem("reponza.project", ID);
    mockBackend();
    render(<App />);
    expect(await screen.findByText("Ready for questions")).toBeTruthy();
    expect(screen.getByText("flask==3.0.0")).toBeTruthy();           // overview deps

    await userEvent.type(screen.getByLabelText("Your question"), "Who can add books?");
    await userEvent.click(screen.getByRole("button", { name: "Ask" }));

    expect(await screen.findByText("High confidence")).toBeTruthy();
    expect(screen.getByText("Medium confidence")).toBeTruthy();
    expect(screen.getByText("Not found in code")).toBeTruthy();       // Low + no sources
    expect(screen.queryByText("Low confidence")).toBeNull();
    expect(screen.getByText("add_book").tagName).toBe("CODE");        // backticks rendered
    expect(calls.filter((c) => c.endsWith("/index"))).toEqual([]);    // already ready: no re-index
  });

  it("clicking a source opens the file on the Code tab with the highlight range", async () => {
    localStorage.setItem("reponza.project", ID);
    mockBackend();
    render(<App />);
    await screen.findByText("Ready for questions");
    await userEvent.click(screen.getByRole("button", { name: "What does this project do?" }));
    const chip = await screen.findByRole("button", { name: "app/books.py:16-18" });
    await userEvent.click(chip);
    const editor = await screen.findByTestId("editor");
    expect(editor.dataset.path).toBe("app/books.py");
    expect(editor.dataset.lang).toBe("python");
    expect(screen.getByText(/Lines 16-18/)).toBeTruthy();
    expect(screen.getByText(/High confidence/, { selector: ".viewer-head .badge" })).toBeTruthy();
  });

  it("clicking a file in the tree opens it without a highlight", async () => {
    localStorage.setItem("reponza.project", ID);
    mockBackend();
    render(<App />);
    await screen.findByText("Ready for questions");
    await userEvent.click(screen.getByRole("button", { name: "books.py" }));
    expect((await screen.findByTestId("editor")).dataset.path).toBe("app/books.py");
    expect(screen.queryByText(/Lines \d+-\d+/)).toBeNull();
  });

  it("starts indexing a new project and follows progress until ready", async () => {
    localStorage.setItem("reponza.project", ID);
    mockBackend({ states: [
      { state: "not_indexed" },
      { state: "indexing", done: 1, total: 3 },
      { state: "ready", chunk_count: 3, truncated: true },
    ]});
    render(<App />);
    expect(await screen.findByText(/Indexing 1 of 3/, {}, { timeout: 6000 })).toBeTruthy();
    expect(screen.getByLabelText("Your question")).toBeDisabled();
    expect(await screen.findByText("Ready for questions", {}, { timeout: 6000 })).toBeTruthy();
    expect(calls).toContain(`POST /api/projects/${ID}/index`);
    expect(screen.getByText(/Only the first 3 sections/)).toBeTruthy();   // truncated warning
  });

  it("shows indexing errors with a retry button", async () => {
    localStorage.setItem("reponza.project", ID);
    mockBackend({ states: [{ state: "error", error: "Gemini rate limit / free quota reached." }] });
    render(<App />);
    const alert = await screen.findByText(/Indexing stopped/);
    expect(alert).toHaveTextContent("rate limit");
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("shows an API error inside the chat instead of crashing", async () => {
    localStorage.setItem("reponza.project", ID);
    mockBackend({ askStatus: 429 });
    render(<App />);
    await screen.findByText("Ready for questions");
    await userEvent.type(screen.getByLabelText("Your question"), "hello?");
    await userEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(await screen.findByText(/free quota reached/)).toBeTruthy();
    expect(screen.getByLabelText("Your question")).not.toBeDisabled();
  });

  it("returns to the upload screen when the stored project no longer exists", async () => {
    localStorage.setItem("reponza.project", ID);
    mockBackend({ overviewStatus: 404 });
    render(<App />);
    expect(await screen.findByText(/no longer on the server/)).toBeTruthy();
    expect(localStorage.getItem("reponza.project")).toBeNull();
  });
});
