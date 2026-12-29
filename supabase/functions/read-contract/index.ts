// Reads a contract the owner has uploaded and saves the review.
// Reading takes a minute or two, so the app gets an answer straight away and the work carries on in the background.
import Anthropic from "npm:@anthropic-ai/sdk@1.25.0";
import { createClient } from "npm:@supabase/supabase-js@2";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";
import { adminClient, cors, json } from "../_shared/util.ts";
import { type ContractFile, reviewContract, ReviewError } from "./review.ts";

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

const MAX_BYTES = 15 * 1024 * 1024;
// Supabase stops a function after 150 seconds on the free plan and 400 on paid plans.
// Giving up just before that lets us tell the owner, instead of leaving the contract stuck.
const TIMEOUT_S = Number(Deno.env.get("CONTRACT_TIMEOUT_SECONDS") ?? "140");

function explain(e: unknown, timedOut: boolean): string {
  if (timedOut) return "Reading took too long. Try again, or split a long contract into parts.";
  if (e instanceof ReviewError) return e.message;
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return "The Claude API key isn't working. Check ANTHROPIC_API_KEY in Supabase.";
  if (e instanceof Anthropic.RateLimitError) return "The reader is busy. Try again in a few minutes.";
  if (e instanceof Anthropic.BadRequestError) return "Claude couldn't open this file. If the PDF has a password or over 600 pages, fix that and add it again. Also check the Claude account has credit.";
  return "The contract couldn't be read just now. Try again.";
}

async function read(id: string) {
  const db = adminClient();
  const signal = AbortSignal.timeout(TIMEOUT_S * 1000);
  try {
    const { data: c, error } = await db.from("contracts").select("file_paths").eq("id", id).single();
    if (error) throw error;
    const { data: s } = await db.from("settings").select("business_name").eq("id", 1).single();

    const files: ContractFile[] = [];
    let total = 0;
    for (const path of c.file_paths as string[]) {
      const { data: blob, error: e2 } = await db.storage.from("contracts").download(path);
      if (e2) throw e2;
      total += blob.size;
      if (total > MAX_BYTES) throw new ReviewError("The files are too big. Keep them under 15 MB in total.");
      files.push({ type: path.endsWith(".pdf") ? "application/pdf" : "image/jpeg", base64: encodeBase64(await blob.arrayBuffer()) });
    }

    const review = await reviewContract(new Anthropic(), files, s?.business_name ?? "", signal);
    const { error: e3 } = await db.rpc("finish_contract_reading", { p_id: id, p: review });
    if (e3) throw e3;
  } catch (e) {
    console.error("read-contract", id, e);
    await db.from("contracts").update({ status: "failed", error: explain(e, signal.aborted) }).eq("id", id);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (!Deno.env.get("ANTHROPIC_API_KEY")) return json({ error: "Contract reading isn't set up yet. Add ANTHROPIC_API_KEY, as the setup guide explains." }, 500);

  const body = await req.json().catch(() => ({}));
  // Runs with the caller's own sign-in: the database checks that they are the owner.
  const userDb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    auth: { persistSession: false },
  });
  const { error } = await userDb.rpc("start_contract_reading", { p_id: body.contract_id });
  if (error) return json({ error: error.message }, 400);

  EdgeRuntime.waitUntil(read(body.contract_id));
  return json({ ok: true }, 202);
});
