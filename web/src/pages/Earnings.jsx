import { rpc } from "../supabase";
import { useApp, useLoad, Empty } from "../ui";
import { ksh } from "../util";

export default function Earnings() {
  const { me, tick, settings } = useApp();
  const [rows, , err] = useLoad(() => rpc("commission_balances"), [tick]);
  if (err) return <Empty>{err}</Empty>;
  if (!rows) return <p className="muted">Loading…</p>;
  const r = rows.find((x) => x.staff_id === me.id) || { cars_today: 0, earned_today: 0, owed: 0 };
  return <>
    <h2>My pay</h2>
    <div className="stats">
      <div className="stat"><span className="muted">Cars today</span><b>{r.cars_today}</b></div>
      <div className="stat"><span className="muted">Earned today</span><b>{ksh(r.earned_today)}</b></div>
      <div className="stat wide2"><span className="muted">Not yet paid to you</span><b>{ksh(r.owed)}</b></div>
    </div>
    <p className="muted small">Commission is {Number(settings.commission_pct)}% of each paid car, shared between the washers on it.</p>
  </>;
}
