import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi, beforeEach, afterEach, describe, it, expect } from "vitest";

// Monaco needs a browser + CDN: replace it with a plain textarea that has the same value / onChange.
vi.mock("@monaco-editor/react", () => ({
  default: (p) => <textarea aria-label="code editor" value={p.value} onChange={(e) => p.onChange?.(e.target.value)} />,
}));

import App from "../src/App.jsx";
import { EXAMPLES, STARTER } from "../src/components/PracticeScreen.jsx";

const LIMITS = { time_seconds: 10, memory_mb: 256, max_output_kb: 64 };
const READY = { docker_available: true, image_ready: true, image: "python:3.12-slim", message: "" };
const OK_RUN = {
  status: "ok", category: "none", exit_code: 0, stdout: "Hello, Sara!\n", stderr: "", duration_ms: 120, truncated: false,
  error: null, explanation: null, explanation_error: null, limits: LIMITS,
};
const SYNTAX_RUN = {
  status: "error", category: "syntax_error", exit_code: 1, stdout: "", stderr: "SyntaxError: expected ':'\n", duration_ms: 90, truncated: false,
  error: { type: "SyntaxError", message: "expected ':'", line: 1 },
  explanation: {
    what_happened: "Python stopped before running because line 1 is missing something.",
    why: "A function header must end with a colon.",
    hint: "Look at the end of the def line.",
    fixed_code: "",
  },
  explanation_error: null, limits: LIMITS,
};

let runs;
function mockBackend({ status = READY, run = () => OK_RUN } = {}) {
  runs = [];
  globalThis.fetch = vi.fn(async (url, opts = {}) => {
    const path = String(url).replace("http://localhost:8000", "");
    const ok = (body, code = 200) => ({ ok: code < 400, status: code, json: async () => body });
    if (path === "/api/practice/status") return ok(status);
    if (path === "/api/practice/run") {
      const body = JSON.parse(opts.body);
      runs.push(body);
      const out = run(body);
      return Array.isArray(out) ? ok(out[1], out[0]) : ok(out);
    }
    return ok({ detail: "nope" }, 404);
  });
}

const openPractice = async () => {
  render(<App />);
  await userEvent.click(screen.getByRole("button", { name: "Practice and Debug" }));
  await screen.findByText("Sandbox ready");
};
const runButton = () => screen.getByRole("button", { name: "Run" });

beforeEach(() => {
  localStorage.clear(); delete document.documentElement.dataset.theme;
  localStorage.setItem("reponza.token", "test-token"); localStorage.setItem("reponza.owner", "u1"); // a person is signed in
  localStorage.setItem("reponza.user", JSON.stringify({ id: "u1", name: "Alina Irshad", email: "alina@example.com" }));
});
afterEach(() => cleanup());

describe("Practice and Debug", () => {
  it("opens from the home screen with the starter program, and goes back", async () => {
    mockBackend();
    await openPractice();
    expect(screen.getByLabelText("code editor")).toHaveValue(STARTER);
    expect(screen.getByText("Click Run to see the output.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Explain" }));
    expect(screen.getByLabelText("GitHub repository")).toBeInTheDocument();
  });

  it("runs the code and shows the output", async () => {
    mockBackend();
    await openPractice();
    await userEvent.click(runButton());
    expect(await screen.findByText("Ran successfully")).toBeInTheDocument();
    expect(screen.getByText(/Hello, Sara!/)).toBeInTheDocument();
    expect(runs).toEqual([{
      code: STARTER, language: "python", stdin: "", explain: true, answer_language: "auto", give_solution: false,
    }]);
  });

  it("runs with Ctrl+Enter and sends the input and the chosen options", async () => {
    mockBackend();
    await openPractice();
    fireEvent.change(screen.getByLabelText(/Input for/), { target: { value: "Sara\n" } });
    await userEvent.selectOptions(screen.getByLabelText("Explain in"), "Roman Urdu");
    await userEvent.click(screen.getByRole("button", { name: "Include the solution" }));
    document.activeElement?.blur(); // a focused button would also react to Enter
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await screen.findByText("Ran successfully");
    expect(runs[0]).toMatchObject({ stdin: "Sara\n", answer_language: "Roman Urdu", give_solution: true });
    expect(JSON.parse(localStorage.getItem("reponza.practice.prefs"))).toMatchObject({ answerLang: "Roman Urdu", solution: true });
  });

  it("explains a failed run with a hint and only asks for a solution when pressed", async () => {
    const fixed = { ...SYNTAX_RUN, explanation: { ...SYNTAX_RUN.explanation, fixed_code: "def add(a, b):\n    return a + b\n" } };
    mockBackend({ run: (body) => (body.give_solution ? fixed : SYNTAX_RUN) });
    await openPractice();
    await userEvent.click(runButton());
    expect(await screen.findByText("Syntax error", { selector: ".tone-pill" })).toBeInTheDocument();
    expect(screen.getByText("A function header must end with a colon.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "line 1" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Corrected program" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Show me a corrected program" }));
    expect(await screen.findByRole("heading", { name: "Corrected program" })).toBeInTheDocument();
    expect(runs[1]).toMatchObject({ explain: true, give_solution: true });

    await userEvent.click(screen.getByRole("button", { name: "Put it in the editor" }));
    expect(screen.getByLabelText("code editor")).toHaveValue("def add(a, b):\n    return a + b\n");
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByLabelText("code editor")).toHaveValue(STARTER);
  });

  it("offers an explanation when explain errors is turned off", async () => {
    mockBackend({ run: (body) => (body.explain ? SYNTAX_RUN : { ...SYNTAX_RUN, explanation: null }) });
    await openPractice();
    await userEvent.click(screen.getByRole("button", { name: "Explain errors" }));
    expect(screen.getByRole("button", { name: "Include the solution" })).toBeDisabled();
    await userEvent.click(runButton());
    await screen.findByText("Syntax error", { selector: ".tone-pill" });
    expect(runs[0].explain).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Explain this error" }));
    expect(await screen.findByText("A function header must end with a colon.")).toBeInTheDocument();
    expect(runs[1].explain).toBe(true);
  });

  it("loads an example into the editor and can undo it", async () => {
    mockBackend();
    await openPractice();
    const syntax = EXAMPLES.find((x) => x.id === "syntax");
    await userEvent.selectOptions(screen.getByLabelText("Load an example"), "syntax");
    expect(screen.getByLabelText("code editor")).toHaveValue(syntax.code);
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByLabelText("code editor")).toHaveValue(STARTER);
  });

  it("keeps the code between visits", async () => {
    mockBackend();
    await openPractice();
    fireEvent.change(screen.getByLabelText("code editor"), { target: { value: "print('kept')" } });
    cleanup();
    await openPractice();
    expect(screen.getByLabelText("code editor")).toHaveValue("print('kept')");
  });

  it("explains how to fix Docker and can check again", async () => {
    const down = { docker_available: false, image_ready: false, image: "python:3.12-slim", message: "Docker is installed but not running. Start Docker Desktop and try again." };
    mockBackend({ status: down });
    render(<App />);
    await userEvent.click(screen.getByRole("button", { name: "Practice and Debug" }));
    expect(await screen.findByText(/Docker is installed but not running/)).toBeInTheDocument();
    expect(screen.getByText("Docker not ready")).toBeInTheDocument();
    mockBackend({ status: READY });
    await userEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText("Sandbox ready")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Check again" })).not.toBeInTheDocument();
  });

  it("does not send the code while Docker is down", async () => {
    const down = { docker_available: false, image_ready: false, image: "python:3.12-slim", message: "Docker is installed but not running. Start Docker Desktop and try again." };
    mockBackend({ status: down });
    render(<App />);
    await userEvent.click(screen.getByRole("button", { name: "Practice and Debug" }));
    await screen.findByText("Docker not ready");
    await userEvent.click(runButton());
    expect(await screen.findByText(/I didn’t run your code/)).toBeInTheDocument();
    expect(runs).toEqual([]);
  });

  it("shows the server's message when a run is refused", async () => {
    mockBackend({ run: () => [429, { detail: "You can run code at most 20 times a minute. Wait a little and try again." }] });
    await openPractice();
    await userEvent.click(runButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("at most 20 times a minute");
    await waitFor(() => expect(runButton()).toBeEnabled());
  });
});
