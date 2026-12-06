import { render, screen, waitFor, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi, beforeEach, afterEach, describe, it, expect } from "vitest";

vi.mock("@monaco-editor/react", () => ({ default: (p) => <pre data-testid="editor">{p.value}</pre> }));

import App from "../src/App.jsx";
import AuthScreen, { validate } from "../src/components/AuthScreen.jsx";
import GoogleButton from "../src/components/GoogleButton.jsx";
import { scopeToUser, getRecent, addRecent, getLastProject, setLastProject } from "../src/storage.js";

const USER = { id: "u1", name: "Alina Irshad", email: "alina@example.com" };
let requests;

// A fake server: sign up / sign in succeed for known input, `me` answers according to `meStatus`.
function mockServer({ meStatus = 200, loginStatus = 200, loginError = "Wrong email or password.", googleId = null, resetStatus = 200 } = {}) {
  requests = [];
  globalThis.fetch = vi.fn(async (url, opts = {}) => {
    const path = String(url).replace("http://localhost:8000", "");
    const body = opts.body && typeof opts.body === "string" ? JSON.parse(opts.body) : null;
    requests.push({ path, method: opts.method || "GET", body, auth: opts.headers?.Authorization });
    const ok = (data, status = 200) => ({ ok: status < 400, status, json: async () => data });
    if (path === "/api/auth/me") return meStatus === 200 ? ok({ user: USER }) : ok({ detail: "Please sign in to continue." }, meStatus);
    if (path === "/api/auth/login") return loginStatus === 200 ? ok({ token: "tok-login", user: USER }) : ok({ detail: loginError }, loginStatus);
    if (path === "/api/auth/config") return ok({ google_client_id: googleId });
    if (path === "/api/auth/google") return ok({ token: "tok-google", user: USER });
    if (path === "/api/auth/forgot") return ok({ ok: true });
    if (path === "/api/auth/reset") return resetStatus === 200 ? ok({ ok: true }) : ok({ detail: "This reset link is invalid or has expired. Please ask for a new one." }, 400);
    if (path === "/api/auth/signup") return ok({ token: "tok-signup", user: { ...USER, name: body.name, email: body.email } }, 201);
    return ok({ detail: "nope" }, 404);
  });
}

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });
afterEach(() => cleanup());

describe("form checks", () => {
  it("catches the usual mistakes before asking the server", () => {
    const good = { name: "Ali", email: "ali@example.com", password: "longenough" };
    expect(validate("signup", good)).toBe("");
    expect(validate("signup", { ...good, name: "  " })).toMatch(/name/);
    expect(validate("signup", { ...good, email: "ali@" })).toMatch(/valid email/);
    expect(validate("signup", { ...good, password: "short" })).toMatch(/8 characters/);
    expect(validate("login", { ...good, password: "short" })).toBe("");   // an old, shorter password may still work
    expect(validate("login", { ...good, password: "" })).toMatch(/password/);
  });
});

describe("sign in and sign up screen", () => {
  it("signs in and hands the session to the app", async () => {
    mockServer();
    const onDone = vi.fn();
    render(<AuthScreen mode="login" onModeChange={() => {}} onDone={onDone} theme="light" onToggleTheme={() => {}} />);
    await userEvent.type(screen.getByLabelText("Email"), "  alina@example.com ");
    await userEvent.type(screen.getByLabelText("Password"), "longenough1");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith({ token: "tok-login", user: USER }));
    expect(requests.find((r) => r.path === "/api/auth/login").body).toEqual({ email: "alina@example.com", password: "longenough1" });
  });

  it("shows the server's message when the password is wrong, and stays signed out", async () => {
    mockServer({ loginStatus: 401 });
    const onDone = vi.fn();
    render(<AuthScreen mode="login" onModeChange={() => {}} onDone={onDone} theme="light" onToggleTheme={() => {}} />);
    await userEvent.type(screen.getByLabelText("Email"), "alina@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "wrong-password");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Wrong email or password.");
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
  });

  it("does not call the server when the form is not filled in properly", async () => {
    mockServer();
    render(<AuthScreen mode="signup" onModeChange={() => {}} onDone={() => {}} theme="light" onToggleTheme={() => {}} />);
    await userEvent.type(screen.getByLabelText("Name"), "Ali");
    await userEvent.type(screen.getByLabelText("Email"), "ali@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "short");
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("8 characters");
    expect(requests.filter((r) => r.path !== "/api/auth/config")).toEqual([]);
  });

  it("can show and hide the password, and switch between the two forms", async () => {
    mockServer();
    const onModeChange = vi.fn();
    render(<AuthScreen mode="login" onModeChange={onModeChange} onDone={() => {}} theme="light" onToggleTheme={() => {}} />);
    expect(screen.getByLabelText("Password")).toHaveAttribute("type", "password");
    await userEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(screen.getByLabelText("Password")).toHaveAttribute("type", "text");
    await userEvent.click(screen.getByRole("button", { name: "Create an account" }));
    expect(onModeChange).toHaveBeenCalledWith("signup");
  });
});

describe("the app needs a login", () => {
  it("shows the sign in form when nobody is signed in", async () => {
    mockServer();
    render(<App />);
    expect(screen.getByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
    expect(screen.queryByLabelText("GitHub repository")).toBeNull();
  });

  it("signs up, opens the app with the person's name and sends the token afterwards", async () => {
    mockServer();
    render(<App />);
    await userEvent.click(screen.getByRole("button", { name: "Create an account" }));
    await userEvent.type(screen.getByLabelText("Name"), "Sara Khan");
    await userEvent.type(screen.getByLabelText("Email"), "sara@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "longenough1");
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByLabelText("GitHub repository")).toBeInTheDocument();
    expect(screen.getByText("Sara Khan")).toBeInTheDocument();
    expect(localStorage.getItem("reponza.token")).toBe("tok-signup");
  });

  it("opens straight into the app for a saved login and sends the token", async () => {
    mockServer();
    localStorage.setItem("reponza.token", "saved"); localStorage.setItem("reponza.owner", "u1");
    localStorage.setItem("reponza.user", JSON.stringify(USER));
    render(<App />);
    expect(screen.getByLabelText("GitHub repository")).toBeInTheDocument();
    await waitFor(() => expect(requests.find((r) => r.path === "/api/auth/me")?.auth).toBe("Bearer saved"));
  });

  it("checks a saved login that has no cached name before opening", async () => {
    mockServer();
    localStorage.setItem("reponza.token", "saved"); localStorage.setItem("reponza.owner", "u1");
    render(<App />);
    expect(screen.getByRole("status")).toHaveTextContent("Checking your login");
    expect(await screen.findByLabelText("GitHub repository")).toBeInTheDocument();
    expect(screen.getByText("Alina Irshad")).toBeInTheDocument();
  });

  it("goes back to the sign in form when the saved login has expired", async () => {
    mockServer({ meStatus: 401 });
    localStorage.setItem("reponza.token", "old"); localStorage.setItem("reponza.owner", "u1");
    localStorage.setItem("reponza.user", JSON.stringify(USER));
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
    expect(localStorage.getItem("reponza.token")).toBeNull();
    expect(localStorage.getItem("reponza.user")).toBeNull();
  });

  it("stays signed in when the server is just unreachable for a moment", async () => {
    mockServer({ meStatus: 500 });
    localStorage.setItem("reponza.token", "saved"); localStorage.setItem("reponza.owner", "u1");
    localStorage.setItem("reponza.user", JSON.stringify(USER));
    render(<App />);
    await waitFor(() => expect(requests.some((r) => r.path === "/api/auth/me")).toBe(true));
    expect(screen.getByLabelText("GitHub repository")).toBeInTheDocument();
    expect(localStorage.getItem("reponza.token")).toBe("saved");
  });

  it("signs out: forgets the login and shows the sign in form", async () => {
    mockServer();
    localStorage.setItem("reponza.token", "saved"); localStorage.setItem("reponza.owner", "u1");
    localStorage.setItem("reponza.user", JSON.stringify(USER));
    render(<App />);
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
    expect(localStorage.getItem("reponza.token")).toBeNull();
    expect(localStorage.getItem("reponza.user")).toBeNull();
  });
});

describe("one list of projects per person", () => {
  it("starts a new person's list empty, and keeps the same person's list", () => {
    scopeToUser("u1");
    addRecent("a".repeat(32), "shop"); setLastProject("a".repeat(32));
    scopeToUser("u1");
    expect(getRecent()).toHaveLength(1);
    scopeToUser("u2");
    expect(getRecent()).toEqual([]);
    expect(getLastProject()).toBeNull();
  });
});


describe("forgot password", () => {
  const screenIn = (mode, extra = {}) =>
    render(<AuthScreen mode={mode} onModeChange={extra.onModeChange || (() => {})} onDone={() => {}} onResetDone={extra.onResetDone} resetToken={extra.resetToken}
                       notice={extra.notice} theme="light" onToggleTheme={() => {}} />);

  it("has a link on the sign in form that opens the forgot form", async () => {
    mockServer();
    const onModeChange = vi.fn();
    screenIn("login", { onModeChange });
    await userEvent.click(screen.getByRole("button", { name: "Forgot password?" }));
    expect(onModeChange).toHaveBeenCalledWith("forgot");
  });

  it("asks only for an email and says the same thing whether or not it has an account", async () => {
    mockServer();
    screenIn("forgot");
    expect(screen.queryByLabelText("Password")).toBeNull();
    await userEvent.type(screen.getByLabelText("Email"), "someone@example.com");
    await userEvent.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(await screen.findByRole("status")).toHaveTextContent("If there is an account for someone@example.com");
    expect(requests.find((r) => r.path === "/api/auth/forgot").body).toEqual({ email: "someone@example.com" });
  });

  it("checks the email before asking the server", async () => {
    mockServer();
    screenIn("forgot");
    await userEvent.type(screen.getByLabelText("Email"), "not-an-email");
    await userEvent.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("valid email");
    expect(requests.some((r) => r.path === "/api/auth/forgot")).toBe(false);
  });

  it("saves a new password with the token from the link", async () => {
    mockServer();
    const onResetDone = vi.fn();
    screenIn("reset", { resetToken: "abc123", onResetDone });
    expect(screen.queryByLabelText("Email")).toBeNull();
    await userEvent.type(screen.getByLabelText("New password"), "brand-new-pass");
    await userEvent.click(screen.getByRole("button", { name: "Save new password" }));
    await waitFor(() => expect(onResetDone).toHaveBeenCalledWith(true));
    expect(requests.find((r) => r.path === "/api/auth/reset").body).toEqual({ token: "abc123", password: "brand-new-pass" });
  });

  it("shows the problem when the link has expired and offers a new one", async () => {
    mockServer({ resetStatus: 400 });
    const onResetDone = vi.fn();
    screenIn("reset", { resetToken: "old", onResetDone });
    await userEvent.type(screen.getByLabelText("New password"), "brand-new-pass");
    await userEvent.click(screen.getByRole("button", { name: "Save new password" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("invalid or has expired");
    await userEvent.click(screen.getByRole("button", { name: "Send me a new link" }));
    expect(onResetDone).toHaveBeenCalledWith(false, "forgot");
  });

  it("refuses a short new password without asking the server", async () => {
    mockServer();
    screenIn("reset", { resetToken: "abc", onResetDone: vi.fn() });
    await userEvent.type(screen.getByLabelText("New password"), "short");
    await userEvent.click(screen.getByRole("button", { name: "Save new password" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("8 characters");
    expect(requests.some((r) => r.path === "/api/auth/reset")).toBe(false);
  });

  it("shows the success message above the sign in form", () => {
    mockServer();
    screenIn("login", { notice: "Your password was changed. Sign in with the new one." });
    expect(screen.getByRole("status")).toHaveTextContent("Your password was changed");
  });

  it("opens the app on the new-password page when the email link is used, then goes to sign in", async () => {
    mockServer();
    window.history.pushState({}, "", "/?reset=tok-from-email");
    render(<App />);
    expect(screen.getByRole("heading", { name: "Choose a new password" })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("New password"), "brand-new-pass");
    await userEvent.click(screen.getByRole("button", { name: "Save new password" }));
    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Your password was changed");
    expect(window.location.search).toBe("");
    expect(requests.find((r) => r.path === "/api/auth/reset").body.token).toBe("tok-from-email");
  });
});

describe("sign in with Google", () => {
  afterEach(() => { delete window.google; });

  function fakeGoogle() {
    const state = {};
    window.google = { accounts: { id: {
      initialize: vi.fn((cfg) => { state.callback = cfg.callback; }),
      renderButton: vi.fn((el, opts) => { state.opts = opts; el.textContent = "Google button"; }),
    } } };
    return state;
  }

  it("has no Google button when the server has no client id", async () => {
    mockServer({ googleId: null });
    fakeGoogle();
    render(<AuthScreen mode="login" onModeChange={() => {}} onDone={() => {}} theme="light" onToggleTheme={() => {}} />);
    await waitFor(() => expect(requests.some((r) => r.path === "/api/auth/config")).toBe(true));
    expect(screen.queryByText("Google button")).toBeNull();
    expect(screen.queryByText("or")).toBeNull();
  });

  it("shows Google's button when the server has a client id, and signs in with what Google returns", async () => {
    mockServer({ googleId: "client-1.apps.googleusercontent.com" });
    const google = fakeGoogle();
    const onDone = vi.fn();
    render(<AuthScreen mode="signup" onModeChange={() => {}} onDone={onDone} theme="dark" onToggleTheme={() => {}} />);
    expect(await screen.findByText("Google button")).toBeInTheDocument();
    expect(window.google.accounts.id.initialize).toHaveBeenCalledWith(expect.objectContaining({ client_id: "client-1.apps.googleusercontent.com" }));
    expect(google.opts).toMatchObject({ text: "signup_with", theme: "filled_black" });
    google.callback({ credential: "google-id-token" });
    await waitFor(() => expect(onDone).toHaveBeenCalledWith({ token: "tok-google", user: USER }));
    expect(requests.find((r) => r.path === "/api/auth/google").body).toEqual({ credential: "google-id-token" });
  });

  it("does not offer Google on the forgot-password page", async () => {
    mockServer({ googleId: "client-1" });
    fakeGoogle();
    render(<AuthScreen mode="forgot" onModeChange={() => {}} onDone={() => {}} theme="light" onToggleTheme={() => {}} />);
    await waitFor(() => expect(requests.some((r) => r.path === "/api/auth/config")).toBe(true));
    expect(screen.queryByText("Google button")).toBeNull();
  });

  it("tells the person when Google's script cannot be loaded", async () => {
    mockServer({ googleId: "client-1" });
    const onError = vi.fn();
    render(<GoogleButton clientId="client-1" mode="login" dark={false} onCredential={() => {}} onError={onError} />);
    document.querySelector('script[src*="gsi/client"]').onerror();
    await waitFor(() => expect(onError).toHaveBeenCalledWith(expect.stringContaining("Could not load Google sign-in")));
  });
});
