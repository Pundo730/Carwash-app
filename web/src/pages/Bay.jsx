import { useState } from "react";
import { db, rpc } from "../supabase";
import { useApp, useAction, useLoad, Empty } from "../ui";
import { CameraInput, uploadPhoto } from "../photo";
import { ksh, time, startOfToday } from "../util";
import JobCard from "./JobCard";

export default function Bay() {
  const { tick, reload } = useApp();
  const [jobs, load, err] = useLoad(async () => {
    const { data, error } = await db.from("jobs").select("*")
      .or(`status.in.(received,ready),created_at.gte.${startOfToday()},paid_at.gte.${startOfToday()}`)
      .order("created_at", { ascending: false }).limit(200);
    if (error) throw error;
    return data;
  }, [tick]);
  const [open, setOpen] = useState(null); // { id, mode: "pay" | "cancel" }

  if (err) return <Empty>{err}</Empty>;
  if (!jobs) return <p className="muted">Loading…</p>;
  const inBay = jobs.filter((j) => j.status === "received" || j.status === "ready");
  const done = jobs.filter((j) => j.status === "paid" || j.status === "cancelled");
  const refresh = () => { setOpen(null); load(); reload(); };

  return <>
    <h2>Cars in the bay</h2>
    {!inBay.length && <Empty>No cars waiting. Tap New car when a client hands over the keys.</Empty>}
    {inBay.map((j) => <JobCard key={j.id} job={j}>
      {j.status === "received" && <ReadyButton job={j} done={refresh} />}
      {j.status === "ready" && open?.id !== j.id && <div className="row mt"><button className="primary" onClick={() => setOpen({ id: j.id, mode: "pay" })}>Take payment</button></div>}
      {open?.id === j.id && open.mode === "pay" && <PayForm job={j} done={refresh} close={() => setOpen(null)} />}
      {open?.id === j.id && open.mode === "cancel" && <CancelForm job={j} done={refresh} close={() => setOpen(null)} />}
      {open?.id !== j.id && <div className="row mt"><button className="danger small" onClick={() => setOpen({ id: j.id, mode: "cancel" })}>Cancel</button></div>}
    </JobCard>)}
    <h2>Finished today</h2>
    {!done.length && <Empty>Nothing finished yet today.</Empty>}
    {done.map((j) => <JobCard key={j.id} job={j} />)}
  </>;
}

function ReadyButton({ job, done }) {
  const [busy, run] = useAction();
  const go = (file) => run(async () => {
    const path = await uploadPhoto(file, "out");
    await rpc("mark_ready", { p_job: job.id, p_photo_out: path });
    done();
  }, "Car marked ready. The customer has been texted.");
  return <div className="mt">
    <CameraInput label={busy ? "Saving…" : "Take finished photo and mark ready"} onFile={go} />
  </div>;
}

function PayForm({ job, done, close }) {
  const { settings } = useApp();
  const [via, setVia] = useState("mpesa");
  const [code, setCode] = useState("");
  const [pick, setPick] = useState(null);
  const [busy, run] = useAction();
  const [mp] = useLoad(() => rpc("unmatched_mpesa"), []);
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      await rpc("record_payment", { p_job: job.id, p_method: via, p_mpesa_tx: via === "mpesa" ? pick : null, p_mpesa_code: via === "mpesa" && !pick ? code : null });
      done();
    }, "Paid. Receipt sent to the customer.");
  };
  const recent = (mp || []).filter((m) => Number(m.amount) >= Number(job.price));
  return <form className="inset" onSubmit={submit}>
    <b>Payment: {ksh(job.price)}</b>
    <div className="seg mt">
      <button type="button" className={via === "mpesa" ? "on" : ""} onClick={() => setVia("mpesa")}>M-Pesa</button>
      <button type="button" className={via === "cash" ? "on" : ""} onClick={() => setVia("cash")}>Cash</button>
    </div>
    {via === "mpesa" && <>
      {recent.length > 0 && <><label className="f">Pick the payment</label>
        {recent.map((m) => <label key={m.id} className="pick">
          <input type="radio" name="mp" checked={pick === m.id} onChange={() => setPick(m.id)} />
          <span><b>{ksh(m.amount)}</b> · {m.first_name || "M-Pesa"} · {time(m.trans_time)} · {m.trans_id}</span>
        </label>)}
        {pick && <button type="button" className="small" onClick={() => setPick(null)}>Type a code instead</button>}
      </>}
      {!pick && <><label className="f">M-Pesa code</label>
        <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="e.g. SLK4H7XQ2P" maxLength={12} />
        {!settings.mpesa_auto && <p className="muted small">Check the code on the customer's M-Pesa message.</p>}
      </>}
    </>}
    <div className="row mt"><button className="primary" disabled={busy}>Confirm payment</button><button type="button" onClick={close}>Back</button></div>
  </form>;
}

function CancelForm({ job, done, close }) {
  const [reason, setReason] = useState("");
  const [busy, run] = useAction();
  return <form className="inset" onSubmit={(e) => { e.preventDefault(); run(async () => { await rpc("cancel_job", { p_job: job.id, p_reason: reason }); done(); }, "Cancelled. The owner has been told."); }}>
    <b>Cancel {job.plate}?</b>
    <p className="muted small">Cars can't be deleted. The owner sees every cancellation and its reason.</p>
    <label className="f">Reason</label><input value={reason} onChange={(e) => setReason(e.target.value)} />
    <div className="row mt"><button className="danger" disabled={busy}>Cancel car</button><button type="button" onClick={close}>Back</button></div>
  </form>;
}
