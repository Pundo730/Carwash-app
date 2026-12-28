import { useState } from "react";
import { db, rpc, errText } from "../supabase";
import { useApp, useAction, useLoad, Badge, Empty } from "../ui";
import { ksh } from "../util";

async function manage(body) {
  const { data, error } = await db.functions.invoke("manage-staff", { body });
  if (error) {
    let msg = errText(error);
    try { msg = (await error.context.json()).error || msg; } catch { /* keep the general message */ }
    throw new Error(msg);
  }
  return data;
}

export default function Staff() {
  const { tick, reload, me } = useApp();
  const [rows, load, err] = useLoad(() => rpc("commission_balances"), [tick]);
  const [busy, run] = useAction();
  const [add, setAdd] = useState({ full_name: "", phone: "", role: "washer", pin: "" });
  const [pay, setPay] = useState(null); // { staff_id, amount, method }
  const [pin, setPin] = useState(null); // { staff_id, pin }

  if (err) return <Empty>{err}</Empty>;
  if (!rows) return <p className="muted">Loading…</p>;
  return <>
    <h2>Staff and commission</h2>
    {rows.map((r) => <div className="card" key={r.staff_id}>
      <div className="row between"><b className={r.active ? "" : "muted"}>{r.full_name}</b>
        <span>{!r.active && <Badge tone="bad">Switched off</Badge>} <Badge>{r.role}</Badge></span></div>
      {r.role !== "owner" && <div className="muted small">Earned today {ksh(r.earned_today)} · Earned in total {ksh(r.earned_total)} · Paid {ksh(r.paid_total)}</div>}
      {r.role !== "owner" && <div className="owed">Owed now: <b>{ksh(r.owed)}</b></div>}
      {pay?.staff_id === r.staff_id ? <form className="inset" onSubmit={(e) => { e.preventDefault(); run(async () => {
          await rpc("record_payout", { p_staff: r.staff_id, p_amount: Number(pay.amount), p_method: pay.method, p_note: null }); setPay(null); load();
        }, "Payout recorded."); }}>
        <label className="f">Amount paid (KSh)</label><input inputMode="numeric" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} />
        <div className="seg mt">{["cash", "mpesa"].map((m) => <button type="button" key={m} className={pay.method === m ? "on" : ""} onClick={() => setPay({ ...pay, method: m })}>{m === "cash" ? "Cash" : "M-Pesa"}</button>)}</div>
        <p className="muted small">This only records the payment. Send the money yourself.</p>
        <div className="row mt"><button className="primary" disabled={busy}>Save</button><button type="button" onClick={() => setPay(null)}>Back</button></div>
      </form> : pin?.staff_id === r.staff_id ? <form className="inset" onSubmit={(e) => { e.preventDefault(); run(async () => {
          await manage({ action: "reset_pin", staff_id: r.staff_id, pin: pin.pin }); setPin(null);
        }, "PIN changed. Tell them the new PIN in person."); }}>
        <label className="f">New 6-digit PIN</label><input inputMode="numeric" maxLength={6} value={pin.pin} onChange={(e) => setPin({ ...pin, pin: e.target.value.replace(/\D/g, "") })} />
        <div className="row mt"><button className="primary" disabled={busy}>Change PIN</button><button type="button" onClick={() => setPin(null)}>Back</button></div>
      </form> : <div className="row mt">
        {r.role !== "owner" && Number(r.owed) > 0 && <button className="small primary" onClick={() => setPay({ staff_id: r.staff_id, amount: String(Math.round(r.owed)), method: "cash" })}>Record payout</button>}
        <button className="small" onClick={() => setPin({ staff_id: r.staff_id, pin: "" })}>Change PIN</button>
        {r.staff_id !== me.id && <button className="small" disabled={busy} onClick={() => run(async () => { await rpc("set_staff_active", { p_staff: r.staff_id, p_active: !r.active }); load(); reload(); }, r.active ? "Their login is switched off." : "Their login works again.")}>
          {r.active ? "Switch off login" : "Switch on login"}</button>}
      </div>}
    </div>)}
    <h3>Add a staff member</h3>
    <form className="card" onSubmit={(e) => { e.preventDefault(); run(async () => {
        await manage({ action: "add", ...add }); setAdd({ full_name: "", phone: "", role: "washer", pin: "" }); load(); reload();
      }, "Added. They sign in with their phone number and this PIN."); }}>
      <label className="f">Full name</label><input value={add.full_name} onChange={(e) => setAdd({ ...add, full_name: e.target.value })} />
      <label className="f">Phone number</label><input inputMode="tel" value={add.phone} onChange={(e) => setAdd({ ...add, phone: e.target.value })} placeholder="07xx xxx xxx" />
      <label className="f">Role</label><select value={add.role} onChange={(e) => setAdd({ ...add, role: e.target.value })}>
        <option value="washer">Washer: logs and washes cars</option>
        <option value="cashier">Cashier: also takes payment and does the cash-up</option>
        <option value="supervisor">Supervisor: also sees today's figures, alerts and stock</option>
      </select>
      <label className="f">Starting PIN (6 digits)</label><input inputMode="numeric" maxLength={6} value={add.pin} onChange={(e) => setAdd({ ...add, pin: e.target.value.replace(/\D/g, "") })} />
      <button className="primary wide mt" disabled={busy}>Add staff member</button>
    </form>
  </>;
}
