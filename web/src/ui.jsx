import { createContext, useContext, useEffect, useState, useCallback } from "react";

const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }) {
  const [msg, setMsg] = useState("");
  const show = useCallback((m) => { setMsg(m); clearTimeout(window.__t); window.__t = setTimeout(() => setMsg(""), 3200); }, []);
  return <ToastCtx.Provider value={show}>{children}{msg && <div className="toast" role="status">{msg}</div>}</ToastCtx.Provider>;
}

// Shared app data: the signed-in staff member, settings, price list and so on.
export const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);

export function Badge({ tone, children }) {
  return <span className={"badge" + (tone ? " b-" + tone : "")}>{children}</span>;
}

export function Empty({ children }) {
  return <div className="card muted">{children}</div>;
}

// Runs an async action with a busy flag and shows its error as a toast.
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (fn, ok) => {
    if (busy) return;
    setBusy(true);
    try { await fn(); if (ok) toast(ok); return true; }
    catch (e) { toast(e.message || String(e)); return false; }
    finally { setBusy(false); }
  };
  return [busy, run];
}

export function useLoad(fn, deps = []) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try { setData(await fn()); setError(""); } catch (e) { setError(e.message || String(e)); }
  }, deps);
  useEffect(() => { load(); }, [load]);
  return [data, load, error];
}
