const test = require("node:test");
const assert = require("node:assert/strict");
const fixture = require("./test/fixtures/night0.json");
const { decide } = require("./src/decide");

const GRADED = ["decision", "reason_codes", "matched_rules", "actions", "balance_after", "facts"];

function expectSame(actual, expected, label) {
  for (const key of GRADED) {
    if (!(key in expected)) continue;
    assert.deepEqual(actual[key], expected[key], `${label}: ${key}`);
  }
}

const post = (event) => decide(JSON.stringify(event));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("night 0 replays with the exact expected answers", async () => {
  const byBlock = new Map();
  const order = fixture.waves[0].order;
  const steps = [];
  for (const d of fixture.deliveries) {
    if (d.wave === "ooo") {
      byBlock.set(d.event.seq, d);
      if (byBlock.size === order.length) steps.push({ wave: order.map((s) => byBlock.get(s)) });
    } else {
      steps.push({ one: d });
    }
  }
  for (const step of steps) {
    if (step.one) {
      const res = await post(step.one.event);
      assert.equal(res.status, step.one.status);
      expectSame(res.body, step.one.body, `seq ${step.one.event.seq}`);
    } else {
      const results = await Promise.all(
        step.wave.map(async (d, i) => {
          await wait(i * 20);
          return post(d.event);
        })
      );
      step.wave.forEach((d, i) => {
        assert.equal(results[i].status, d.status);
        expectSame(results[i].body, d.body, `seq ${d.event.seq}`);
      });
    }
  }
});
