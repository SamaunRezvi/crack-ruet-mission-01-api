const test = require("node:test");
const assert = require("node:assert");
const { createServer } = require("./app");

let server;
let base;

test.before(async () => {
  server = createServer();
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => server.close());

test("GET /health returns 200 and ok status", async () => {
  const res = await fetch(`${base}/health`);
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual(await res.json(), { status: "ok" });
});

test("GET / returns 200 and service name", async () => {
  const res = await fetch(`${base}/`);
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual(await res.json(), {
    service: "ruet-mission-01-api",
    status: "ok",
  });
});

test("HEAD /health and HEAD / return 200 for uptime monitors", async () => {
  for (const path of ["/health", "/"]) {
    const res = await fetch(`${base}${path}`, { method: "HEAD" });
    assert.strictEqual(res.status, 200);
  }
});

test("unknown route returns 404 json", async () => {
  const res = await fetch(`${base}/nope`);
  assert.strictEqual(res.status, 404);
  assert.deepStrictEqual(await res.json(), { error: "not_found" });
});
