import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
export const configured = Boolean(url && key);
export const db = configured ? createClient(url, key) : null;

// Staff sign in with phone + PIN. Behind the scenes the phone becomes a login name.
export function normPhone(p) {
  const d = String(p || "").replace(/\D/g, "");
  if (/^0[17]\d{8}$/.test(d)) return "254" + d.slice(1);
  if (/^254[17]\d{8}$/.test(d)) return d;
  if (/^[17]\d{8}$/.test(d)) return "254" + d;
  return null;
}
export const loginEmail = (phone254) => `${phone254}@staff.carwash.app`;

// Turns a database error into a sentence for staff.
export function errText(e) {
  if (!e) return "";
  const m = e.message || String(e);
  if (/Failed to fetch|NetworkError|network/i.test(m)) return "No internet connection. Try again when you have signal.";
  if (/Invalid login credentials/i.test(m)) return "That phone number and PIN don't match.";
  return m.replace(/^.*?ERROR:\s*/, "");
}

export async function rpc(name, args) {
  const { data, error } = await db.rpc(name, args);
  if (error) throw new Error(errText(error));
  return data;
}
