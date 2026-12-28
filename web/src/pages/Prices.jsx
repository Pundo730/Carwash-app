import { useState } from "react";
import { db, rpc } from "../supabase";
import { useApp, useAction, useLoad } from "../ui";
import { ksh, day, time } from "../util";

export default function Prices() {
  const { services, types, prices, reload, tick } = useApp();
  const [edit, setEdit] = useState({});
  const [newSvc, setNewSvc] = useState("");
  const [newType, setNewType] = useState("");
  const [busy, run] = useAction();
  const [log] = useLoad(async () => {
    const { data } = await db.from("price_changes").select("*").order("changed_at", { ascending: false }).limit(20);
    return data || [];
  }, [tick]);
  const activeTypes = types.filter((t) => t.active);
  const k = (s, t) => `${s}:${t}`;

  const save = () => run(async () => {
    for (const [key, v] of Object.entries(edit)) {
      if (v === "") continue;
      const [s, t] = key.split(":").map(Number);
      if (Number(v) !== prices[key]) await rpc("set_price", { p_service: s, p_vehicle_type: t, p_price: Number(v) });
    }
    setEdit({}); reload();
  }, "Prices saved.");

  return <>
    <h2>Services and prices</h2>
    <div className="card">
      <p className="muted small">Only you can change prices. Every change is logged and staff can't type their own price.</p>
      {services.map((s) => <div key={s.id} className="svc">
        <div className="row between"><b className={s.active ? "" : "muted"}>{s.name}</b>
          <button className="small" disabled={busy} onClick={() => run(async () => { await rpc("save_service", { p_id: s.id, p_name: s.name, p_active: !s.active }); reload(); })}>
            {s.active ? "Switch off" : "Switch on"}</button></div>
        <div className="grid3">{activeTypes.map((t) => <label key={t.id} className="muted small">{t.name}
          <input inputMode="numeric" value={edit[k(s.id, t.id)] ?? (prices[k(s.id, t.id)] ?? "")} placeholder="Not offered"
            onChange={(e) => setEdit({ ...edit, [k(s.id, t.id)]: e.target.value.replace(/[^\d]/g, "") })} /></label>)}</div>
      </div>)}
      <button className="primary wide mt" disabled={busy || !Object.keys(edit).length} onClick={save}>Save prices</button>
    </div>
    <h3>Add a service</h3>
    <form className="card row" onSubmit={(e) => { e.preventDefault(); run(async () => { await rpc("save_service", { p_id: null, p_name: newSvc }); setNewSvc(""); reload(); }, "Service added. Now set its prices."); }}>
      <input value={newSvc} onChange={(e) => setNewSvc(e.target.value)} placeholder="e.g. Seat shampoo" className="grow" />
      <button className="primary" disabled={busy}>Add</button>
    </form>
    <h3>Car types</h3>
    <div className="card">
      {types.map((t) => <div key={t.id} className="row between line"><span className={t.active ? "" : "muted"}>{t.name}</span>
        <button className="small" disabled={busy} onClick={() => run(async () => { await rpc("save_vehicle_type", { p_id: t.id, p_name: t.name, p_active: !t.active }); reload(); })}>{t.active ? "Switch off" : "Switch on"}</button></div>)}
      <form className="row mt" onSubmit={(e) => { e.preventDefault(); run(async () => { await rpc("save_vehicle_type", { p_id: null, p_name: newType }); setNewType(""); reload(); }, "Car type added."); }}>
        <input value={newType} onChange={(e) => setNewType(e.target.value)} placeholder="e.g. Motorbike" className="grow" />
        <button disabled={busy}>Add</button>
      </form>
    </div>
    {log?.length > 0 && <><h3>Change log</h3><div className="card">{log.map((l) => <div key={l.id} className="muted small">
      {day(l.changed_at)} {time(l.changed_at)}: {l.note || `${services.find((s) => s.id === l.service_id)?.name} (${types.find((t) => t.id === l.vehicle_type_id)?.name}): ${l.old_price == null ? "new" : ksh(l.old_price)} to ${ksh(l.new_price)}`}
    </div>)}</div></>}
  </>;
}
