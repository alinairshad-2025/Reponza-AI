import { render, screen, waitFor, cleanup, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi, beforeEach, afterEach, describe, it, expect } from "vitest";

// Monaco needs a browser + CDN: replace it with a stub that exposes the props we care about.
vi.mock("@monaco-editor/react", () => ({
  default: (p) => <pre data-testid="editor" data-path={p.path} data-lang={p.language} data-theme={p.theme}>{p.value}</pre>,
}));

import App from "../src/App.jsx";
import { badgeFor } from "../src/confidence.js";
import { buildQuestion } from "../src/components/ChatPanel.jsx";
import { notableFiles } from "../src/components/Overview.jsx";
import { getRecent, addRecent, removeRecent, timeAgo } from "../src/storage.js";

const ID = "a".repeat(32);
const overview = {
  name: "shop", file_count: 4, total_lines: 60,
  languages: [{ language: "Python", files: 3, lines: 50 }, { language: "Markdown", files: 1, lines: 10 }],
  dependencies: { "requirements.txt": ["flask==3.0.0"] },
};
const tree = { name: "repo", path: "", type: "dir", children: [
  { name: "app", path: "app", type: "dir", children: [
    { name: "auth.py", path: "app/auth.py", type: "file", size: 10, language: "Python" },
    { name: "books.py", path: "app/books.py", type: "file", size: 10, language: "Python" },
  ] },
  { name: "README.md", path: "README.md", type: "file", size: 5, language: "Markdown" },
  { name: "run.py", path: "run.py", type: "file", size: 5, language: "Python" },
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
const fileText = Array.from({ length: 40 }, (_, i) => `line ${i + 1}`).join("\n");

let calls, asked;
function mockBackend({ states = [{ state: "ready", chunk_count: 3 }], overviewStatus = 200, askStatus = 200, hang = false } = {}) {
  calls = []; asked = [];
  let idx = 0;
  globalThis.fetch = vi.fn(async (url, opts = {}) => {
    const path = String(url).replace("http://localhost:8000", "");
    const method = opts.method || "GET";
    calls.push(`${method} ${path}`);
    const ok = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
    if (path === "/api/auth/me") return ok({ user: { id: "u1", name: "Alina Irshad", email: "alina@example.com" } });
    if (path.endsWith("/overview")) return overviewStatus === 200 ? ok(overview) : ok({ detail: "Project not found." }, overviewStatus);
    if (path.endsWith("/tree")) return ok(tree);
    if (path.endsWith("/index/status")) { const s = states[Math.min(idx++, states.length - 1)]; return ok(s); }
    if (path.endsWith("/index") && method === "POST") return ok({ state: "indexing", done: 0, total: 3 }, 202);
    if (path.endsWith("/ask")) {
      asked.push(JSON.parse(opts.body).question);
      if (hang) return new Promise((_, reject) => opts.signal?.addEventListener("abort", () => reject(Object.assign(new Error("Aborted"), { name: "AbortError" }))));
      return askStatus === 200 ? ok(answer) : ok({ detail: "Gemini rate limit / free quota reached." }, askStatus);
    }
    if (path.includes("/file?path=")) {
      const p = decodeURIComponent(path.split("path=")[1]);
      return ok({ path: p, language: "Python", size: 10, content: fileText });
    }
    if (path === "/api/projects/github") return ok({ project_id: ID, status: "ready" }, 201);
    return ok({ detail: "nope" }, 404);
  });
}

const openProject = () => localStorage.setItem("reponza.project", ID);
const ready = () => screen.findByText("Ready", { selector: ".chip" });
beforeEach(() => {
  localStorage.clear(); delete document.documentElement.dataset.theme;
  localStorage.setItem("reponza.token", "test-token"); localStorage.setItem("reponza.owner", "u1"); // a person is signed in
  localStorage.setItem("reponza.user", JSON.stringify({ id: "u1", name: "Alina Irshad", email: "alina@example.com" }));
});
afterEach(() => cleanup());

describe("pure helpers", () => {
  it("maps statements to confidence badges", () => {
    expect(badgeFor({ confidence: "High", sources: [{}] })).toEqual({ tone: "high", label: "High confidence" });
    expect(badgeFor({ confidence: "Low", sources: [{}] }).tone).toBe("low");
    expect(badgeFor({ confidence: "Low", sources: [] })).toEqual({ tone: "none", label: "Not found in code" });
  });
  it("builds the question that is sent to the server", () => {
    expect(buildQuestion("Who adds books?")).toBe("Who adds books?");
    expect(buildQuestion("Who adds books?", { path: "app/books.py" })).toBe("About app/books.py: Who adds books?");
    expect(buildQuestion("Hi", { lang: "Roman Urdu" })).toBe("Hi\n(Please answer in Roman Urdu.)");
    expect(buildQuestion("Hi", { lang: "auto" })).toBe("Hi");
  });
  it("keeps a short list of recent projects, newest first", () => {
    addRecent("1", "one"); addRecent("2", "two"); addRecent("1", "one again");
    expect(getRecent().map((r) => r.name)).toEqual(["one again", "two"]);
    removeRecent("2");
    expect(getRecent()).toHaveLength(1);
    for (let i = 0; i < 9; i++) addRecent(`x${i}`, `p${i}`);
    expect(getRecent()).toHaveLength(6);
  });
  it("describes time in plain words", () => {
    const now = 1_000_000_000;
    expect(timeAgo(now - 5_000, now)).toBe("just now");
    expect(timeAgo(now - 5 * 60_000, now)).toBe("5 min ago");
    expect(timeAgo(now - 3 * 3_600_000, now)).toBe("3 h ago");
    expect(timeAgo(now - 30 * 3_600_000, now)).toBe("yesterday");
  });
  it("picks good places to start from file names", () => {
    const picks = notableFiles(tree).map((p) => p.path);
    expect(picks).toContain("README.md");
    expect(picks).toContain("run.py");
  });
});

describe("welcome screen", () => {
  it("rejects a non-GitHub link without calling the backend", async () => {
    mockBackend();
    render(<App />);
    await userEvent.type(screen.getByLabelText("GitHub repository"), "https://example.com/x/y");
    await userEvent.click(screen.getByRole("button", { name: "Open repository" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("public GitHub link");
    expect(calls.filter((c) => !c.includes("/api/auth/"))).toEqual([]);
  });

  it("opens a repository, remembers it and shows the workspace", async () => {
    mockBackend();
    render(<App />);
    await userEvent.type(screen.getByLabelText("GitHub repository"), "https://github.com/user/shop");
    await userEvent.click(screen.getByRole("button", { name: "Open repository" }));
    await ready();
    expect(localStorage.getItem("reponza.project")).toBe(ID);
    expect(getRecent()[0]).toMatchObject({ id: ID, name: "shop" });
  });

  it("explains a backend that is not running", async () => {
    globalThis.fetch = vi.fn(async () => { throw new TypeError("fetch failed"); });
    render(<App />);
    await userEvent.type(screen.getByLabelText("GitHub repository"), "https://github.com/user/shop");
    await userEvent.click(screen.getByRole("button", { name: "Open repository" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Cannot reach the backend");
  });

  it("offers recent projects, opens one and can forget one", async () => {
    mockBackend();
    addRecent(ID, "shop"); addRecent("b".repeat(32), "blog");
    render(<App />);
    await userEvent.click(screen.getByRole("button", { name: "Remove blog from the list" }));
    expect(screen.queryByText("blog")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "shop" }));
    await ready();
  });

  it("warns that questions and code go to an external model", () => {
    mockBackend();
    render(<App />);
    expect(screen.getByText(/don’t upload private or confidential code/)).toBeInTheDocument();
  });
});

describe("workspace", () => {
  it("restores the last project and shows its overview", async () => {
    openProject(); mockBackend();
    render(<App />);
    await ready();
    expect(screen.getByText("flask==3.0.0")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "shop" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Ask Panda what this project does/ })).toBeEnabled();
    expect(screen.getByText("Good places to start")).toBeInTheDocument();
  });

  it("asks a question and shows confidence labels, references and rendered code", async () => {
    openProject(); mockBackend();
    render(<App />);
    await ready();
    await userEvent.type(screen.getByLabelText("Your question"), "Who can add books?");
    await userEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(await screen.findByText("High confidence")).toBeInTheDocument();
    expect(screen.getByText("Medium confidence")).toBeInTheDocument();
    expect(screen.getByText("Not found in code")).toBeInTheDocument();
    expect(screen.queryByText("Low confidence")).toBeNull();
    expect(screen.getByText("add_book").tagName).toBe("CODE");
    expect(asked).toEqual(["Who can add books?"]);
    expect(calls.filter((c) => c.endsWith("/index"))).toEqual([]);
  });

  it("starter questions work", async () => {
    openProject(); mockBackend();
    render(<App />);
    await ready();
    await userEvent.click(screen.getByRole("button", { name: "Where does the app start running?" }));
    await screen.findByText("High confidence");
    expect(asked).toEqual(["Where does the app start running?"]);
  });

  it("opens a reference in a tab with the highlighted lines", async () => {
    openProject(); mockBackend();
    render(<App />);
    await ready();
    await userEvent.click(screen.getByRole("button", { name: "What does this project do?" }));
    await userEvent.click(await screen.findByRole("button", { name: "app/books.py:16-18" }));
    const editor = await screen.findByTestId("editor");
    expect(editor.dataset.path).toBe("app/books.py");
    expect(editor.dataset.lang).toBe("python");
    expect(screen.getByText(/Lines 16-18 ·/)).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "books.py" })).toHaveAttribute("aria-selected", "true");
  });

  it("previews the cited lines inside the answer", async () => {
    openProject(); mockBackend();
    render(<App />);
    await ready();
    await userEvent.click(screen.getByRole("button", { name: "What does this project do?" }));
    await userEvent.click(await screen.findByRole("button", { name: "Show the code of app/books.py:16-18" }));
    const snippet = await screen.findByLabelText("Lines 16 to 18 of app/books.py");
    expect(within(snippet).getByText("line 16")).toBeInTheDocument();
    expect(within(snippet).getByText("line 18")).toBeInTheDocument();
    expect(within(snippet).queryByText("line 19")).toBeNull();
    expect(screen.queryByTestId("editor")).toBeNull(); // previewing does not open a tab
  });

  it("keeps several files open in tabs and closes them", async () => {
    openProject(); mockBackend();
    render(<App />);
    await ready();
    await userEvent.click(screen.getByRole("button", { name: "books.py" }));
    await userEvent.click(screen.getByRole("button", { name: "auth.py" }));
    expect(screen.getAllByRole("tab")).toHaveLength(3);
    expect((await screen.findByTestId("editor")).dataset.path).toBe("app/auth.py");
    await userEvent.click(screen.getByRole("button", { name: "Close auth.py" }));
    await waitFor(() => expect(screen.getByTestId("editor").dataset.path).toBe("app/books.py"));
    await userEvent.click(screen.getByRole("button", { name: "Close books.py" }));
    expect(screen.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
  });

  it("can use the open file as context and lets you switch that off", async () => {
    openProject(); mockBackend();
    render(<App />);
    await ready();
    await userEvent.click(screen.getByRole("button", { name: "books.py" }));
    await userEvent.type(screen.getByLabelText("Your question"), "What does it do?");
    await userEvent.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText("High confidence");
    expect(asked[0]).toBe("About app/books.py: What does it do?");
    await userEvent.click(screen.getByRole("button", { name: /use this file as context/ }));
    await userEvent.type(screen.getByLabelText("Your question"), "And in general?");
    await userEvent.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(asked).toHaveLength(2));
    expect(asked[1]).toBe("And in general?");
  });

  it("asks for an answer in the chosen language", async () => {
    openProject(); mockBackend();
    render(<App />);
    await ready();
    await userEvent.selectOptions(screen.getByLabelText("Answer language"), "Roman Urdu");
    await userEvent.type(screen.getByLabelText("Your question"), "Kya karta hai?");
    await userEvent.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText("High confidence");
    expect(asked[0]).toBe("Kya karta hai?\n(Please answer in Roman Urdu.)");
  });

  it("explains the open file with one click", async () => {
    openProject(); mockBackend();
    render(<App />);
    await ready();
    await userEvent.click(screen.getByRole("button", { name: "books.py" }));
    await userEvent.click(await screen.findByRole("button", { name: "Explain this file" }));
    await screen.findByText("High confidence");
    expect(asked[0]).toMatch(/^Explain what app\/books\.py does/);
  });

  it("stops a question that takes too long", async () => {
    openProject(); mockBackend({ hang: true });
    render(<App />);
    await ready();
    await userEvent.type(screen.getByLabelText("Your question"), "slow one");
    await userEvent.click(screen.getByRole("button", { name: "Ask" }));
    await userEvent.click(await screen.findByRole("button", { name: "Stop" }));
    expect(await screen.findByText(/Stopped\. Ask again/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ask" })).toBeInTheDocument();
  });

  it("shows an API error inside the chat", async () => {
    openProject(); mockBackend({ askStatus: 429 });
    render(<App />);
    await ready();
    await userEvent.type(screen.getByLabelText("Your question"), "hello?");
    await userEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(await screen.findByText(/free quota reached/)).toBeInTheDocument();
    expect(screen.getByLabelText("Your question")).not.toBeDisabled();
  });

  it("follows indexing until the project is ready and warns about truncation", async () => {
    openProject();
    mockBackend({ states: [{ state: "not_indexed" }, { state: "indexing", done: 1, total: 3 }, { state: "ready", chunk_count: 3, truncated: true }] });
    render(<App />);
    expect(await screen.findByText(/Indexing 33%/, {}, { timeout: 6000 })).toBeInTheDocument();
    expect(screen.getByLabelText("Your question")).toBeDisabled();
    await screen.findByText("Ready", { selector: ".chip" }, { timeout: 6000 });
    expect(calls).toContain(`POST /api/projects/${ID}/index`);
    expect(screen.getByText(/Only the first 3 sections/)).toBeInTheDocument();
  });

  it("lets you ask questions on a partly indexed project and offers to index the rest", async () => {
    openProject();
    mockBackend({ states: [{ state: "ready", partial: true, chunk_count: 96, total: 300, partial_reason: "Gemini's daily free limit is used up." }] });
    render(<App />);
    expect(await screen.findByText("Partly ready", { selector: ".chip" })).toBeInTheDocument();
    expect(screen.getByText(/Partly indexed: 96 of 300 sections/)).toHaveTextContent("daily free limit");
    expect(screen.getByLabelText("Your question")).toBeEnabled();                 // the chat works on what is indexed
    await userEvent.click(screen.getByRole("button", { name: "Index the rest" }));
    expect(calls).toContain(`POST /api/projects/${ID}/index`);
  });

  it("shows indexing errors with a retry button", async () => {
    openProject(); mockBackend({ states: [{ state: "error", error: "Gemini rate limit / free quota reached." }] });
    render(<App />);
    expect(await screen.findByText(/Indexing stopped/)).toHaveTextContent("rate limit");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("goes back to the welcome screen when the stored project no longer exists", async () => {
    openProject(); addRecent(ID, "shop"); mockBackend({ overviewStatus: 404 });
    render(<App />);
    expect(await screen.findByText(/no longer on the server/)).toBeInTheDocument();
    expect(localStorage.getItem("reponza.project")).toBeNull();
    expect(getRecent()).toEqual([]);
  });
});

describe("command palette and theme", () => {
  it("opens with Ctrl+K, filters files and opens one with Enter", async () => {
    openProject(); mockBackend();
    render(<App />);
    await ready();
    await userEvent.keyboard("{Control>}k{/Control}");
    const input = await screen.findByRole("combobox", { name: /Search files/ });
    await userEvent.type(input, "auth");
    expect(screen.getAllByRole("option").some((o) => o.textContent.includes("app/auth.py"))).toBe(true);
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await waitFor(() => expect(screen.getByTestId("editor").dataset.path).toBe("app/auth.py"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("lets you type a question straight into the palette", async () => {
    openProject(); mockBackend();
    render(<App />);
    await ready();
    await userEvent.click(screen.getByRole("button", { name: "Search files or ask Panda" }));
    await userEvent.type(await screen.findByRole("combobox", { name: /Search files/ }), "where is the login?");
    await userEvent.keyboard("{Enter}");
    await screen.findByText("High confidence");
    expect(asked[0]).toBe("where is the login?");
  });

  it("closes the palette with Escape", async () => {
    openProject(); mockBackend();
    render(<App />);
    await ready();
    await userEvent.keyboard("{Control>}k{/Control}");
    await screen.findByRole("dialog");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("switches between the light and dark theme and remembers it", async () => {
    openProject(); mockBackend();
    render(<App />);
    await ready();
    expect(document.documentElement.dataset.theme).toBe("light");
    await userEvent.click(screen.getByRole("button", { name: "Switch to the dark theme" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem("reponza.theme")).toBe("dark");
    await userEvent.click(screen.getByRole("button", { name: "books.py" }));
    expect((await screen.findByTestId("editor")).dataset.theme).toBe("reponza-dark");
  });

  it("hides and shows the file list and the chat", async () => {
    openProject(); mockBackend();
    render(<App />);
    await ready();
    await userEvent.keyboard("{Control>}b{/Control}");
    expect(screen.queryByRole("navigation", { name: "Project files" })).toBeNull();
    await userEvent.keyboard("{Control>}b{/Control}");
    expect(screen.getByRole("navigation", { name: "Project files" })).toBeInTheDocument();
  });
});
