import { useCallback, useEffect, useState } from "react";
import { db, configured, errText } from "./supabase";
import { AppCtx } from "./ui";
import Login from "./pages/Login";
import Bay from "./pages/Bay";
import NewCar from "./pages/NewCar";
import StockCount from "./pages/StockCount";
import CashUp from "./pages/CashUp";
import Earnings from "./pages/Earnings";
import Today from "./pages/Today";
import Alerts from "./pages/Alerts";
import Prices from "./pages/Prices";
import Stock from "./pages/Stock";
import Clients from "./pages/Clients";
import Staff from "./pages/Staff";
import Settings from "./pages/Settings";
import Contracts from "./pages/Contracts";

const PAGES = {
  bay: ["Cars", Bay], new: ["New car", NewCar], count: ["Stock count", StockCount], cash: ["Cash-up", CashUp],
  earn: ["My pay", Earnings], today: ["Today", Today], alerts: ["Alerts", Alerts], prices: ["Prices", Prices],
  stock: ["Stock", Stock], clients: ["Clients", Clients], staff: ["Staff", Staff], settings: ["Settings", Settings],
  contracts: ["Contracts", Contracts],
};
// Bottom bar first, then the rest under More.
const MENUS = {
  washer: [["bay", "new", "earn"], []],
  cashier: [["bay", "new", "cash", "count"], ["earn"]],
  supervisor: [["bay", "new", "today", "alerts"], ["stock", "cash", "count", "earn"]],
  owner: [["today", "bay", "alerts", "stock"], ["new", "prices", "clients", "staff", "contracts", "settings", "cash", "count"]],
};

export default function App() {
  const [session, setSession] = useState(undefined);
  const [ctx, setCtx] = useState(null);
  const [loadErr, setLoadErr] = useState("");
  const [tab, setTab] = useState(null);
  const [more, setMore] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!configured) return;
    db.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = db.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  const loadCtx = useCallback(async () => {
    if (!session) { setCtx(null); return; }
    try {
      const uid = session.user.id;
      const [me, settings, types, services, prices, staff, unseen] = await Promise.all([
        db.from("staff").select("*").eq("id", uid).maybeSingle(),
        db.from("settings").select("*").eq("id", 1).maybeSingle(),
        db.from("vehicle_types").select("*").order("sort"),
        db.from("services").select("*").order("sort"),
        db.from("service_prices").select("*"),
        db.from("staff").select("id, full_name, role, active, phone").order("full_name"),
        db.from("alerts").select("id", { count: "exact", head: true }).eq("seen", false),
      ]);
      const err = [me, settings, types, services, prices, staff].find((r) => r.error)?.error;
      if (err) throw err;
      if (!me.data || !me.data.active) { setLoadErr("This login isn't an active staff account. Ask the owner."); setCtx(null); return; }
      const priceMap = {};
      for (const p of prices.data) priceMap[`${p.service_id}:${p.vehicle_type_id}`] = Number(p.price);
      setCtx({
        me: me.data, settings: settings.data, types: types.data, services: services.data, prices: priceMap,
        staff: staff.data, unseen: unseen.count || 0, reload: () => setTick((t) => t + 1),
      });
      setLoadErr("");
    } catch (e) { setLoadErr(errText(e)); }
  }, [session]);

  useEffect(() => { loadCtx(); }, [loadCtx, tick]);

  // Live updates: refresh when a car or alert changes on any phone.
  useEffect(() => {
    if (!session) return;
    const ch = db.channel("live")
      .on("postgres_changes", { event: "*", schema: "public", table: "jobs" }, () => setTick((t) => t + 1))
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "alerts" }, () => setTick((t) => t + 1))
      .subscribe();
    return () => { db.removeChannel(ch); };
  }, [session]);

  if (!configured) return <main><div className="card"><b>Setup needed.</b> Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, as the setup guide explains.</div></main>;
  if (session === undefined) return <main><p className="muted">Loading…</p></main>;
  if (!session) return <Login />;
  if (!ctx) return <main>
    <div className="card">{loadErr || "Loading…"}</div>
    {loadErr && <div className="row"><button onClick={loadCtx}>Try again</button><button onClick={() => db.auth.signOut()}>Sign out</button></div>}
  </main>;

  const [bar, extra] = MENUS[ctx.me.role];
  const current = tab && (bar.includes(tab) || extra.includes(tab)) ? tab : bar[0];
  const Page = PAGES[current][1];
  const go = (k) => { setTab(k); setMore(false); window.scrollTo(0, 0); };

  return (
    <AppCtx.Provider value={{ ...ctx, tick, go }}>
      <header className="top">
        <div className="top-in">
          <div><div className="brand">{ctx.settings.business_name}</div><div className="muted small">{ctx.me.full_name} · {ctx.me.role}</div></div>
          <button className="small" onClick={() => db.auth.signOut()}>Sign out</button>
        </div>
      </header>
      <main><Page key={current} /></main>
      {more && <div className="sheet" onClick={() => setMore(false)}>
        <div className="sheet-in" onClick={(e) => e.stopPropagation()}>
          {extra.map((k) => <button key={k} className="sheet-item" onClick={() => go(k)}>{PAGES[k][0]}</button>)}
        </div>
      </div>}
      <nav><div className="nav-in">
        {bar.map((k) => <button key={k} className={k === current ? "on" : ""} onClick={() => go(k)}>
          {PAGES[k][0]}{k === "alerts" && ctx.unseen ? <span className="dot">{ctx.unseen > 99 ? "99+" : ctx.unseen}</span> : null}
        </button>)}
        {extra.length > 0 && <button className={extra.includes(current) ? "on" : ""} onClick={() => setMore(!more)}>More</button>}
      </div></nav>
    </AppCtx.Provider>
  );
}
