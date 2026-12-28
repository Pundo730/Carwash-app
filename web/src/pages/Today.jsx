import { rpc } from "../supabase";
import { useApp, useLoad, Empty } from "../ui";
import { ksh, num, first } from "../util";

export default function Today() {
  const { tick, settings, me, go } = useApp();
  const [s, , err] = useLoad(() => rpc("day_summary", { p_day: null }), [tick]);
  const [com] = useLoad(() => rpc("commission_balances"), [tick]);
  if (err) return <Empty>{err}</Empty>;
  if (!s) return <p className="muted">Loading…</p>;
  const workers = (com || []).filter((c) => c.active && (Number(c.earned_today) > 0 || c.role === "washer"));
  return <>
    <h2>Today</h2>
    <div className="stats">
      <div className="stat"><span className="muted">Cars washed</span><b>{s.cars}</b></div>
      <div className="stat"><span className="muted">Takings</span><b>{ksh(s.takings)}</b></div>
      <div className="stat"><span className="muted">Cash</span><b>{ksh(s.cash)}</b></div>
      <div className="stat"><span className="muted">M-Pesa</span><b>{ksh(s.mpesa)}</b></div>
      <div className="stat"><span className="muted">Still in the bay</span><b>{s.open}</b></div>
      <div className="stat"><span className="muted">Commission</span><b>{ksh(s.commission)}</b></div>
    </div>
    {(s.cancelled > 0 || Number(s.discounts) > 0) && <p className="muted small">Cancelled today: {s.cancelled} · Discounts given: {ksh(s.discounts)}</p>}
    <h3>Washers at {Number(settings.commission_pct)}%</h3>
    <div className="card"><table><thead><tr><th>Washer</th><th>Cars</th><th>Today</th><th>Owed</th></tr></thead><tbody>
      {workers.map((w) => <tr key={w.staff_id}><td>{first(w.full_name)}</td><td>{w.cars_today}</td><td>{ksh(w.earned_today)}</td><td>{ksh(w.owed)}</td></tr>)}
    </tbody></table>
    {me.role === "owner" && <div className="row mt"><button className="small" onClick={() => go("staff")}>Record a payout</button></div>}</div>
    <h3>Stock used today</h3>
    <div className="card">{s.stock_used.length ? <table><tbody>{s.stock_used.map((u) => <tr key={u.name}><td>{u.name}</td><td>{num(u.qty)} {u.unit}</td></tr>)}</tbody></table>
      : <span className="muted small">None yet. Stock is counted as used when a car is marked ready.</span>}</div>
  </>;
}
