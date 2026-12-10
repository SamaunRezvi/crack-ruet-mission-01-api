// Sends a night of events in order and prints every answer:
//   node scripts/send.js <base-url> <file.json>
// The file is an array of events. Every run gets a fresh session id, so the
// same file can be sent again and again.
const fs = require("node:fs");

const [base = "http://127.0.0.1:3000", file] = process.argv.slice(2);
if (!file) {
  console.log("usage: node scripts/send.js <base-url> <file.json>");
  process.exit(1);
}
const events = JSON.parse(fs.readFileSync(file, "utf8"));
const suffix = Date.now().toString(36);

async function main() {
  for (const item of events) {
    const event = typeof item === "object" && item !== null && !Array.isArray(item) ? { ...item } : item;
    if (event && typeof event.session_id === "string") event.session_id += `-${suffix}`;
    const body = typeof event === "string" ? event : JSON.stringify(event);
    const t = Date.now();
    const res = await fetch(`${base.replace(/\/$/, "")}/decide`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });
    const text = await res.text();
    const label = event && event.seq !== undefined ? `seq ${event.seq} ${event.type}` : "raw body";
    console.log(`${label} -> ${res.status} (${Date.now() - t} ms)\n  ${text}\n`);
  }
}
main();
