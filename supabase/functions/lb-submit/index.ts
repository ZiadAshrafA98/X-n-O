/* Retired. Older copies of the game sent their whole record here, and the
   server could only check that the wins were legal, not that the computer
   really played them. The board now runs through lb-play, which deals a
   ticket for each game and replays the computer's moves. This stays only so
   old copies get a clear answer until they update. */
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
Deno.serve((req: Request) =>
  req.method === "OPTIONS"
    ? new Response("ok", { headers: CORS })
    : new Response(JSON.stringify({ error: "gone: update the game" }), { status: 410, headers: { ...CORS, "Content-Type": "application/json" } })
);
