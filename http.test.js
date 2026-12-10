const test = require("node:test");
const assert = require("node:assert/strict");
const { createServer } = require("./app");
const { routes } = require("./src/routes");

let server;
let base;
test.before(async () => {
  server = createServer({ routes });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

const post = async (body, raw = false) => {
  const res = await fetch(`${base}/decide`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: raw ? body : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};

const customer = (id) => ({
  id,
  segment: "SALARIED",
  age_band: "26-35",
  account_age_days: 100,
  last_active_days: 1,
  avg_monthly_out: 30000,
  home_geo: "Dhaka",
});

function start(session, balance = 1000, extra = {}) {
  return post({
    session_id: session,
    seq: 1,
    type: "SESSION_START",
    ts: "2026-12-10T22:00:00+06:00",
    received_at: "2026-12-10T22:00:00+06:00",
    config: {
      night_start: "2026-12-10T22:00:00+06:00",
      night_end: "2026-12-11T04:00:00+06:00",
      hold_capacity_per_hour: 1,
      gap_timeout_ms: 300,
      accounts: [
        { account_id: "A-1", customer_id: "C-1", balance },
        { account_id: "A-2", customer_id: "C-2", balance: 0 },
      ],
      rules: {
        version: "R-1",
        default: { decision: "APPROVE", reason: "NONE" },
        rules: [
          {
            id: "R-BIG",
            priority: 1,
            enabled: true,
            text: "If the amount is 500 Taka or more, hold it for the analysts as an account takeover, and keep checking the rest.",
          },
        ],
      },
      ...extra,
    },
  });
}

const cash = (session, seq, amount, min) => ({
  session_id: session,
  seq,
  type: "MFS_CASHOUT",
  ts: `2026-12-10T22:${String(min).padStart(2, "0")}:00+06:00`,
  received_at: `2026-12-10T22:${String(min).padStart(2, "0")}:01+06:00`,
  customer: customer("C-1"),
  account_id: "A-1",
  amount,
  agent_id: "AG-1",
  geo: "Dhaka",
});

test("validation errors", async () => {
  assert.deepEqual(await post("{not json", true), { status: 400, body: { error: "MALFORMED_JSON" } });
  assert.deepEqual(await post("[1]", true), { status: 400, body: { error: "MALFORMED_JSON" } });
  const base_ = { seq: 1, type: "SESSION_END", ts: "2026-12-10T22:00:00+06:00", received_at: "2026-12-10T22:00:00+06:00" };
  assert.deepEqual(await post(base_), { status: 400, body: { error: "MISSING_FIELD" } });
  assert.deepEqual(await post({ ...base_, session_id: "X-none" }), { status: 400, body: { error: "UNKNOWN_SESSION" } });
  assert.deepEqual(await post({ ...base_, session_id: "X", type: "NOPE" }), { status: 400, body: { error: "UNKNOWN_TYPE" } });
  assert.deepEqual(await post({ ...base_, session_id: "X", ts: "yesterday" }), { status: 400, body: { error: "INVALID_FIELD" } });
  assert.deepEqual(
    await post({ ...base_, session_id: "X", received_at: "2026-12-10T21:59:59+06:00" }),
    { status: 400, body: { error: "INVALID_FIELD" } }
  );

  await start("V1");
  assert.equal((await post({ ...cash("V1", 2, 100, 1), amount: -5 })).body.error, "INVALID_FIELD");
  assert.equal((await post({ ...cash("V1", 2, 100, 1), amount: 10.5 })).body.error, "INVALID_FIELD");
  const noAgent = cash("V1", 2, 100, 1);
  delete noAgent.agent_id;
  assert.equal((await post(noAgent)).body.error, "MISSING_FIELD");
  assert.equal((await post({ ...cash("V1", 2, 100, 1), account_id: "A-9" })).body.error, "UNKNOWN_ACCOUNT");
  // an invalid event does not take its seq's turn
  const ok = await post(cash("V1", 2, 100, 1));
  assert.equal(ok.body.decision, "APPROVE");
  assert.equal(ok.body.balance_after, 900);
});

test("duplicates repeat the first answer and mismatches are refused", async () => {
  await start("D1");
  const first = await post(cash("D1", 2, 100, 1));
  const again = await post({ ...cash("D1", 2, 100, 1), received_at: "2026-12-10T22:09:00+06:00" });
  assert.deepEqual(again, first);
  assert.equal(first.body.balance_after, 900);
  assert.deepEqual(await post(cash("D1", 2, 200, 1)), { status: 409, body: { error: "PAYLOAD_MISMATCH" } });
});

test("ledger: funds, holds, capacity and verdicts", async () => {
  await start("L1", 1000);
  const a = await post(cash("L1", 2, 600, 1));
  assert.equal(a.body.decision, "HOLD");
  assert.deepEqual(a.body.matched_rules, ["R-BIG"]);
  assert.equal(a.body.balance_after, 400);
  const b = await post(cash("L1", 3, 700, 2));
  assert.deepEqual(b.body.reason_codes, ["INSUFFICIENT_FUNDS"]);
  assert.equal(b.body.balance_after, 400);
  await post({
    session_id: "L1", seq: 4, type: "ANALYST_VERDICT", ts: "2026-12-10T22:03:00+06:00",
    received_at: "2026-12-10T22:03:00+06:00", ref_seq: 2, verdict: "FRAUD",
  });
  const c = await post(cash("L1", 5, 900, 4));
  // capacity for this hour was used by the first hold, so the second one is approved
  assert.equal(c.body.decision, "APPROVE");
  assert.deepEqual(c.body.reason_codes, ["HOLD_CAPACITY_EXCEEDED"]);
  assert.equal(c.body.balance_after, 100);
  const d = await post(cash("L1", 6, 100, 5));
  assert.equal(d.body.decision, "APPROVE");
  const e = await post({ ...cash("L1", 7, 100, 6), account_id: "A-1" });
  assert.deepEqual(e.body.reason_codes, ["INSUFFICIENT_FUNDS"]);
});

test("hold capacity is used up", async () => {
  await start("H1", 5000);
  assert.equal((await post(cash("H1", 2, 600, 1))).body.decision, "HOLD");
  const second = await post(cash("H1", 3, 600, 2));
  assert.equal(second.body.decision, "APPROVE");
  assert.deepEqual(second.body.reason_codes, ["HOLD_CAPACITY_EXCEEDED"]);
  assert.deepEqual(second.body.matched_rules, ["R-BIG"]);
});

test("a burst for one account never overspends", async () => {
  await start("C1", 1000);
  const results = await Promise.all(
    Array.from({ length: 30 }, (_, i) => post(cash("C1", i + 2, 100, 1 + Math.floor(i / 5))))
  );
  const approved = results.filter((r) => r.body.decision === "APPROVE").length;
  const declined = results.filter((r) => r.body.decision === "DECLINE").length;
  assert.equal(approved, 10);
  assert.equal(declined, 20);
});

test("out-of-order events are put back in order, lost ones are given up", async () => {
  await start("O1", 1000);
  const late = post(cash("O1", 4, 100, 3));
  await new Promise((r) => setTimeout(r, 40));
  const early = post(cash("O1", 3, 100, 2));
  const [l, e] = await Promise.all([late, early]);
  assert.equal(e.body.balance_after, 900);
  assert.equal(l.body.balance_after, 800);

  // seq 5 never arrives, seq 6 waits for the gap timeout then goes on
  const t0 = Date.now();
  const six = await post(cash("O1", 6, 100, 5));
  assert.equal(six.body.balance_after, 700);
  assert.ok(Date.now() - t0 >= 250);
  // the late copy of the dropped event is stale
  assert.deepEqual(await post(cash("O1", 5, 100, 4)), { status: 409, body: { error: "STALE_SEQ" } });
});

test("sessions are isolated", async () => {
  await start("I1", 1000);
  await start("I2", 50);
  const a = await post(cash("I1", 2, 100, 1));
  const b = await post(cash("I2", 2, 100, 1));
  assert.equal(a.body.decision, "APPROVE");
  assert.deepEqual(b.body.reason_codes, ["INSUFFICIENT_FUNDS"]);
});

test("internal transfers, verdicts, freeze and money in", async () => {
  await start("T1", 10000, {
    rules: {
      version: "R-1",
      default: { decision: "APPROVE", reason: "NONE" },
      rules: [
        {
          id: "R-A",
          priority: 1,
          enabled: true,
          text: "If the amount is 5000 Taka or more and the number of earlier transfers or MFS cash-outs of 10000 Taka or more from the same device in the 60 minutes before this one is at least 1, decline it as mule activity and freeze the account, and don't check any further rules.",
        },
        {
          id: "R-B",
          priority: 2,
          enabled: true,
          text: "Hold it for the analysts as an account takeover when the amount is 3000 Taka or more, and keep checking the rest.",
        },
        {
          id: "R-OFF",
          priority: 3,
          enabled: false,
          text: "Decline it as card testing when the amount is 1 Taka or more, and keep checking the rest.",
        },
      ],
    },
  });
  const transfer = (seq, amount, min) => ({
    session_id: "T1",
    seq,
    type: "TRANSFER",
    ts: `2026-12-10T22:${String(min).padStart(2, "0")}:00+06:00`,
    received_at: `2026-12-10T22:${String(min).padStart(2, "0")}:01+06:00`,
    customer: customer("C-1"),
    account_id: "A-1",
    amount,
    rail: "INTERNAL",
    device_id: "D-1",
    geo: "Dhaka",
    counterparty: { account_id: "A-2", bank: "Byte City Bank", name: "Two", first_seen: null },
  });
  const held = await post(transfer(2, 4000, 1));
  assert.equal(held.body.decision, "HOLD");
  assert.equal(held.body.balance_after, 6000);
  assert.deepEqual(Object.keys(held.body.facts).sort(), ["f.dev_big_60m"]);
  assert.equal(held.body.facts["f.dev_big_60m"], 0);

  // legit verdict captures the hold and credits the receiving account
  await post({
    session_id: "T1", seq: 3, type: "ANALYST_VERDICT", ts: "2026-12-10T22:02:00+06:00",
    received_at: "2026-12-10T22:02:00+06:00", ref_seq: 2, verdict: "LEGIT",
  });
  const credit = await post({
    session_id: "T1", seq: 4, type: "SALARY_CREDIT", ts: "2026-12-10T22:03:00+06:00",
    received_at: "2026-12-10T22:03:00+06:00", customer: customer("C-2"), account_id: "A-2", amount: 500, source: "Acme",
  });
  assert.equal(credit.body.balance_after, 4500);
  assert.equal(credit.body.decision, "APPROVE");

  const big = await post(transfer(5, 20000, 4));
  assert.deepEqual(big.body.reason_codes, ["INSUFFICIENT_FUNDS"]);

  const t6 = transfer(6, 6000, 5);
  const t6r = await post({ ...t6, amount: 2000 });
  assert.equal(t6r.body.decision, "APPROVE");
  assert.equal(t6r.body.balance_after, 4000);
});

test("a counted window the table does not define reads a missing fact", async () => {
  const { compileRule } = require("./src/compile");
  const r = compileRule({
    id: "R", priority: 1, enabled: true,
    text: "If the total amount of outgoing payments (transfers, MFS cash-outs, card payments or bill payments) from this account in the 7 minutes before this one is more than 1000 Taka, decline it as card testing, and keep checking the rest.",
  });
  assert.equal(r.when.fact.startsWith("unknown."), true);
});

test("several matched rules: strictest decision, every reason in order", async () => {
  await start("M1", 100000, {
    hold_capacity_per_hour: 5,
    rules: {
      version: "R-1",
      default: { decision: "APPROVE", reason: "NONE" },
      rules: [
        { id: "R-1", priority: 1, enabled: true, text: "Hold it for the analysts as an account takeover when the amount is 100 Taka or more, and keep checking the rest." },
        { id: "R-2", priority: 2, enabled: true, text: "Decline it as mule activity and freeze the account when the amount is 200 Taka or more, and keep checking the rest." },
        { id: "R-3", priority: 3, enabled: true, text: "Hold it for the analysts as an account takeover when the amount is 300 Taka or more, and keep checking the rest." },
      ],
    },
  });
  const res = await post(cash("M1", 2, 400, 1));
  assert.equal(res.body.decision, "DECLINE");
  assert.deepEqual(res.body.matched_rules, ["R-1", "R-2", "R-3"]);
  assert.deepEqual(res.body.reason_codes, ["ACCOUNT_TAKEOVER", "MULE_ACTIVITY", "ACCOUNT_TAKEOVER"]);
  assert.deepEqual(res.body.actions, [{ type: "FREEZE", account_id: "A-1" }]);
});
