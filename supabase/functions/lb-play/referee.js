/* The leaderboard's referee: replays a ranked game against the computer.
   Plain JavaScript so the same file runs on the server and in tests. */
import { RULES, evalMoves, legal, place, winLine, stayMoves, stayPlace, stayEval, stayPick, pickMove, seededRng, STAY_DEEP } from "./solver.js";
const other = (s) => (s === "X" ? "O" : "X");
function cleanGame(g) {
  if (!g || !Array.isArray(g.m) || g.m.length < 1 || g.m.length > 80 || !["X", "O"].includes(g.p) || !["X", "O"].includes(g.s) || !RULES.includes(g.r)) return null;
  if (!g.m.every((c) => Number.isInteger(c) && c >= 0 && c < 90)) return null;
  const k = g.r === "M" ? g.k : 0;
  if (g.r === "M" && ![4, 5, 6].includes(k)) return null;
  return { p: g.p, s: g.s, r: g.r, k, m: g.m.slice() };
}
/* would the computer take a draw here? (the game's own aiWinning, from the same position) */
function aiTakesDraw(mk, ag, turn, ai, g) {
  const me = turn, op = other(turn);
  const ms = g.k ? stayEval(mk[me], ag[me], mk[op], ag[op], g.k, STAY_DEEP) : evalMoves(mk[me], mk[op], g.r);
  const aiWins = me === ai ? ms.some((m) => m.v === "W") : ms.length > 0 && ms.every((m) => m.v === "L");
  return !aiWins;
}
/* null if the game is not what the player says it is; otherwise how many moves the player made */
function referee(g, level, seed, end, budgetMs = 1200) {
  const ai = other(g.p), mk = { X: [], O: [] }, ag = { X: [], O: [] };
  let t = g.s, mine = 0;
  const posKey = () => mk.X.join("") + "|" + mk.O.join("") + "|" + t;
  const posLog = [posKey()];
  /* the computer's moves are checked in a shuffled order within a time budget, so a long game never runs out of time */
  const aiAt = [];
  const states = [];
  for (let i = 0; i < g.m.length; i++) {
    const c = g.m[i], me = mk[t], op = mk[other(t)];
    if (!(g.k ? stayMoves(me, ag[t], op, g.k) : legal(me, op, g.r)).includes(c)) return null;
    if (t === ai) { aiAt.push(i); states.push({ me: me.slice(), ma: ag[t].slice(), op: op.slice(), oa: ag[other(t)].slice() }); }
    if (g.k) [mk[t], ag[t]] = stayPlace(me, ag[t], c, g.k); else mk[t] = place(me, c, g.r);
    if (t === g.p) mine++;
    if (winLine(mk[t])) {
      if (i !== g.m.length - 1 || end !== "win" || t !== g.p) return null;
      break;
    }
    t = other(t);
    posLog.push(posKey());
    const rep = posLog.filter((k) => k === posLog[posLog.length - 1]).length >= 3;
    if (rep && i !== g.m.length - 1) return null; // the game would have ended here
    if (i === g.m.length - 1) {
      if (end !== "draw") return null;
      if (!rep) {
        /* an agreed draw: both sides had three marks down, and the computer would agree */
        if (mk.X.length < 3 || mk.O.length < 3 || !aiTakesDraw(mk, ag, t, ai, g)) return null;
      }
    }
  }
  const order = aiAt.map((_, j) => j);
  for (let j = order.length - 1; j > 0; j--) { const r = crypto.getRandomValues(new Uint32Array(1))[0] % (j + 1); [order[j], order[r]] = [order[r], order[j]]; }
  const stop = performance.now() + budgetMs;
  for (const j of order) {
    if (performance.now() > stop) break;
    const i = aiAt[j], s = states[j], R = seededRng(seed, i);
    const want = g.k ? stayPick(s.me, s.ma, s.op, s.oa, g.k, level, R) : pickMove(s.me, s.op, g.r, level, R);
    if (want !== g.m[i]) return null;
  }
  return { mine };
}

export { cleanGame, referee };
