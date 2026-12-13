/* ---------- The leaderboard's dealer and referee ----------
   Every ranked game against the computer starts here with a numbered ticket
   that carries a random seed (op "ticket"). The computer's dice roll from
   that seed, so when the game comes back (op "result") the server replays
   it move by move: every move must be legal, every one of the computer's
   moves must be exactly the move it would have made, and the game must end
   the way the player says. A streak only counts tickets in order: a ticket
   that never comes back with a win or a draw is a loss. "profile" changes
   the name and character shown on the board.
   Every request carries {id, key, name, av}; a result adds {tn, end, game}. */
import { cleanGame, referee } from "./referee.js";
import { createClient } from "jsr:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const LEVELS = ["easy", "medium", "perfect"];
const KEEP = 60; // games kept per streak, as the game keeps them
/* the most the server spends checking the computer's moves in one game (the platform stops a request at 2 s of CPU) */
const CHECK_MS = 1200;
const LIMITS = { player: 20, ticket: 240, result: 240, profile: 60 } as Record<string, number>; // per network address per hour

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const enc = new TextEncoder();
async function sha(s: string) {
  const d = await crypto.subtle.digest("SHA-256", enc.encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const cleanName = (n: unknown) => String(n ?? "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 16);
const cleanAv = (a: unknown) => (typeof a === "string" && /^[a-z0-9_-]{1,24}$/i.test(a) ? a : "");

/* ---------- Records ---------- */
function publicEntry(pl: any) {
  const L: any = {};
  for (const lv of LEVELS) {
    const s = pl.st?.[lv];
    if (s && s.w > 0) L[lv] = { best: s.best | 0, fast: s.fast || null, w: s.w | 0, bg: s.bg || [], fg: s.fg || null };
  }
  return Object.keys(L).length ? { v: 1, id: pl.id, n: pl.name || "Player", av: pl.av || "", t: Date.now(), L } : null;
}
async function savePlayer(pl: any) {
  const { error } = await db.from("lb_players").update({ st: pl.st, name: pl.name, av: pl.av }).eq("id", pl.id);
  if (error) throw error;
  const entry = publicEntry(pl);
  if (entry) {
    const { error: e2 } = await db.from("lb_entries").upsert({ id: pl.id, secret_hash: pl.secret_hash, entry, updated_at: new Date().toISOString() });
    if (e2) throw e2;
  }
}
const lvState = (pl: any, lv: string) => (pl.st[lv] ||= { cur: 0, best: 0, w: 0, fast: 0, sg: [], bg: [], fg: null });

async function hit(ip: string, kind: string) {
  const { data, error } = await db.rpc("lb_hit", { p_ip: ip, p_kind: kind });
  if (error) throw error;
  /* now and then, forget old counts */
  if (Math.random() < 0.01) await db.from("lb_hits").delete().lt("bucket", new Date(Date.now() - 48 * 3600e3).toISOString());
  return (data as number) <= LIMITS[kind];
}

/* who is asking: their row, made on first use; null if the key is not theirs */
async function player(body: any, ip: string, create: boolean) {
  const id = body.id, key = body.key;
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{4,24}$/.test(id) || typeof key !== "string" || key.length < 16 || key.length > 80) return { err: json({ error: "bad id" }, 400) };
  const h = await sha(key);
  const { data, error } = await db.from("lb_players").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  if (data) return data.secret_hash === h ? { pl: data } : { err: json({ error: "not yours" }, 403) };
  if (!create) return { err: json({ error: "no such player" }, 404) };
  if (!(await hit(ip, "player"))) return { err: json({ error: "slow down" }, 429) };
  const row = { id, secret_hash: h, name: cleanName(body.name), av: cleanAv(body.av), st: {}, ip_hash: ip };
  const { error: e2 } = await db.from("lb_players").insert(row);
  if (e2) {
    /* someone made it at the same moment: read it again */
    const { data: again } = await db.from("lb_players").select("*").eq("id", id).maybeSingle();
    return again && again.secret_hash === h ? { pl: again } : { err: json({ error: "not yours" }, 403) };
  }
  return { pl: row };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  try {
    const raw = await req.text();
    if (raw.length > 20000) return json({ error: "too big" }, 413);
    let body: any; try { body = JSON.parse(raw); } catch { return json({ error: "bad json" }, 400); }
    const op = body && body.op;
    if (!["ticket", "result", "profile"].includes(op)) return json({ error: "op" }, 400);
    const ip = await sha("xno-lb:" + (req.headers.get("x-forwarded-for") || "").split(",")[0].trim());
    if (!(await hit(ip, op))) return json({ error: "slow down" }, 429);
    const who = await player(body, ip, op === "ticket");
    if (who.err) return who.err;
    const pl = who.pl;
    pl.st = pl.st || {};
    /* a name or character change rides along with any request */
    const n = cleanName(body.name), av = cleanAv(body.av);
    const renamed = (n && n !== pl.name) || (av !== pl.av && "av" in body);
    if (n) pl.name = n;
    if ("av" in body) pl.av = av;

    if (op === "profile") { if (renamed) await savePlayer(pl); return json({ ok: true }); }

    if (op === "ticket") {
      const level = body.level;
      if (!LEVELS.includes(level)) return json({ error: "level" }, 400);
      /* the last game on this level never came back: it was lost or left */
      const { data: open } = await db.from("lb_tickets").select("n").eq("player", pl.id).eq("level", level).eq("status", "open");
      if (open && open.length) {
        await db.from("lb_tickets").update({ status: "loss" }).eq("player", pl.id).eq("level", level).eq("status", "open");
        const s = lvState(pl, level); s.cur = 0; s.sg = [];
      }
      const seed = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
      for (let tries = 0; tries < 3; tries++) {
        const { data: last } = await db.from("lb_tickets").select("n").eq("player", pl.id).order("n", { ascending: false }).limit(1).maybeSingle();
        const num = (last?.n || 0) + 1;
        const { error } = await db.from("lb_tickets").insert({ player: pl.id, n: num, level, seed });
        if (error) continue;
        if ((open && open.length) || renamed) await savePlayer(pl);
        /* keep only the recent tickets */
        if (num % 20 === 0) await db.from("lb_tickets").delete().eq("player", pl.id).lt("n", num - 40);
        return json({ n: num, seed });
      }
      return json({ error: "busy" }, 503);
    }

    // op === "result"
    const num = body.tn, end = body.end;
    if (!Number.isInteger(num) || !["win", "draw"].includes(end)) return json({ error: "bad result" }, 400);
    const g = cleanGame(body.game);
    if (!g) return json({ error: "bad game" }, 400);
    const { data: tk } = await db.from("lb_tickets").select("*").eq("player", pl.id).eq("n", num).maybeSingle();
    if (!tk || tk.status !== "open") return json({ error: "no such game" }, 409);
    if (Date.now() - Date.parse(tk.created_at) > 12 * 3600e3) return json({ error: "too old" }, 409);
    const ok = referee(g, tk.level, tk.seed, end, CHECK_MS);
    await db.from("lb_tickets").update({ status: ok ? end : "loss" }).eq("player", pl.id).eq("n", num).eq("status", "open");
    const s = lvState(pl, tk.level);
    if (!ok) { s.cur = 0; s.sg = []; await savePlayer(pl); return json({ error: "not a game the computer played" }, 422); }
    if (end === "win") {
      const game = { p: g.p, s: g.s, r: g.r, k: g.k || 0, m: g.m };
      s.w++; s.cur++; s.sg = (s.sg || []).concat([game]).slice(-KEEP);
      if (s.cur > s.best) { s.best = s.cur; s.bg = s.sg.slice(-s.best); }
      if (!s.fast || ok.mine < s.fast) { s.fast = ok.mine; s.fg = game; }
    }
    await savePlayer(pl);
    return json({ ok: true, level: tk.level, cur: s.cur, best: s.best });
  } catch (_e) {
    return json({ error: "server" }, 500);
  }
});
