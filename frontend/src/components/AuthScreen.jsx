import { useEffect, useState } from "react";
import Mascot from "./Mascot.jsx";
import GoogleButton from "./GoogleButton.jsx";
import Icon, { IconButton } from "./Icons.jsx";
import { api } from "../api.js";

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;

// What the person typed is checked here first (instant feedback); the server checks again.
export function validate(mode, { name = "", email = "", password = "" }) {
  if (mode === "signup" && !name.trim()) return "Please enter your name.";
  if (mode !== "reset" && !EMAIL.test(email.trim())) return "Please enter a valid email address.";
  if (mode === "forgot") return "";
  if (!password) return mode === "reset" ? "Please choose a new password." : "Please enter your password.";
  if ((mode === "signup" || mode === "reset") && password.length < 8) return "Your password needs at least 8 characters.";
  return "";
}

const TEXT = {
  login: { title: "Welcome back", sub: "Sign in to continue.", button: "Sign in" },
  signup: { title: "Create your account", sub: "Start exploring code with Panda.", button: "Create account" },
  forgot: { title: "Forgot your password?", sub: "Enter your email and we’ll send you a link to choose a new one.", button: "Send reset link" },
  reset: { title: "Choose a new password", sub: "Use at least 8 characters.", button: "Save new password" },
};

// modes: login | signup | forgot | reset (reset opens from the link in the email and carries its `resetToken`)
export default function AuthScreen({ mode, onModeChange, onDone, onBack, theme, onToggleTheme, notice = "", resetToken = "", onResetDone }) {
  const signup = mode === "signup";
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [googleId, setGoogleId] = useState("");

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const switchTo = (m) => { setError(""); setSent(false); onModeChange(m); };
  const dark = theme === "dark";

  // Is Google sign-in set up on the server? If not, there is simply no Google button.
  useEffect(() => {
    let alive = true;
    api.authConfig().then((c) => alive && setGoogleId(c.google_client_id || "")).catch(() => {});
    return () => { alive = false; };
  }, []);

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const problem = validate(mode, form);
    if (problem) { setError(problem); return; }
    setBusy(true);
    setError("");
    try {
      if (mode === "forgot") {
        await api.forgot(form.email.trim());
        setSent(true);
      } else if (mode === "reset") {
        await api.reset(resetToken, form.password);
        onResetDone(true);
        return;
      } else {
        const session = signup
          ? await api.signup(form.name.trim(), form.email.trim(), form.password)
          : await api.login(form.email.trim(), form.password);
        onDone(session);
        return;
      }
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  async function withGoogle(credential) {
    setError("");
    try {
      onDone(await api.google(credential));
    } catch (err) {
      setError(err.message);
    }
  }

  const t = TEXT[mode] || TEXT.login;
  const showGoogle = googleId && (mode === "login" || mode === "signup");
  return (
    <main className="auth">
      <div className="auth-bar">
        {mode === "reset" ? <span />
          : onBack ? <button type="button" className="auth-back" onClick={onBack}>← Back</button> : <span />}
        <IconButton icon={dark ? "sun" : "moon"} label={dark ? "Switch to the light theme" : "Switch to the dark theme"} onClick={onToggleTheme} />
      </div>

      <form className="auth-card" onSubmit={submit} noValidate>
        <Mascot size={60} title="Reponza" />
        <h1>{t.title}</h1>
        <p className="auth-sub">{t.sub}</p>

        {notice && mode === "login" && <p className="auth-notice" role="status">{notice}</p>}

        {showGoogle && (
          <>
            <GoogleButton clientId={googleId} mode={mode} dark={dark} onCredential={withGoogle} onError={setError} />
            <div className="auth-or"><span>or</span></div>
          </>
        )}

        {sent ? (
          <div className="auth-sent" role="status">
            <p>If there is an account for <b>{form.email.trim()}</b>, a reset link is on its way. It works once and expires soon.</p>
            <button type="button" className="btn auth-submit" onClick={() => switchTo("login")}>Back to sign in</button>
          </div>
        ) : (
          <>
            {signup && (
              <div className="auth-field">
                <label htmlFor="auth-name">Name</label>
                <input id="auth-name" type="text" autoComplete="name" value={form.name} onChange={set("name")} maxLength={60} autoFocus />
              </div>
            )}
            {mode !== "reset" && (
              <div className="auth-field">
                <label htmlFor="auth-email">Email</label>
                <input id="auth-email" type="email" autoComplete="email" value={form.email} onChange={set("email")} autoFocus={!signup} />
              </div>
            )}
            {mode !== "forgot" && (
              <div className="auth-field">
                <div className="auth-label-row">
                  <label htmlFor="auth-password">{mode === "reset" ? "New password" : "Password"}</label>
                  {mode === "login" && <button type="button" className="auth-link" onClick={() => switchTo("forgot")}>Forgot password?</button>}
                </div>
                <div className="auth-pass">
                  <input id="auth-password" type={show ? "text" : "password"} autoComplete={mode === "login" ? "current-password" : "new-password"}
                         value={form.password} onChange={set("password")} autoFocus={mode === "reset"} />
                  <button type="button" className="auth-eye" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"} aria-pressed={show}>
                    <Icon name="eye" />
                  </button>
                </div>
                {signup && <span className="auth-hint">At least 8 characters</span>}
              </div>
            )}

            {error && <p className="auth-error" role="alert">{error}</p>}

            <button type="submit" className="btn btn-primary auth-submit" disabled={busy}>{busy ? "Please wait…" : t.button}</button>
          </>
        )}

        {sent && error && <p className="auth-error" role="alert">{error}</p>}

        {(mode === "login" || mode === "signup") && (
          <p className="auth-switch">
            {signup ? "Already have an account?" : "New to Reponza?"}{" "}
            <button type="button" onClick={() => switchTo(signup ? "login" : "signup")}>{signup ? "Sign in" : "Create an account"}</button>
          </p>
        )}
        {mode === "forgot" && !sent && (
          <p className="auth-switch"><button type="button" onClick={() => switchTo("login")}>Back to sign in</button></p>
        )}
        {mode === "reset" && (
          <p className="auth-switch">
            <button type="button" onClick={() => onResetDone(false, "login")}>Back to sign in</button>
            {" · "}
            <button type="button" onClick={() => onResetDone(false, "forgot")}>Send me a new link</button>
          </p>
        )}
      </form>
    </main>
  );
}
