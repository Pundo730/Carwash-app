// Receives M-Pesa payments from Safaricom (Daraja C2B) and stores them, so the cashier
// can pick the payment for a car instead of typing the amount.
//   POST /mpesa?token=SECRET&type=validation    Safaricom asks whether to accept a payment
//   POST /mpesa?token=SECRET&type=confirmation  Safaricom reports a completed payment
//   POST /mpesa?token=SECRET&type=register      One-off: tells Safaricom where to send payments
import { adminClient, json, safeEqual } from "../_shared/util.ts";

const TOKEN = Deno.env.get("MPESA_CALLBACK_TOKEN") ?? "";
const ENV = Deno.env.get("MPESA_ENV") ?? "sandbox"; // "sandbox" or "production"
const BASE = ENV === "production" ? "https://api.safaricom.co.ke" : "https://sandbox.safaricom.co.ke";

async function darajaToken() {
  const key = Deno.env.get("MPESA_CONSUMER_KEY")!;
  const secret = Deno.env.get("MPESA_CONSUMER_SECRET")!;
  const res = await fetch(`${BASE}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: "Basic " + btoa(`${key}:${secret}`) },
  });
  if (!res.ok) throw new Error(`Daraja sign-in failed: HTTP ${res.status}`);
  return (await res.json()).access_token as string;
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const token = url.searchParams.get("token") ?? "";
  if (!TOKEN || !safeEqual(token, TOKEN)) return json({ ResultCode: 1, ResultDesc: "Rejected" }, 401);
  const type = url.searchParams.get("type");

  if (type === "validation") {
    // Accept every payment. The cashier ties it to a car in the app.
    return json({ ResultCode: 0, ResultDesc: "Accepted" });
  }

  if (type === "confirmation") {
    const body = await req.json().catch(() => null);
    if (!body?.TransID) return json({ ResultCode: 1, ResultDesc: "Missing TransID" }, 400);
    const { error } = await adminClient().rpc("record_mpesa", { p: body });
    if (error) console.error("record_mpesa failed", error.message);
    return json({ ResultCode: 0, ResultDesc: "Accepted" });
  }

  if (type === "register") {
    const shortcode = Deno.env.get("MPESA_SHORTCODE")!;
    const self = `${Deno.env.get("SUPABASE_URL")}/functions/v1/mpesa?token=${encodeURIComponent(TOKEN)}`;
    const res = await fetch(`${BASE}/mpesa/c2b/v2/registerurl`, {
      method: "POST",
      headers: { Authorization: `Bearer ${await darajaToken()}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        ShortCode: shortcode,
        ResponseType: "Completed",
        ConfirmationURL: `${self}&type=confirmation`,
        ValidationURL: `${self}&type=validation`,
      }),
    });
    return json({ status: res.status, safaricom: await res.json().catch(() => null) });
  }

  return json({ error: "unknown type" }, 400);
});
