import { targets } from "./targets.mjs";

const TIMEOUT_MS = 8000;
const STALE_AFTER_MS = 90000;

export async function probe(target, send = fetch) {
  const started = Date.now();
  try {
    const urls = target.api === target.url ? [target.api] : [target.api, target.url];
    const responses = await Promise.all(urls.map((url) => send(url, { redirect: "follow", signal: AbortSignal.timeout(TIMEOUT_MS) })));
    const failed = responses.find((res) => res.status < 200 || res.status >= 300);
    return { id: target.id, up: !failed, status: failed?.status ?? responses.at(-1).status, ms: Date.now() - started };
  } catch (e) {
    return { id: target.id, up: false, status: 0, ms: Date.now() - started, error: String(e?.name ?? e) };
  }
}

export async function check(env, send = fetch, now = Date.now()) {
  const results = await Promise.all(targets.map((t) => probe(t, send)));
  const previous = JSON.parse((await env.STATUS.get("latest")) ?? "{}");
  const changed = results.filter((r) => previous[r.id] !== undefined && previous[r.id].up !== r.up);
  const snapshot = Object.fromEntries(results.map((r) => [r.id, { ...r, at: now }]));
  await env.STATUS.put("latest", JSON.stringify(snapshot));
  if (changed.length && env.ALERT_WEBHOOK_URL) {
    const lines = changed.map((r) => `${r.up ? "UP" : "DOWN"} ${targets.find((t) => t.id === r.id).name} (${r.status})`);
    await send(env.ALERT_WEBHOOK_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: lines.join("\n") }),
    });
  }
  return snapshot;
}

const page = (snapshot) => `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="30"><title>전시 상태</title>
<style>body{font:15px/1.5 system-ui,sans-serif;max-width:520px;margin:24px auto;padding:0 16px}li{display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #eee}.down{color:#b00020;font-weight:600}</style>
<h1>전시 상태</h1><ul>${targets.map((t) => {
  const s = snapshot[t.id];
  const label = !s ? "확인 전" : s.up ? `정상 · ${s.ms}ms` : `장애 (${s.status || s.error})`;
  return `<li><a href="${t.url}">${t.name}</a><span class="${s && !s.up ? "down" : ""}">${label}</span></li>`;
}).join("")}</ul>`;

function currentSnapshot(snapshot, now = Date.now()) {
  const current = {};
  for (const { id } of targets) {
    const result = snapshot[id];
    if (!result) continue;
    current[id] = result.up && now - result.at > STALE_AFTER_MS ? { ...result, up: false } : result;
  }
  return current;
}

export default {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(check(env));
  },
  async fetch(request, env) {
    const snapshot = currentSnapshot(JSON.parse((await env.STATUS.get("latest")) ?? "{}"));
    if (new URL(request.url).pathname === "/status.json") {
      return Response.json(snapshot, { headers: { "access-control-allow-origin": "*", "cache-control": "no-store" } });
    }
    return new Response(page(snapshot), { headers: { "content-type": "text/html; charset=utf-8" } });
  },
};
