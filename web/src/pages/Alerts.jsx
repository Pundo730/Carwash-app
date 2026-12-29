import { useEffect } from "react";
import { db, rpc } from "../supabase";
import { useApp, useAction, useLoad, Badge, Empty } from "../ui";
import { day, time } from "../util";

const KIND = { car: ["Car washed", "ok"], approval: ["Needs you", "warn"], warning: ["Warning", "bad"], stock: ["Stock", "warn"],
  cancel: ["Cancelled", "bad"], price: ["Change", ""], payment: ["M-Pesa", "ok"], staff: ["Staff", ""], info: ["Info", ""], cash: ["Cash-up", ""], contract: ["Contract", "warn"] };

export default function Alerts() {
  const { tick, me, reload } = useApp();
  const [rows, load, err] = useLoad(async () => {
    const { data, error } = await db.from("alerts").select("*").order("created_at", { ascending: false }).limit(150);
    if (error) throw error; return data;
  }, [tick]);
  const [pending, loadPending] = useLoad(async () => {
    const { data, error } = await db.from("jobs").select("id, plate, price, list_price, discount_amount, discount_reason, created_by")
      .eq("discount_status", "pending");
    if (error) throw error; return data;
  }, [tick]);
  const [busy, run] = useAction();
  useEffect(() => { if (rows?.some((r) => !r.seen)) rpc("mark_alerts_seen").then(reload).catch(() => {}); }, [rows]);
  const decide = (id, ok) => run(async () => { await rpc("decide_discount", { p_job: id, p_approve: ok }); loadPending(); load(); }, ok ? "Discount approved." : "Discount declined.");

  if (err) return <Empty>{err}</Empty>;
  if (!rows) return <p className="muted">Loading…</p>;
  return <>
    {pending?.length > 0 && <><h2>Waiting for you</h2>{pending.map((j) => <div className="card" key={j.id}>
      <b>Discount on {j.plate}</b>
      <div>{"KSh " + Number(j.discount_amount).toLocaleString()} off {"KSh " + Number(j.list_price).toLocaleString()}{j.discount_reason ? ". Reason: " + j.discount_reason : ""}</div>
      {me.role === "owner" ? <div className="row mt"><button className="primary small" disabled={busy} onClick={() => decide(j.id, true)}>Approve</button>
        <button className="danger small" disabled={busy} onClick={() => decide(j.id, false)}>Decline</button></div>
        : <p className="muted small">Only the owner can approve discounts.</p>}
    </div>)}</>}
    <h2>Alerts</h2>
    {!rows.length && <Empty>No alerts yet.</Empty>}
    {rows.map((a) => { const [label, tone] = KIND[a.kind] || [a.kind, ""]; return <div className={"card" + (a.seen ? "" : " unseen")} key={a.id}>
      <div className="row between"><Badge tone={tone}>{label}</Badge><span className="muted small">{day(a.created_at)} {time(a.created_at)}</span></div>
      <div className="mt-s">{a.body}</div></div>; })}
  </>;
}
