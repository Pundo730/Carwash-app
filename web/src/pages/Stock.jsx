import { useState } from "react";
import { db, rpc } from "../supabase";
import { useApp, useAction, useLoad, Badge, Empty } from "../ui";
import { num } from "../util";

export default function Stock() {
  const { tick, me, services } = useApp();
  const owner = me.role === "owner";
  const [items, load, err] = useLoad(() => rpc("stock_status"), [tick]);
  const [usage, loadUsage] = useLoad(async () => {
    const { data, error } = await db.from("service_usage").select("*"); if (error) throw error; return data;
  }, [tick]);
  const [busy, run] = useAction();
  const [del, setDel] = useState({ item: "", qty: "", note: "" });
  const [ni, setNi] = useState({ name: "", unit: "ml", reorder: "" });
  const [use, setUse] = useState({});

  if (err) return <Empty>{err}</Empty>;
  if (!items) return <p className="muted">Loading…</p>;
  const active = items.filter((i) => i.active);
  const uKey = (s, i) => `${s}:${i}`;
  const uVal = (s, i) => use[uKey(s, i)] ?? (usage?.find((u) => u.service_id === s && u.stock_item_id === i)?.amount ?? "");

  return <>
    <h2>Stock at the branch</h2>
    {!items.length && <Empty>No stock items yet.{owner ? " Add them below." : ""}</Empty>}
    {active.length > 0 && <div className="card scroll"><table><thead><tr><th>Item</th><th>Left</th><th>Per day</th><th>Lasts</th><th></th></tr></thead><tbody>
      {active.map((i) => <tr key={i.id}><td>{i.name}</td><td>{num(i.qty)} {i.unit}</td><td>{i.per_day > 0 ? num(i.per_day) : "-"}</td>
        <td>{i.days_left == null ? "-" : `${i.days_left} days`}</td>
        <td>{Number(i.qty) <= Number(i.reorder_level) ? <Badge tone="bad">Restock</Badge> : i.days_left != null && i.days_left <= 7 ? <Badge tone="warn">Low soon</Badge> : <Badge tone="ok">OK</Badge>}</td></tr>)}
    </tbody></table><p className="muted small">"Per day" is the average use over the last 7 days, worked out from the cars washed.</p></div>}

    {active.length > 0 && <><h3>Record a delivery</h3>
    <form className="card" onSubmit={(e) => { e.preventDefault(); run(async () => {
        if (!del.item) throw new Error("Pick the item.");
        await rpc("record_delivery", { p_item: Number(del.item), p_qty: Number(del.qty), p_note: del.note || null }); setDel({ item: "", qty: "", note: "" }); load();
      }, "Delivery recorded."); }}>
      <label className="f">Item</label><select value={del.item} onChange={(e) => setDel({ ...del, item: e.target.value })}>
        <option value="">Pick an item</option>{active.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>)}</select>
      <label className="f">Amount delivered</label><input inputMode="decimal" value={del.qty} onChange={(e) => setDel({ ...del, qty: e.target.value })} />
      <label className="f">Note (optional)</label><input value={del.note} onChange={(e) => setDel({ ...del, note: e.target.value })} placeholder="e.g. 4 x 5 litre cans" />
      <button className="primary wide mt" disabled={busy}>Record delivery</button>
    </form></>}

    {owner && <>
      <h3>How much each service uses</h3>
      <div className="card">
        <p className="muted small">The system uses these amounts to work out how much stock should have gone, and flags counts that don't match.</p>
        {services.filter((s) => s.active).map((s) => <div key={s.id} className="svc"><b>{s.name}</b>
          <div className="grid3">{active.map((i) => <label key={i.id} className="muted small">{i.name} ({i.unit})
            <input inputMode="decimal" value={uVal(s.id, i.id)} placeholder="0" onChange={(e) => setUse({ ...use, [uKey(s.id, i.id)]: e.target.value })} /></label>)}</div></div>)}
        <button className="primary wide mt" disabled={busy || !Object.keys(use).length} onClick={() => run(async () => {
          for (const [k, v] of Object.entries(use)) { const [s, i] = k.split(":").map(Number); await rpc("set_usage", { p_service: s, p_item: i, p_amount: Number(v || 0) }); }
          setUse({}); loadUsage();
        }, "Usage saved.")}>Save usage</button>
      </div>
      <h3>Stock items</h3>
      <div className="card">
        {items.map((i) => <div key={i.id} className="row between line"><span className={i.active ? "" : "muted"}>{i.name} · restock at {num(i.reorder_level)} {i.unit}</span>
          <button className="small" disabled={busy} onClick={() => run(async () => { await rpc("save_stock_item", { p_id: i.id, p_name: i.name, p_unit: i.unit, p_reorder: Number(i.reorder_level), p_active: !i.active }); load(); })}>{i.active ? "Switch off" : "Switch on"}</button></div>)}
        <form onSubmit={(e) => { e.preventDefault(); run(async () => { await rpc("save_stock_item", { p_id: null, p_name: ni.name, p_unit: ni.unit, p_reorder: Number(ni.reorder || 0) }); setNi({ name: "", unit: "ml", reorder: "" }); load(); }, "Item added. Record a delivery to set how much you have."); }}>
          <label className="f">New item</label><input value={ni.name} onChange={(e) => setNi({ ...ni, name: e.target.value })} placeholder="e.g. Car shampoo" />
          <div className="grid3">
            <label className="muted small">Unit<input value={ni.unit} onChange={(e) => setNi({ ...ni, unit: e.target.value })} placeholder="ml, g, pcs" /></label>
            <label className="muted small">Restock when below<input inputMode="decimal" value={ni.reorder} onChange={(e) => setNi({ ...ni, reorder: e.target.value })} /></label>
          </div>
          <button className="mt" disabled={busy}>Add item</button>
        </form>
      </div>
    </>}
  </>;
}
