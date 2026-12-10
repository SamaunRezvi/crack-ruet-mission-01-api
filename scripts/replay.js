// Replays the practice night against a base URL: node scripts/replay.js https://host
const fixture = require("../test/fixtures/night0.json");
const base = (process.argv[2] || "http://127.0.0.1:3000").replace(/\/$/, "");
const GRADED = ["decision", "reason_codes", "matched_rules", "actions", "balance_after", "facts"];

async function send(event) {
  const t = Date.now();
  const res = await fetch(`${base}/decide`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(event),
  });
  return { status: res.status, body: await res.json(), ms: Date.now() - t };
}

async function main() {
  const order = fixture.waves[0].order;
  const wave = new Map();
  let bad = 0;
  const check = (d, res) => {
    let ok = res.status === d.status;
    for (const k of GRADED) {
      if (k in d.body && JSON.stringify(d.body[k]) !== JSON.stringify(res.body[k])) ok = false;
    }
    if (!ok) bad += 1;
    console.log(`seq ${d.event.seq} ${d.event.type} ${res.status} ${res.ms}ms ${ok ? "ok" : "MISMATCH"}`);
  };
  for (const d of fixture.deliveries) {
    if (d.wave === "ooo") {
      wave.set(d.event.seq, d);
      if (wave.size < order.length) continue;
      const sent = order.map((s) => wave.get(s));
      const res = await Promise.all(sent.map(async (x, i) => {
        await new Promise((r) => setTimeout(r, i * 30));
        return send(x.event);
      }));
      sent.forEach((x, i) => check(x, res[i]));
    } else {
      check(d, await send(d.event));
    }
  }
  console.log(bad === 0 ? "all answers match" : `${bad} mismatches`);
  process.exit(bad === 0 ? 0 : 1);
}
main();
