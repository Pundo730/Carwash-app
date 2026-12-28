// Lets the owner add staff and reset PINs from the app.
// Staff sign in with their phone number and a 6-digit PIN.
import { createClient } from "npm:@supabase/supabase-js@2";
import { adminClient, cors, json } from "../_shared/util.ts";

function normPhone(p: string) {
  const d = (p ?? "").replace(/\D/g, "");
  if (/^0[17]\d{8}$/.test(d)) return "254" + d.slice(1);
  if (/^254[17]\d{8}$/.test(d)) return d;
  if (/^[17]\d{8}$/.test(d)) return "254" + d;
  return null;
}
const loginEmail = (phone254: string) => `${phone254}@staff.carwash.app`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  // Check the caller is the owner, using their own sign-in.
  const auth = req.headers.get("Authorization") ?? "";
  const userDb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const { data: isOwner } = await userDb.rpc("is_owner");
  if (isOwner !== true) return json({ error: "Only the owner can manage staff." }, 403);

  const body = await req.json().catch(() => ({}));
  const db = adminClient();

  if (body.action === "add") {
    const phone = normPhone(body.phone);
    const name = String(body.full_name ?? "").trim();
    const role = String(body.role ?? "");
    const pin = String(body.pin ?? "");
    if (!phone) return json({ error: "Enter a valid Kenyan phone number." }, 400);
    if (name.length < 2) return json({ error: "Enter the staff member's name." }, 400);
    if (!["supervisor", "cashier", "washer"].includes(role)) return json({ error: "Pick a role." }, 400);
    if (!/^\d{6}$/.test(pin)) return json({ error: "The PIN must be 6 digits." }, 400);

    const { data: created, error } = await db.auth.admin.createUser({
      email: loginEmail(phone), password: pin, email_confirm: true, user_metadata: { full_name: name },
    });
    if (error) return json({ error: error.message.includes("already") ? "That phone number already has a login." : error.message }, 400);
    const { error: e2 } = await db.from("staff").insert({ id: created.user.id, full_name: name, phone: "0" + phone.slice(3), role });
    if (e2) {
      await db.auth.admin.deleteUser(created.user.id);
      return json({ error: e2.message }, 400);
    }
    await db.from("alerts").insert({ kind: "staff", body: `${name} was added as ${role}.` });
    return json({ ok: true });
  }

  if (body.action === "reset_pin") {
    const pin = String(body.pin ?? "");
    if (!/^\d{6}$/.test(pin)) return json({ error: "The PIN must be 6 digits." }, 400);
    const { data: st } = await db.from("staff").select("id, full_name").eq("id", body.staff_id).single();
    if (!st) return json({ error: "Staff member not found." }, 404);
    const { error } = await db.auth.admin.updateUserById(st.id, { password: pin });
    if (error) return json({ error: error.message }, 400);
    await db.from("alerts").insert({ kind: "staff", body: `PIN reset for ${st.full_name}.` });
    return json({ ok: true });
  }

  return json({ error: "Unknown action." }, 400);
});
