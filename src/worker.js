// Teman API: /api/suggest (public, write-only) and /api/suggestions (private, needs ADMIN_TOKEN).
const YT_SC = /(youtube\.com|youtu\.be|soundcloud\.com)/i;
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const clip = (v, n) => String(v ?? "").trim().slice(0, n);

async function suggest(req, env) {
  if (!env.SUGGESTIONS) return json({ ok: false, error: "storage" }, 503);
  let b; try { b = await req.json(); } catch { return json({ ok: false, error: "bad" }, 400); }
  if (b.website) return json({ ok: true }); // honeypot: bots fill hidden fields, people don't
  const item = { url: clip(b.url, 400), who: clip(b.who, 120), mood: clip(b.mood, 40), moment: clip(b.moment, 600), time: clip(b.time, 300), at: new Date().toISOString() };
  if (!/^https?:\/\/\S+\.\S+/.test(item.url) || !YT_SC.test(item.url) || item.who.length < 2 || !item.mood || item.moment.length < 8)
    return json({ ok: false, error: "invalid" }, 400);
  const ip = req.headers.get("cf-connecting-ip") || "x", rk = "rate:" + ip;
  if (await env.SUGGESTIONS.get(rk)) return json({ ok: false, error: "slow" }, 429);
  await env.SUGGESTIONS.put(rk, "1", { expirationTtl: 60 });
  const id = "s:" + item.at + ":" + crypto.randomUUID().slice(0, 8);
  await env.SUGGESTIONS.put(id, JSON.stringify(item));
  return json({ ok: true });
}

function authed(req, env) {
  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!env.ADMIN_TOKEN || !t || t.length !== env.ADMIN_TOKEN.length) return false;
  let d = 0; for (let i = 0; i < t.length; i++) d |= t.charCodeAt(i) ^ env.ADMIN_TOKEN.charCodeAt(i);
  return d === 0;
}

async function inbox(req, env, url) {
  if (!env.ADMIN_TOKEN) return json({ ok: false, error: "no-token" }, 503);
  if (!authed(req, env)) return json({ ok: false, error: "auth" }, 401);
  if (req.method === "DELETE") {
    const id = url.searchParams.get("id") || "";
    if (!id.startsWith("s:")) return json({ ok: false }, 400);
    await env.SUGGESTIONS.delete(id); return json({ ok: true });
  }
  const list = await env.SUGGESTIONS.list({ prefix: "s:", limit: 200 });
  const items = (await Promise.all(list.keys.map(async k => { const v = await env.SUGGESTIONS.get(k.name); try { return { id: k.name, ...JSON.parse(v) }; } catch { return null; } }))).filter(Boolean).reverse();
  return json({ ok: true, items });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === "/api/suggest" && req.method === "POST") return suggest(req, env);
    if (url.pathname === "/api/suggestions" && (req.method === "GET" || req.method === "DELETE")) return inbox(req, env, url);
    if (url.pathname.startsWith("/api/")) return json({ ok: false }, 404);
    return env.ASSETS.fetch(req);
  },
};
