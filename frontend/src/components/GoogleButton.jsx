import { useEffect, useRef } from "react";

// Google's own sign-in button (Google Identity Services). The script is loaded the first time it is needed.
let loading = null;
function loadGoogle() {
  if (window.google?.accounts?.id) return Promise.resolve(window.google);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.onload = () => resolve(window.google);
      script.onerror = () => { loading = null; reject(new Error("load")); };
      document.head.appendChild(script);
    });
  }
  return loading;
}

export default function GoogleButton({ clientId, mode, dark, onCredential, onError }) {
  const box = useRef(null);
  const callbacks = useRef({});
  callbacks.current = { onCredential, onError };

  useEffect(() => {
    let alive = true;
    loadGoogle()
      .then((google) => {
        if (!alive || !box.current) return;
        google.accounts.id.initialize({
          client_id: clientId,
          callback: (response) => callbacks.current.onCredential(response.credential),
        });
        box.current.innerHTML = "";
        google.accounts.id.renderButton(box.current, {
          type: "standard", shape: "rectangular", size: "large", logo_alignment: "center",
          theme: dark ? "filled_black" : "outline",
          text: mode === "signup" ? "signup_with" : "signin_with",
          width: Math.min(400, box.current.offsetWidth || 340),
        });
      })
      .catch(() => alive && callbacks.current.onError("Could not load Google sign-in. Check your internet connection and try again."));
    return () => { alive = false; };
  }, [clientId, mode, dark]);

  return <div className="auth-google" ref={box} />;
}
