const http = require("node:http");

function send(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(data),
  });
  res.end(data);
}

function createServer() {
  return http.createServer((req, res) => {
    const path = new URL(req.url, "http://localhost").pathname;

    // Uptime monitors probe with HEAD, node drops the body for us
    const readOnly = req.method === "GET" || req.method === "HEAD";

    if (readOnly && path === "/") {
      return send(res, 200, { service: "ruet-mission-01-api", status: "ok" });
    }

    if (readOnly && path === "/health") {
      return send(res, 200, { status: "ok" });
    }

    send(res, 404, { error: "not_found" });
  });
}

module.exports = { createServer };
