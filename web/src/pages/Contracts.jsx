import { useEffect, useState } from "react";
import { db, rpc, errText } from "../supabase";
import { useAction, useLoad, useApp, Badge, Empty } from "../ui";
import { shrink } from "../photo";

const TONE = { high: ["Serious", "bad"], medium: ["Worth raising", "warn"], low: ["Minor", ""] };
const MB = 1024 * 1024;
const fmt = (d) => new Date(d + "T00:00:00").toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric" });
const daysLeft = (d) => { const t = new Date(); t.setHours(0, 0, 0, 0); return Math.round((new Date(d + "T00:00:00") - t) / 86400000); };
const inDays = (n) => (n === 0 ? "today" : n === 1 ? "tomorrow" : n === -1 ? "yesterday" : n < 0 ? `${-n} days ago` : `in ${n} days`);
// A reading that has run this long has stopped without saying so.
const stuck = (c) => c.status === "reading" && Date.now() - (Date.parse(c.read_started_at) || 0) > 7 * 60000;

async function startReading(id) {
  const { error } = await db.functions.invoke("read-contract", { body: { contract_id: id } });
  if (error) {
    let msg = errText(error);
    try { msg = (await error.context.json()).error || msg; } catch { /* keep the general message */ }
    throw new Error(msg);
  }
}

async function upload(files) {
  const pdfs = files.filter((f) => f.type === "application/pdf");
  if (pdfs.length + files.filter((f) => f.type.startsWith("image/")).length < files.length) throw new Error("Add a PDF or photos. Save a Word document as a PDF first.");
  if (pdfs.length && files.length > 1) throw new Error("Add one PDF, or photos of the pages, not both.");
  if (files.length > 20) throw new Error("Add up to 20 photos, or use a PDF.");
  if (pdfs[0]?.size > 10 * MB) throw new Error("That PDF is over 10 MB. Save a smaller copy.");
  const folder = crypto.randomUUID();
  const paths = [];
  for (const [i, f] of files.entries()) {
    const pdf = f.type === "application/pdf";
    const blob = pdf ? f : await shrink(f, { max: 1800, stamp: false });
    const path = `${folder}/${String(i + 1).padStart(2, "0")}.${pdf ? "pdf" : "jpg"}`;
    const { error } = await db.storage.from("contracts").upload(path, blob, { contentType: pdf ? "application/pdf" : "image/jpeg", upsert: false });
    if (error) throw new Error("The file didn't upload. Check the signal and try again.");
    paths.push(path);
  }
  return paths;
}

function DateBadge({ c }) {
  if (c.status !== "done") return null;
  if (!c.end_date) return <Badge>No end date</Badge>;
  const n = daysLeft(c.end_date);
  return <Badge tone={n < 0 || n <= 30 ? "bad" : n <= 90 ? "warn" : "ok"}>{n < 0 ? "Ended " : c.auto_renews ? "Renews " : "Ends "}{inDays(n)}</Badge>;
}

function DatesForm({ c, onDone }) {
  const [f, setF] = useState({ title: c.title, end: c.end_date || "", count: c.notice_count ? String(c.notice_count) : "", unit: c.notice_unit || "days" });
  const [busy, run] = useAction();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return <form className="inset" onSubmit={(e) => { e.preventDefault(); run(async () => {
      await rpc("save_contract_dates", { p_id: c.id, p_title: f.title, p_end: f.end || null, p_notice_count: f.count ? Number(f.count) : null, p_notice_unit: f.count ? f.unit : null });
      onDone();
    }, "Saved. Reminders will follow these dates."); }}>
    <label className="f">Name</label><input value={f.title} maxLength={80} onChange={set("title")} />
    <label className="f">End date</label><input type="date" value={f.end} onChange={set("end")} />
    <label className="f">Notice you must give before the end (leave empty if none)</label>
    <div className="row"><input className="grow" inputMode="numeric" value={f.count} onChange={(e) => setF({ ...f, count: e.target.value.replace(/\D/g, "") })} />
      <select className="grow" value={f.unit} onChange={set("unit")}><option value="days">days</option><option value="weeks">weeks</option><option value="months">months</option></select></div>
    <div className="row mt"><button className="primary" disabled={busy}>Save</button><button type="button" onClick={onDone}>Back</button></div>
  </form>;
}

function Detail({ c, load, back }) {
  const [edit, setEdit] = useState(false);
  const [busy, run] = useAction();
  const [links] = useLoad(async () => {
    const { data, error } = await db.storage.from("contracts").createSignedUrls(c.file_paths, 3600);
    if (error) throw error; return data;
  }, [c.id]);
  const r = c.report;
  const reading = c.status === "reading" && !stuck(c);
  return <>
    <button className="small" onClick={back}>← All contracts</button>
    <h2>{c.title}</h2>
    {reading && <div className="card">Reading the contract. This usually takes a minute or two, and you can leave this page.</div>}
    {(c.status === "failed" || stuck(c)) && <div className="card">
      <div className="err">{c.error || "Reading stopped before it finished."}</div>
      <button className="primary small mt" disabled={busy} onClick={() => run(async () => { await startReading(c.id); load(); })}>Try again</button>
    </div>}

    <div className="card">
      <div className="row between"><b>Dates</b><DateBadge c={c} /></div>
      {edit ? <DatesForm c={c} onDone={() => { setEdit(false); load(); }} /> : <>
        <div className="line">{c.auto_renews ? "Renews by itself on" : "Ends"}: <b>{c.end_date ? fmt(c.end_date) : "not set"}</b></div>
        <div className="line">Last day to give notice: <b>{c.notice_by ? `${fmt(c.notice_by)} (${inDays(daysLeft(c.notice_by))})` : "not set"}</b>
          {c.notice_count ? <span className="muted small"> · {c.notice_count} {c.notice_unit} before the end</span> : null}</div>
        {r && <p className="muted small">{r.end_date_basis}</p>}
        {c.end_date ? <p className="muted small">You'll be told 90, 60, 30, 14, 7 and 1 days before each date, and on the day.</p>
          : <p className="muted small">There are no reminders until an end date is set.</p>}
        {!c.dates_confirmed && c.end_date && <p><Badge tone="warn">Check these dates against the contract</Badge></p>}
        <div className="row mt">
          {!c.dates_confirmed && c.end_date && <button className="primary small" disabled={busy} onClick={() => run(async () => {
            await rpc("save_contract_dates", { p_id: c.id, p_title: c.title, p_end: c.end_date, p_notice_count: c.notice_count, p_notice_unit: c.notice_unit }); load();
          }, "Dates confirmed.")}>Dates are right</button>}
          <button className="small" disabled={reading} onClick={() => setEdit(true)}>{c.end_date ? "Change" : "Set dates"}</button>
        </div></>}
    </div>

    {r && <>
      <div className="card"><b>In short</b><div className="mt-s">{r.summary}</div>
        {c.counterparty && <p className="muted small">With: {c.counterparty}</p>}
        <b>Renewing and leaving</b><div className="mt-s">{r.renewal_and_exit}</div></div>
      <h2>Loopholes and risks</h2>
      {!r.findings.length && <Empty>Nothing stood out. That isn't a guarantee, so read it yourself before signing.</Empty>}
      {r.findings.map((f, i) => <div className="card" key={i}>
        <div className="row between"><Badge tone={TONE[f.severity][1]}>{TONE[f.severity][0]}</Badge>{f.clause && <span className="muted small">{f.clause}</span>}</div>
        <div className="mt-s"><b>{f.title}</b></div>
        {f.quote && <blockquote className="quote">{f.quote}</blockquote>}
        <div className="mt-s">{f.risk}</div>
        <div className="mt-s"><b>What to do:</b> {f.suggestion}</div>
      </div>)}
      <p className="muted small">This is an AI reading, not legal advice. It can miss things or misread them. For a big commitment, show these points to an advocate.</p>
    </>}

    <div className="card"><b>Original</b>
      <div className="row mt">{links?.map((l, i) => <a key={l.path} href={l.signedUrl} target="_blank" rel="noreferrer">{links.length > 1 ? `Page ${i + 1}` : "Open the file"}</a>)}</div>
    </div>
    <button className="small" disabled={busy} onClick={() => run(async () => { await rpc("archive_contract", { p_id: c.id, p_archived: !c.archived_at }); load(); back(); },
      c.archived_at ? "Reminders are back on." : "Archived. No more reminders for it.")}>{c.archived_at ? "Move out of the archive" : "Archive (stops reminders)"}</button>
  </>;
}

export default function Contracts() {
  const { tick } = useApp();
  const [rows, load, err] = useLoad(async () => {
    const { data, error } = await db.from("contracts").select("*").order("end_date", { ascending: true, nullsFirst: false });
    if (error) throw error; return data;
  }, [tick]);
  const [open, setOpen] = useState(null);
  const [busy, run] = useAction();
  const reading = rows?.some((c) => c.status === "reading" && !stuck(c));
  useEffect(() => { if (!reading) return; const t = setInterval(load, 4000); return () => clearInterval(t); }, [reading, load]);

  const add = (e) => {
    const files = [...e.target.files];
    e.target.value = "";
    if (!files.length) return;
    run(async () => {
      const paths = await upload(files);
      const id = await rpc("add_contract", { p_title: files.length === 1 ? files[0].name.replace(/\.[^.]+$/, "") : "New contract", p_paths: paths });
      setOpen(id);
      try { await startReading(id); } finally { await load(); }
    });
  };

  if (err) return <Empty>{err}</Empty>;
  if (!rows) return <p className="muted">Loading…</p>;
  const current = rows.find((c) => c.id === open);
  if (current) return <Detail key={current.id} c={current} load={load} back={() => setOpen(null)} />;
  const item = (c) => <button className="card pickcard" key={c.id} onClick={() => { setOpen(c.id); window.scrollTo(0, 0); }}>
    <span className="row between"><b>{c.title}</b>{c.status === "done" ? <DateBadge c={c} /> : <Badge tone={c.status === "failed" || stuck(c) ? "bad" : ""}>{c.status === "failed" || stuck(c) ? "Not read" : "Reading…"}</Badge>}</span>
    {c.counterparty && <span className="muted small">{c.counterparty}</span>}
    {c.report && <span className="muted small"> · Risks: {c.report.findings.length}, serious: {c.report.findings.filter((f) => f.severity === "high").length}</span>}
  </button>;
  const active = rows.filter((c) => !c.archived_at), old = rows.filter((c) => c.archived_at);
  return <>
    <h2>Contracts</h2>
    <label className="camera">
      <input type="file" accept="application/pdf,image/*" multiple disabled={busy} onChange={add} />
      {busy ? "Uploading…" : "Add a contract (PDF or photos)"}
    </label>
    <p className="muted small">The file is sent to Claude, an AI service made by Anthropic, to be read. Only you can see contracts in this app.</p>
    {!active.length && <Empty>No contracts yet. Add your lease, supplier or staff agreements to see their risks and get reminders before they end.</Empty>}
    {active.map(item)}
    {old.length > 0 && <details className="mt"><summary>Archived ({old.length})</summary>{old.map(item)}</details>}
  </>;
}
