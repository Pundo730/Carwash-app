import { useState } from "react";
import { db } from "../supabase";
import { useApp, useLoad, Badge, Empty } from "../ui";
import { ksh, day } from "../util";

export default function Clients() {
  const { tick, types } = useApp();
  const [q, setQ] = useState("");
  const [only, setOnly] = useState(true);
  const [rows, , err] = useLoad(async () => {
    const { data, error } = await db.from("customers").select("*").order("visits", { ascending: false }).limit(500);
    if (error) throw error; return data;
  }, [tick]);
  if (err) return <Empty>{err}</Empty>;
  if (!rows) return <p className="muted">Loading…</p>;
  const s = q.trim().toLowerCase();
  const list = rows.filter((c) => (!only || c.visits >= 2) && (!s || c.name.toLowerCase().includes(s) || c.plate.toLowerCase().includes(s.replace(/\s/g, "")) || c.phone.includes(s)));
  const repeat = rows.filter((c) => c.visits >= 2).length;
  const quiet = (c) => c.last_visit && Date.now() - new Date(c.last_visit) > 30 * 864e5;
  return <>
    <h2>Clients</h2>
    <p className="muted small">{rows.length} clients, {repeat} of them repeat clients (2 or more paid visits).</p>
    <input placeholder="Search by name, plate or phone" value={q} onChange={(e) => setQ(e.target.value)} />
    <label className="row mt small"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> Repeat clients only</label>
    {!list.length && <Empty>No clients match.</Empty>}
    {list.map((c) => <div className="card" key={c.id}>
      <div className="row between"><b>{c.name}</b>{c.visits >= 2 ? <Badge tone="ok">{c.visits} visits</Badge> : <Badge>{c.visits} visit{c.visits === 1 ? "" : "s"}</Badge>}</div>
      <div className="muted small">{c.plate_display} · {types.find((t) => t.id === c.vehicle_type_id)?.name || ""} · <a href={`tel:${c.phone}`}>{c.phone}</a></div>
      <div className="muted small">Spent {ksh(c.total_spent)}{c.last_visit ? ` · Last visit ${day(c.last_visit)}` : ""} {quiet(c) && c.visits >= 2 ? <Badge tone="warn">Not seen for 30+ days</Badge> : null}</div>
    </div>)}
  </>;
}
