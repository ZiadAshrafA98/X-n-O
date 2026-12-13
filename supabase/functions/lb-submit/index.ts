import { RULES, evalMoves, legal, place, winLine, stayMoves, stayPlace } from "./solver.js";

/* ---------- Server check, same rules as the game's own board ---------- */
function other(s: string) { return s === "X" ? "O" : "X"; }
function perfectOK(me: any, op: any, r: any, c: any) {
  const ms = evalMoves(me, op, r), pick = ms.find((m: any) => m.c === c); if (!pick) return false;
  const W = ms.filter((m: any) => m.v === "W"), D = ms.filter((m: any) => m.v === "D");
  if (W.length) return pick.v === "W" && pick.d === Math.min(...W.map((m: any) => m.d));
  if (D.length) return pick.v === "D";
  return pick.d === Math.max(...ms.map((m: any) => m.d));
}
function replayWin(g: any, level: string) {
  if (!g || !Array.isArray(g.m) || g.m.length > 80 || !["X", "O"].includes(g.p) || !["X", "O"].includes(g.s) || !RULES.includes(g.r)) return 0;
  const k = g.r === "M" && [4, 5, 6].includes(g.k) ? g.k : 0;
  const mk: any = { X: [], O: [] }, ag: any = { X: [], O: [] }; let t = g.s, mine = 0;
  for (let i = 0; i < g.m.length; i++) {
    const c = g.m[i], me = mk[t], op = mk[other(t)];
    if (!Number.isInteger(c) || !(k ? stayMoves(me, ag[t], op, k) : legal(me, op, g.r)).includes(c)) return 0;
    if (!k && t !== g.p && level === "perfect" && !perfectOK(me, op, g.r, c)) return 0;
    if (k) [mk[t], ag[t]] = stayPlace(me, ag[t], c, k); else mk[t] = place(me, c, g.r);
    if (t === g.p) mine++;
    if (winLine(mk[t])) return t === g.p && i === g.m.length - 1 ? mine : 0;
    t = other(t);
  }
  return 0;
}
const cleanGame = (g: any) => ({ m: g.m, p: g.p, s: g.s, r: g.r, ...(g.k ? { k: g.k } : {}) });
function cleanEntry(e: any) {
  if (!e || e.v !== 1 || typeof e.id !== "string" || !/^[A-Za-z0-9_-]{4,24}$/.test(e.id) || !e.L || typeof e.L !== "object") return null;
  const L: any = {};
  for (const lv of ["easy", "medium", "perfect"]) {
    const s = e.L[lv]; if (!s) continue;
    const bg = Array.isArray(s.bg) ? s.bg.slice(-60).filter((g: any) => replayWin(g, lv) > 0).map(cleanGame) : [];
    const fg = s.fg && replayWin(s.fg, lv) > 0 ? cleanGame(s.fg) : null;
    if (!bg.length && !fg) continue;
    const claimed = Number.isInteger(s.best) && s.best > 0 ? s.best : bg.length;
    L[lv] = { best: Math.min(claimed, bg.length), fast: fg ? replayWin(fg, lv) : null, w: Math.min(Number(s.w) | 0, 1e6), bg, fg };
  }
  if (!Object.keys(L).length) return null;
  const n = String(e.n || "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 16);
  const av = typeof e.av === "string" && /^[a-z0-9_-]{1,24}$/i.test(e.av) ? e.av : "";
  return { v: 1, id: e.id, n, av, t: Date.now(), L };
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });
async function sha(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

import { createClient } from "jsr:@supabase/supabase-js@2";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const raw = await req.text();
  if (raw.length > 200000) return json({ error: "too big" }, 413);
  let body: any; try { body = JSON.parse(raw); } catch { return json({ error: "bad json" }, 400); }
  const key = body && body.key;
  if (typeof key !== "string" || key.length < 16 || key.length > 80) return json({ error: "key" }, 400);
  const entry = cleanEntry(body.entry);
  if (!entry) return json({ error: "no verified wins" }, 422);
  const h = await sha(key);
  const { data: old, error: e1 } = await db.from("lb_entries").select("secret_hash").eq("id", entry.id).maybeSingle();
  if (e1) return json({ error: "db" }, 500);
  if (old && old.secret_hash !== h) return json({ error: "not yours" }, 403);
  const { error: e2 } = await db.from("lb_entries").upsert({ id: entry.id, secret_hash: h, entry, updated_at: new Date().toISOString() });
  if (e2) return json({ error: "db" }, 500);
  return json({ ok: true, levels: Object.keys(entry.L) });
});
