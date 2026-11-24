import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api.js";

const POLL_MS = 1500;

// Starts indexing automatically for a new project and polls until it is ready or failed.
export function useIndexStatus(projectId) {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState("");
  const timer = useRef(null);
  const alive = useRef(true);

  const poll = useCallback(async () => {
    try {
      const s = await api.indexStatus(projectId);
      if (!alive.current) return;
      setStatus(s);
      if (s.state === "indexing") timer.current = setTimeout(poll, POLL_MS);
    } catch (e) {
      if (alive.current) setError(e.message);
    }
  }, [projectId]);

  const start = useCallback(async () => {
    setError("");
    try {
      const s = await api.startIndex(projectId);
      if (!alive.current) return;
      setStatus(s);
      timer.current = setTimeout(poll, POLL_MS);
    } catch (e) {
      if (e.status === 409) poll(); // already running: just follow it
      else if (alive.current) setError(e.message);
    }
  }, [projectId, poll]);

  useEffect(() => {
    alive.current = true;
    (async () => {
      try {
        const s = await api.indexStatus(projectId);
        if (!alive.current) return;
        setStatus(s);
        if (s.state === "not_indexed") start();
        else if (s.state === "indexing") timer.current = setTimeout(poll, POLL_MS);
      } catch (e) {
        if (alive.current) setError(e.message);
      }
    })();
    return () => {
      alive.current = false;
      clearTimeout(timer.current);
    };
  }, [projectId, poll, start]);

  return { status, error, start };
}
