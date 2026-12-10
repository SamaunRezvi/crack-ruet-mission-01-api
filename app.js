const http = require("node:http");

const MAX_BODY_BYTES = 1024 * 1024;

class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

// Sent on every response, the API only ever returns JSON
const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "Cache-Control": "no-store",
};

function send(res, status, body, extraHeaders = {}) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(data),
    ...extraHeaders,
  });
  res.end(data);
}

// Reads a JSON body with a hard size cap. Rejects with HttpError.
function readJson(req, limit = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const type = (req.headers["content-type"] || "")
      .split(";")[0]
      .trim()
      .toLowerCase();
    if (type !== "application/json") {
      return reject(new HttpError(415, "unsupported_media_type"));
    }
    if (Number(req.headers["content-length"]) > limit) {
      return reject(new HttpError(413, "payload_too_large"));
    }

    const chunks = [];
    let size = 0;
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };

    req.on("data", (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > limit) {
        fail(new HttpError(413, "payload_too_large"));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (settled) return;
      settled = true;
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new HttpError(400, "invalid_json"));
      }
    });
    req.on("error", () => fail(new HttpError(400, "bad_request")));
  });
}

// Reads the raw body as text with a hard size cap, any content type.
function readBody(req, limit = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    if (Number(req.headers["content-length"]) > limit) {
      return reject(new HttpError(413, "payload_too_large"));
    }
    const chunks = [];
    let size = 0;
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    req.on("data", (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > limit) {
        fail(new HttpError(413, "payload_too_large"));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).toString("utf8"));
    });
    req.on("error", () => fail(new HttpError(400, "bad_request")));
  });
}

const builtInRoutes = {
  "GET /": () => ({
    status: 200,
    body: { service: "ruet-mission-01-api", status: "ok" },
  }),
  "GET /health": () => ({ status: 200, body: { status: "ok" } }),
};

// routes: { "METHOD /path": async (req) => ({ status, body }) }
function createServer({ routes = {} } = {}) {
  const table = { ...builtInRoutes, ...routes };
  const methodsByPath = new Map();
  for (const key of Object.keys(table)) {
    const [method, path] = key.split(" ");
    if (!methodsByPath.has(path)) methodsByPath.set(path, new Set());
    methodsByPath.get(path).add(method);
  }

  const server = http.createServer(async (req, res) => {
    try {
      // Literal split, not new URL(): "//x" would be read as a host
      const path = req.url.split(/[?#]/)[0];
      if (!path.startsWith("/")) throw new HttpError(400, "bad_request");

      const methods = methodsByPath.get(path);
      if (!methods) throw new HttpError(404, "not_found");

      // HEAD is answered like GET, node drops the body
      const method = req.method === "HEAD" ? "GET" : req.method;
      const handler = table[`${method} ${path}`];
      if (!handler) {
        const allow = [...methods].join(", ");
        return send(res, 405, { error: "method_not_allowed" }, { Allow: allow });
      }

      const result = await handler(req);
      send(res, result.status, result.body);
    } catch (err) {
      if (err instanceof HttpError) {
        const extra = err.status === 413 ? { Connection: "close" } : {};
        return send(res, err.status, { error: err.code }, extra);
      }
      // Never leak internals to the client
      console.error(err);
      if (!res.headersSent) send(res, 500, { error: "internal_error" });
    }
  });

  // Slow-request protection
  server.headersTimeout = 15_000;
  server.requestTimeout = 30_000;
  // Longer than the platform proxy idle timeout, avoids stray 502s
  server.keepAliveTimeout = 65_000;
  server.maxHeadersCount = 50;

  server.on("clientError", (err, socket) => {
    if (socket.writable) {
      socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    } else {
      socket.destroy();
    }
  });

  return server;
}

module.exports = { createServer, readJson, readBody, HttpError };
