import { useState } from "react";
import { db, normPhone, loginEmail, errText } from "../supabase";

export default function Login() {
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    const p = normPhone(phone);
    if (!p) return setErr("Enter your phone number, like 0712 345 678.");
    if (!/^\d{6}$/.test(pin)) return setErr("Your PIN is 6 digits.");
    setBusy(true); setErr("");
    const { error } = await db.auth.signInWithPassword({ email: loginEmail(p), password: pin });
    setBusy(false);
    if (error) setErr(errText(error));
  };
  return (
    <main className="login">
      <h1>Carwash</h1>
      <form className="card" onSubmit={submit}>
        <label className="f">Phone number</label>
        <input inputMode="tel" autoComplete="username" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="07xx xxx xxx" />
        <label className="f">PIN</label>
        <input inputMode="numeric" type="password" autoComplete="current-password" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} />
        {err && <p className="err">{err}</p>}
        <button className="primary wide" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
        <p className="muted small">Forgot your PIN? Ask the owner to reset it.</p>
      </form>
    </main>
  );
}
