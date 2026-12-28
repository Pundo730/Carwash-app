import { useEffect, useState } from "react";
import { db, rpc, normPhone } from "../supabase";
import { useApp, useAction, Badge } from "../ui";
import { CameraInput, uploadPhoto } from "../photo";
import { ksh, first } from "../util";

export default function NewCar() {
  const { types, services, prices, staff, go, me, reload } = useApp();
  const activeTypes = types.filter((t) => t.active);
  const activeSvcs = services.filter((s) => s.active);
  const washers = staff.filter((s) => s.active && (s.role === "washer" || s.role === "supervisor"));
  const [f, setF] = useState({ plate: "", name: "", phone: "", type: activeTypes[0]?.id, service: activeSvcs[0]?.id, key: "", disc: "", why: "" });
  const [workers, setWorkers] = useState(me.role === "washer" ? [me.id] : []);
  const [photo, setPhoto] = useState(null);
  const [known, setKnown] = useState(null);
  const [busy, run] = useAction();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  // Fill in a returning client's details from the plate.
  useEffect(() => {
    const plate = f.plate.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (plate.length < 5) { setKnown(null); return; }
    const t = setTimeout(async () => {
      const { data } = await db.from("customers").select("*").eq("plate", plate).maybeSingle();
      setKnown(data);
      if (data) setF((x) => ({ ...x, name: data.name, phone: data.phone, type: data.vehicle_type_id || x.type }));
    }, 350);
    return () => clearTimeout(t);
  }, [f.plate]);

  const price = prices[`${f.service}:${f.type}`];
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      if (!photo) throw new Error("Take the arrival photo first.");
      if (!normPhone(f.phone)) throw new Error("Enter a valid phone number, like 0712 345 678.");
      if (!workers.length) throw new Error("Pick at least one washer.");
      if (price === undefined) throw new Error("There's no price for this service and car type yet.");
      const path = await uploadPhoto(photo, "in");
      await rpc("create_job", {
        p_plate: f.plate, p_name: f.name, p_phone: f.phone, p_vehicle_type_id: Number(f.type), p_service_id: Number(f.service),
        p_workers: workers, p_key: f.key, p_photo_in: path,
        p_discount: f.disc ? Number(f.disc) : null, p_discount_reason: f.why || null,
      });
      reload(); go("bay");
    }, "Saved. The customer has been texted.");
  };

  return <form className="card" onSubmit={submit} autoComplete="off">
    <h2 className="nomt">New car</h2>
    <label className="f">Number plate</label>
    <input value={f.plate} onChange={set("plate")} placeholder="e.g. KDA 123A" required style={{ textTransform: "uppercase" }} />
    {known && <div className="mt"><Badge tone="ok">Returning client · {known.visits} visits</Badge></div>}
    <label className="f">Owner's name</label><input value={f.name} onChange={set("name")} required />
    <label className="f">Phone (for text messages)</label><input value={f.phone} onChange={set("phone")} inputMode="tel" placeholder="07xx xxx xxx" required />
    <label className="f">Car type</label>
    <select value={f.type} onChange={set("type")}>{activeTypes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
    <label className="f">Service</label>
    <select value={f.service} onChange={set("service")}>{activeSvcs.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
    <p className="price">{price === undefined ? "No price set for this car type." : <>Price: <b>{ksh(price)}</b></>}</p>
    <label className="f">Washers on this car</label>
    <div className="chips">{washers.map((w) => <label key={w.id}>
      <input type="checkbox" checked={workers.includes(w.id)} onChange={(e) => setWorkers(e.target.checked ? [...workers, w.id] : workers.filter((x) => x !== w.id))} />
      {first(w.full_name)}</label>)}</div>
    <label className="f">Where the keys are</label><input value={f.key} onChange={set("key")} placeholder="e.g. Hook 4" />
    <div className="mt"><CameraInput label={photo ? "Arrival photo taken" : "Take arrival photo"} done={!!photo} onFile={setPhoto} /></div>
    <details className="mt"><summary>Ask the owner for a discount</summary>
      <label className="f">Amount off (KSh)</label><input value={f.disc} onChange={set("disc")} inputMode="numeric" />
      <label className="f">Reason</label><input value={f.why} onChange={set("why")} />
      <p className="muted small">The discount only applies once the owner approves it.</p>
    </details>
    <button className="primary wide mt" disabled={busy}>{busy ? "Saving…" : "Save and text the customer"}</button>
  </form>;
}
