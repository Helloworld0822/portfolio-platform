import { strict as assert } from "node:assert";
import { test } from "node:test";
import worker, { check } from "./status-worker.mjs";
import { targets } from "./targets.mjs";

function kv(initial) {
  const store = new Map(initial ? [["latest", JSON.stringify(initial)]] : []);
  return { get: async (k) => store.get(k) ?? null, put: async (k, v) => void store.set(k, v) };
}

const deadId = "mines";
const sendWith = (hooks) => async (url) => {
  if (url === "https://hook.example/") return hooks.push(url), new Response("");
  const t = targets.find((x) => x.api === url);
  if (t.id === deadId) throw new TypeError("fetch failed");
  return new Response("ok", { status: t.id === "chatgend" ? 503 : 200 });
};

test("classifies network errors and 5xx as down, everything else up", async () => {
  const env = { STATUS: kv() };
  const snap = await check(env, sendWith([]), 1);
  assert.equal(Object.keys(snap).length, targets.length);
  assert.equal(snap[deadId].up, false);
  assert.equal(snap.chatgend.up, false);
  assert.equal(snap.portfolio.up, true);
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
  const env = { STATUS: kv({ portfolio: { up: true } }) };
  const res = await worker.fetch(new Request("https://status.helloworld0822.xyz/status.json"), env);
  assert.equal(res.headers.get("access-control-allow-origin"), "*");
  assert.deepEqual(await res.json(), { portfolio: { up: true } });
});
