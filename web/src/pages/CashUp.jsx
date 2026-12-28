import { useState } from "react";
import { rpc } from "../supabase";
import { useAction } from "../ui";

export default function CashUp() {
  const [cash, setCash] = useState("");
  const [busy, run] = useAction();
  return <form className="card" onSubmit={(e) => { e.preventDefault(); run(async () => {
      if (cash === "" || isNaN(Number(cash))) throw new Error("Enter the cash you counted.");
      await rpc("submit_cashup", { p_counted: Number(cash) }); setCash("");
    }, "Cash-up sent to the owner."); }}>
    <h2 className="nomt">End of day cash-up</h2>
    <p className="muted small">Count all the cash in the till and enter the total. The owner sees whether it matches today's cash payments.</p>
    <label className="f">Cash counted (KSh)</label>
    <input inputMode="numeric" value={cash} onChange={(e) => setCash(e.target.value.replace(/[^\d.]/g, ""))} />
    <button className="primary wide mt" disabled={busy}>Submit cash-up</button>
  </form>;
}
