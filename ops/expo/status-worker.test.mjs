import { strict as assert } from "node:assert";
import { test } from "node:test";
import worker, { check } from "./status-worker.mjs";
import { targets } from "./targets.mjs";

function kv(initial) {
  const store = new Map(initial ? [["latest", JSON.stringify(initial)]] : []);
  return { get: async (k) => store.get(k) ?? null, put: async (k, v) => void store.set(k, v) };
}

const deadId = "mines";
const sendWith = (hooks, statusFor = () => 200) => async (url) => {
  if (url === "https://hook.example/") return hooks.push(url), new Response("");
  const t = targets.find((x) => x.api === url || x.url === url);
  if (t.id === deadId) throw new TypeError("fetch failed");
  return new Response("ok", { status: statusFor(t, url) });
};

test("classifies network errors and non-2xx responses as down", async () => {
  const env = { STATUS: kv() };
  const snap = await check(env, sendWith([], (t) => t.id === "chatgend" ? 503 : 200), 1);
  const ids = ["neurovector", "forge", "portfolio", "chatgend", "dayflow", "mines", "instadetective"];
  assert.deepEqual(targets.map(t => t.id), ids);
  assert.deepEqual(Object.keys(snap), ids);
  assert.equal(snap[deadId].up, false);
  assert.equal(snap.chatgend.up, false);
  assert.equal(snap.portfolio.up, true);
});

test("requires the visitor URL as well as the API to return 2xx", async () => {
  const webOnlyFailure = targets.find((t) => t.id === "neurovector");
  const env = { STATUS: kv() };
  const snap = await check(env, sendWith([], (_target, url) => url === webOnlyFailure.url ? 403 : 200), 1);
  assert.equal(snap.neurovector.up, false);
  assert.equal(snap.neurovector.status, 403);
  assert.equal(snap.forge.up, true);
});

test("alerts once per state change, not on first observation", async () => {
  const hooks = [];
  const env = { STATUS: kv(), ALERT_WEBHOOK_URL: "https://hook.example/" };
  await check(env, sendWith(hooks), 1);
  assert.equal(hooks.length, 0);
  await check(env, sendWith(hooks), 2);
  assert.equal(hooks.length, 0);
  const allUp = { ...Object.fromEntries(targets.map((t) => [t.id, { up: true }])) };
  const env2 = { STATUS: kv(allUp), ALERT_WEBHOOK_URL: "https://hook.example/" };
  await check(env2, sendWith(hooks), 3);
  assert.equal(hooks.length, 1);
});

test("serves status.json with CORS for the hub", async () => {
  const fresh = { id: "portfolio", up: true, at: Date.now(), ms: 8, status: 200 };
  const env = { STATUS: kv({ portfolio: fresh, stackbox: { id: "stackbox", up: true, at: 1 } }) };
  const res = await worker.fetch(new Request("https://status.helloworld0822.xyz/status.json"), env);
  assert.equal(res.headers.get("access-control-allow-origin"), "*");
  assert.deepEqual(await res.json(), { portfolio: fresh });
});

test("does not serve stale successful snapshots as up", async () => {
  const stale = { id: "portfolio", up: true, at: 1, ms: 8, status: 200 };
  const env = { STATUS: kv({ portfolio: stale }) };
  const res = await worker.fetch(new Request("https://status.helloworld0822.xyz/status.json"), env);
  assert.deepEqual(await res.json(), { portfolio: { ...stale, up: false } });
});
