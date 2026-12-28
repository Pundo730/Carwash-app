import { useState } from "react";
import { rpc } from "../supabase";
import { useApp, useAction } from "../ui";

export default function Settings() {
  const { settings, reload } = useApp();
  const [s, setS] = useState({ ...settings, commission_pct: String(Number(settings.commission_pct)), owner_alert_phone: settings.owner_alert_phone || "" });
  const [busy, run] = useAction();
  const set = (k) => (e) => setS({ ...s, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const save = (e) => {
    e.preventDefault();
    run(async () => {
      const pct = Number(s.commission_pct);
      if (!(pct >= 0 && pct <= 100)) throw new Error("Commission must be between 0 and 100%.");
      await rpc("save_settings", { p: {
        business_name: s.business_name, commission_pct: pct, owner_alert_phone: s.owner_alert_phone,
        owner_sms_per_car: s.owner_sms_per_car, owner_daily_summary: s.owner_daily_summary, customer_sms: s.customer_sms,
        mpesa_auto: s.mpesa_auto, open_hour: Number(s.open_hour), close_hour: Number(s.close_hour),
      } });
      reload();
    }, "Settings saved.");
  };
  return <form className="card" onSubmit={save}>
    <h2 className="nomt">Settings</h2>
    <label className="f">Business name (used in customer messages)</label><input value={s.business_name} onChange={set("business_name")} />
    <label className="f">Washer commission (% of each paid car)</label><input inputMode="decimal" value={s.commission_pct} onChange={set("commission_pct")} />
    <p className="muted small">A new rate applies to cars paid from now on. Cars already paid keep the rate they were paid at.</p>
    <label className="f">Your phone for alerts</label><input inputMode="tel" value={s.owner_alert_phone} onChange={set("owner_alert_phone")} placeholder="07xx xxx xxx" />
    <label className="row mt"><input type="checkbox" checked={s.owner_sms_per_car} onChange={set("owner_sms_per_car")} /> Text me for every car washed</label>
    <label className="row mt"><input type="checkbox" checked={s.owner_daily_summary} onChange={set("owner_daily_summary")} /> Text me a summary every evening</label>
    <label className="row mt"><input type="checkbox" checked={s.customer_sms} onChange={set("customer_sms")} /> Text customers when their car is received, ready and paid</label>
    <label className="row mt"><input type="checkbox" checked={s.mpesa_auto} onChange={set("mpesa_auto")} /> M-Pesa is linked, so only accept codes that reached the till</label>
    <p className="muted small">Switch this on only after the M-Pesa link in the setup guide is working.</p>
    <div className="grid3">
      <label className="muted small">Opens at (hour)<input inputMode="numeric" value={s.open_hour} onChange={set("open_hour")} /></label>
      <label className="muted small">Closes at (hour)<input inputMode="numeric" value={s.close_hour} onChange={set("close_hour")} /></label>
    </div>
    <p className="muted small">Cars logged outside these hours send you a warning.</p>
    <button className="primary wide mt" disabled={busy}>Save settings</button>
  </form>;
}
