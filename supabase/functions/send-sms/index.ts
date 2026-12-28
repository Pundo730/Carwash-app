// Sends queued text messages through Africa's Talking.
// Runs when a Database Webhook fires on new rows in the outbox table, and can also be
// called on a schedule to retry anything that failed.
import { adminClient, json, safeEqual } from "../_shared/util.ts";

const AT_USERNAME = Deno.env.get("AT_USERNAME") ?? "sandbox";
const AT_API_KEY = Deno.env.get("AT_API_KEY") ?? "";
const AT_SENDER_ID = Deno.env.get("AT_SENDER_ID") ?? ""; // optional, once registered with the networks
const WEBHOOK_SECRET = Deno.env.get("OUTBOX_WEBHOOK_SECRET") ?? "";
const AT_URL = AT_USERNAME === "sandbox"
  ? "https://api.sandbox.africastalking.com/version1/messaging"
  : "https://api.africastalking.com/version1/messaging";

Deno.serve(async (req) => {
  const given = req.headers.get("x-webhook-secret") ?? "";
  if (!WEBHOOK_SECRET || !safeEqual(given, WEBHOOK_SECRET)) return json({ error: "not allowed" }, 401);
  if (!AT_API_KEY) return json({ error: "AT_API_KEY is not set" }, 500);

  const db = adminClient();
  // Take up to 20 waiting messages, including failed ones that have been tried fewer than 3 times.
  const { data: rows, error } = await db
    .from("outbox")
    .select("id, to_phone, body, attempts, status")
    .eq("channel", "sms")
    .or("status.eq.queued,and(status.eq.failed,attempts.lt.3)")
    .order("created_at", { ascending: true })
    .limit(20);
  if (error) return json({ error: error.message }, 500);

  let sent = 0, failed = 0;
  for (const m of rows ?? []) {
    // Claim the row so two runs never send the same message twice.
    const { data: claimed } = await db
      .from("outbox")
      .update({ status: "sending", attempts: m.attempts + 1 })
      .eq("id", m.id)
      .eq("status", m.status)
      .select("id");
    if (!claimed?.length) continue;

    try {
      const form = new URLSearchParams({ username: AT_USERNAME, to: m.to_phone, message: m.body });
      if (AT_SENDER_ID) form.set("from", AT_SENDER_ID);
      const res = await fetch(AT_URL, {
        method: "POST",
        headers: { apiKey: AT_API_KEY, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
        body: form,
      });
      const out = await res.json().catch(() => ({}));
      const r = out?.SMSMessageData?.Recipients?.[0];
      if (res.ok && r && (r.statusCode === 100 || r.statusCode === 101 || r.statusCode === 102)) {
        await db.from("outbox").update({ status: "sent", sent_at: new Date().toISOString(), provider_ref: r.messageId, error: null }).eq("id", m.id);
        sent++;
      } else {
        const why = r?.status ?? out?.SMSMessageData?.Message ?? `HTTP ${res.status}`;
        await db.from("outbox").update({ status: "failed", error: String(why).slice(0, 300) }).eq("id", m.id);
        failed++;
      }
    } catch (e) {
      await db.from("outbox").update({ status: "failed", error: String(e).slice(0, 300) }).eq("id", m.id);
      failed++;
    }
  }
  return json({ sent, failed });
});
