import { useState } from "react";
import { db, rpc } from "../supabase";
import { useAction, useLoad, Empty } from "../ui";

export default function StockCount() {
  const [items] = useLoad(async () => {
    const { data, error } = await db.from("stock_items").select("id, name, unit").eq("active", true).order("name");
    if (error) throw error; return data;
  });
  const [vals, setVals] = useState({});
  const [busy, run] = useAction();
  if (!items) return <p className="muted">Loading…</p>;
  if (!items.length) return <Empty>The owner hasn't added any stock items yet.</Empty>;
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      const lines = items.filter((i) => vals[i.id] !== undefined && vals[i.id] !== "").map((i) => ({ item: i.id, counted: Number(vals[i.id]) }));
      if (lines.length < items.length) throw new Error("Enter a count for every item, even if it's 0.");
      const gaps = await rpc("submit_stock_count", { p_lines: lines });
      setVals({});
      if (gaps > 0) throw new Error("Submitted. Some items don't match, and the owner has been told.");
    }, "Submitted. Everything matches.");
  };
  return <form className="card" onSubmit={submit}>
    <h2 className="nomt">Stock count</h2>
    <p className="muted small">Count what's on the shelf and enter it. The owner is told if it doesn't match what the system expects.</p>
    {items.map((i) => <div key={i.id}><label className="f">{i.name} ({i.unit})</label>
      <input inputMode="decimal" value={vals[i.id] ?? ""} onChange={(e) => setVals({ ...vals, [i.id]: e.target.value })} /></div>)}
    <button className="primary wide mt" disabled={busy}>Submit count</button>
  </form>;
}
