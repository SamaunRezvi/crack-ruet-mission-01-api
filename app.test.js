const test = require("node:test");
const assert = require("node:assert");
const net = require("node:net");
const { createServer, readJson, HttpError } = require("./app");

const routes = {
  "POST /echo": async (req) => ({ status: 200, body: await readJson(req, 100) }),
  "GET /boom": () => {
    throw new Error("secret internal detail");
  },
};

let server;
let base;

test.before(async () => {
  server = createServer({ routes });
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => server.close());

const json = (body, headers = {}) => ({
  method: "POST",
  headers: { "Content-Type": "application/json", ...headers },
  body,
});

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

test("double slash and case variants do not match real routes", async () => {
  const port = server.address().port;
  for (const path of ["//health", "/HEALTH", "/health/"]) {
    const res = await new Promise((resolve) => {
      require("node:http")
        .get({ host: "127.0.0.1", port, path }, resolve)
        .on("error", () => resolve({ statusCode: 0 }));
    });
    res.resume?.();
    assert.strictEqual(res.statusCode, 404, path);
  }
});

test("query string is ignored when matching routes", async () => {
  const res = await fetch(`${base}/health?x=1`);
  assert.strictEqual(res.status, 200);
});

test("wrong method on a known path returns 405 with Allow", async () => {
  const res = await fetch(`${base}/health`, { method: "DELETE" });
  assert.strictEqual(res.status, 405);
  assert.strictEqual(res.headers.get("allow"), "GET");
  assert.deepStrictEqual(await res.json(), { error: "method_not_allowed" });
});

test("every response carries security headers and hides the stack", async () => {
  for (const path of ["/health", "/nope"]) {
    const res = await fetch(`${base}${path}`);
    assert.strictEqual(res.headers.get("x-content-type-options"), "nosniff");
    assert.strictEqual(res.headers.get("x-frame-options"), "DENY");
    assert.strictEqual(res.headers.get("cache-control"), "no-store");
    assert.ok(res.headers.get("content-security-policy"));
    assert.strictEqual(res.headers.get("x-powered-by"), null);
  }
});

test("valid JSON body is parsed", async () => {
  const res = await fetch(`${base}/echo`, json('{"a":1}'));
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual(await res.json(), { a: 1 });
});

test("malformed JSON returns 400 invalid_json", async () => {
  for (const body of ["{bad", "", "undefined"]) {
    const res = await fetch(`${base}/echo`, json(body));
    assert.strictEqual(res.status, 400);
    assert.deepStrictEqual(await res.json(), { error: "invalid_json" });
  }
});

test("wrong content type returns 415", async () => {
  const res = await fetch(`${base}/echo`, {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: '{"a":1}',
  });
  assert.strictEqual(res.status, 415);
  assert.deepStrictEqual(await res.json(), { error: "unsupported_media_type" });
});

test("oversized body returns 413", async () => {
  const res = await fetch(`${base}/echo`, json(JSON.stringify({ x: "y".repeat(500) })));
  assert.strictEqual(res.status, 413);
  assert.deepStrictEqual(await res.json(), { error: "payload_too_large" });
});

test("handler crash returns generic 500 without internals", async () => {
  const origError = console.error;
  console.error = () => {};
  try {
    const res = await fetch(`${base}/boom`);
    const text = await res.text();
    assert.strictEqual(res.status, 500);
    assert.deepStrictEqual(JSON.parse(text), { error: "internal_error" });
    assert.ok(!text.includes("secret internal detail"));
  } finally {
    console.error = origError;
  }
});

test("malformed raw request gets 400 and the server stays up", async () => {
  const port = server.address().port;
  const reply = await new Promise((resolve) => {
    const socket = net.connect(port, "127.0.0.1", () => {
      socket.write("THIS IS NOT HTTP\r\n\r\n");
    });
    let data = "";
    socket.on("data", (chunk) => (data += chunk));
    socket.on("close", () => resolve(data));
  });
  assert.match(reply, /^HTTP\/1\.1 400/);
  const res = await fetch(`${base}/health`);
  assert.strictEqual(res.status, 200);
});

test("HttpError carries status and code", () => {
  const err = new HttpError(422, "unprocessable");
  assert.strictEqual(err.status, 422);
  assert.strictEqual(err.code, "unprocessable");
});
