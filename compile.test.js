const test = require("node:test");
const assert = require("node:assert/strict");
const { compileRule, compileRuleset } = require("./src/compile");

const TAIL = ", decline it as an account takeover, and keep checking the rest.";

// [clause as the desk would say it, fact, op, value]
const CASES = [
  ["the customer has failed to log in 3 or more times in the 20 minutes before this event", "f.failed_logins_20m", "gte", 3],
  ["the customer has failed to log in 1 or more times in the 25 minutes before this event", "f.failed_25m", "gte", 1],
  ["the customer is in the 60+ age band", "event.customer.age_band", "eq", "60+"],
  ["the payment is made with the card \"C-1\"", "event.card_id", "eq", "C-1"],
  ["the merchant is in a country other than \"BD\"", "event.merchant.country", "neq", "BD"],
  ["the cash-out was made in \"Dhaka\"", "event.geo", "eq", "Dhaka"],
  ["the bill is for \"ELECTRICITY\"", "event.biller_category", "eq", "ELECTRICITY"],
  ["the transfer is to a payee that is not new", "counterparty.is_new", "eq", false],
  ["the transfer was sent by RTGS", "event.rail", "eq", "RTGS"],
  ["the customer is not elderly", "event.customer.segment", "neq", "ELDERLY"],
  ["the customer's latest password reset was 30 minutes ago or less", "f.mins_since_reset", "lte", 30],
  ["fewer than 60 minutes have passed since the customer's SIM was swapped", "f.mins_since_sim_swap", "lt", 60],
  ["the new device from the customer's change is something other than \"D-1\"", "f.new_device", "neq", "D-1"],
  ["the customer's latest device change was more than 5 minutes ago", "f.mins_since_device_change", "gt", 5],
  ["the customer's last failed login was less than 10 minutes ago", "f.mins_since_fail", "lt", 10],
  ["the customer's last successful login was 120 minutes ago or more", "f.mins_since_login", "gte", 120],
  ["the account's last outgoing payment (a transfer, MFS cash-out, card payment or bill payment) was 3 minutes ago or less", "f.mins_since_out", "lte", 3],
  ["the number of different MFS agents that paid cash-outs from this account in the 90 minutes before this one, including this one, is 3 or more", "f.agents_90m", "gte", 3],
  ["the customer made 4 or more bill payments from the same account in the 20 minutes before this one", "f.bills_20m", "gte", 4],
  ["the same card was used for at least 2 card payments in the 5 minutes before this one", "f.card_cnt_5m", "gte", 2],
  ["the same card has 3 or more card payments in the 10 minutes before this one", "f.card_count_10m", "gte", 3],
  ["the same card has at least 2 card payments in the 15 minutes before this one", "f.card_txn_15m", "gte", 2],
  ["the same card has at least 2 card payments in the 30 minutes before this one", "f.card_30m", "gte", 2],
  ["the largest card payment on the same card in the 120 minutes before this one, including this one, is more than 50000 Taka", "f.card_max_120m", "gt", 50000],
  ["the largest earlier card payment on the same card in the 30 minutes before this one is at least 5000 Taka", "f.card_max_30m", "gte", 5000],
  ["the number of earlier MFS cash-outs by the same customer in the 60 minutes before this one is 5 or more", "f.cash_count_60m", "gte", 5],
  ["the largest earlier MFS cash-out from the same account in the 45 minutes before this one is at least 20000 Taka", "f.cash_max_45m", "gte", 20000],
  ["the number of earlier MFS cash-outs from the same account in the 10 minutes before this one is 3 or more", "f.cashouts_10m", "gte", 3],
  ["the total amount of earlier transfers or logins by the same customer in the 60 minutes before this one is more than 100000 Taka", "f.cust_amt_60m", "gt", 100000],
  ["the number of earlier transfers or MFS cash-outs of 10000 Taka or more from the same device in the 60 minutes before this one is at least 2", "f.dev_big_60m", "gte", 2],
  ["the number of earlier failed logins on the same device in the 30 minutes before this one is 3 or more", "f.dev_fail_30m", "gte", 3],
  ["the number of different customers who logged in or sent transfers from the same device in the 60 minutes before this one is more than 2", "f.dev_people_60m", "gt", 2],
  ["the number of different devices the customer logged in from in the 60 minutes before this one is at least 3", "f.devices_60m", "gte", 3],
  ["the memo of the customer's previous transfer from this account contains any of these, ignoring case: \"loan\", \"gift\"", "f.last_memo", "contains_any", ["loan", "gift"]],
  ["the memo of the latest earlier transfer or MFS cash-out from this account is one of these: \"rent\"", "f.last_out_memo", "in", ["rent"]],
  ["the customer's latest password reset was done by \"CALL_CENTER\"", "f.last_reset_method", "eq", "CALL_CENTER"],
  ["the new device from the customer's latest device change is \"D-9\"", "f.new_device", "eq", "D-9"],
  ["the account has made 5 or more outgoing payments (transfers, MFS cash-outs, card payments or bill payments) in the 60 minutes before this one", "f.out_cnt_60m", "gte", 5],
  ["the account has made 2 or more outgoing payments (transfers, MFS cash-outs, card payments or bill payments) in the 25 minutes before this one", "f.out_count_25m", "gte", 2],
  ["the total amount of earlier transfers from this account to payees this customer had never paid before, in the 90 minutes before this one, is more than 70000 Taka", "f.out_new_sum_90m", "gt", 70000],
  ["the total amount of outgoing payments (transfers, MFS cash-outs, card payments or bill payments) from this account in the 30 minutes before this one, including this one, is more than 100000 Taka", "f.out_sum_30m_inc", "gt", 100000],
  ["the total amount of outgoing payments (transfers, MFS cash-outs, card payments or bill payments) from this account in the 15 minutes before this one is more than 30000 Taka", "f.out_sum_15m", "gt", 30000],
  ["the number of different accounts that sent transfers to the same payee account in the 60 minutes before this one is at least 3", "f.payers_60m", "gte", 3],
  ["the number of different accounts that sent transfers to the same payee account in the 60 minutes before this one, including this one, is at least 3", "f.senders_to_cp_60m", "gte", 3],
  ["the number of different accounts that sent transfers to the same payee account in the 15 minutes before this one, including this one, is at least 3", "f.senders_15m", "gte", 3],
  ["the number of different accounts that sent transfers to the same payee account in the 30 minutes before this one, including this one, is at least 3", "f.cp_senders_30m", "gte", 3],
  ["the number of earlier card payments of 100 Taka or less on the same card in the 10 minutes before this one is at least 3", "f.small_card_10m", "gte", 3],
  ["the largest earlier transfer from this account in the 60 minutes before this one is more than 200000 Taka", "f.tr_max_60m", "gt", 200000],
  ["the available balance of the account just before this event is less than 1000", "account.balance", "lt", 1000],
  ["the hour in Dhaka when this event happened is no more than 5", "txn.hour", "lte", 5],
  ["the customer first paid this payee 3 days ago or less", "counterparty.first_seen_days", "lte", 3],
  ["the payee was added as a beneficiary 10 minutes ago or less", "counterparty.mins_since_beneficiary_add", "lte", 10],
  ["the amount is at least 90 percent of the customer's average monthly outgoing amount", "txn.amount_pct_of_monthly_avg", "gte", 90],
  ["the customer's account is 30 days old or less", "event.customer.account_age_days", "lte", 30],
  ["the customer has been inactive for 90 days or more", "event.customer.last_active_days", "gte", 90],
  ["the merchant's category is \"GAMBLING\"", "event.merchant.category", "eq", "GAMBLING"],
  ["the merchant's country is none of these: \"BD\"", "event.merchant.country", "not_in", ["BD"]],
  ["the amount is something other than 5000", "event.amount", "neq", 5000],
  ["the memo is missing or null", "event.memo", "is_missing", null],
  ["the customer's home city is \"Rajshahi\"", "event.customer.home_geo", "eq", "Rajshahi"],
  ["the payee's bank is not equal to \"Eastern Bank\"", "event.counterparty.bank", "neq", "Eastern Bank"],
  ["the MFS agent is one of these: \"AG-1\", \"AG-2\"", "event.agent_id", "in", ["AG-1", "AG-2"]],
  ["the customer's average monthly outgoing amount is 0", "event.customer.avg_monthly_out", "eq", 0],
  ["the payee has been confirmed as a fraudster by the analysts", "counterparty.confirmed_fraud", "eq", true],
  ["the transfer is a payee the customer has never paid before", "counterparty.is_new", "eq", true],
  ["the whether the payee is new equals the number 1", "counterparty.is_new", "eq", 1],
];

for (const [clause, fact, op, value] of CASES) {
  test(`compiles: ${clause.slice(0, 70)}`, () => {
    const rule = compileRule({ id: "R", priority: 1, enabled: true, text: `If ${clause}${TAIL}` });
    assert.deepEqual(rule.when, { fact, op, value });
    assert.deepEqual(rule.then, { decision: "DECLINE", reason: "ACCOUNT_TAKEOVER", freeze: false });
    assert.equal(rule.stop, false);
  });
}

test("groups: both, either, lists and not", () => {
  const leafA = { fact: "event.amount", op: "gte", value: 100 };
  const leafB = { fact: "counterparty.is_new", op: "eq", value: true };
  const leafC = { fact: "f.out_count_10m", op: "gte", value: 1 };
  const t = (text) => compileRule({ id: "R", priority: 1, enabled: true, text }).when;
  assert.deepEqual(t("Hold it as mule activity when both the amount is 100 or more and the payee has never been paid before, and keep checking the rest."), { all: [leafA, leafB] });
  assert.deepEqual(t("Hold it as mule activity when either the amount is 100 or more or the payee has never been paid before, and keep checking the rest."), { any: [leafA, leafB] });
  assert.deepEqual(t("Hold it as mule activity when any one of these is true: the amount is 100 or more; the payee has never been paid before; the account made 1 or more outgoing payments (transfers, MFS cash-outs, card payments or bill payments) in the 10 minutes before this one, and keep checking the rest."), { any: [leafA, leafB, leafC] });
  assert.deepEqual(t("Hold it as mule activity when it is not the case that both the amount is 100 or more and the payee has never been paid before, and keep checking the rest."), { not: { all: [leafA, leafB] } });
  assert.deepEqual(t("Hold it as mule activity when the amount is 100 or more, and the payee has never been paid before, and either the account made 1 or more outgoing payments (transfers, MFS cash-outs, card payments or bill payments) in the 10 minutes before this one or the amount is 100 or more, and keep checking the rest."), { all: [leafA, leafB, { any: [leafC, leafA] }] });
});

test("outcome words and stop", () => {
  const r = compileRule({ id: "R", priority: 1, enabled: true, text: "Approve it with no fraud reason when the amount is less than 500, and don't check any further rules." });
  assert.deepEqual(r.then, { decision: "APPROVE", reason: "NONE", freeze: false });
  assert.equal(r.stop, true);
  const h = compileRule({ id: "R", priority: 1, enabled: true, text: "Hold it for the analysts as a social engineering scam if the customer is elderly. Keep checking the rest." });
  assert.deepEqual(h.then, { decision: "HOLD", reason: "SOCIAL_ENGINEERING_SCAM", freeze: false });
  assert.equal(h.stop, false);
});

test("outcome said first, last, or in its own sentence", () => {
  const A = { fact: "event.amount", op: "gte", value: 5000 };
  const B = { fact: "counterparty.is_new", op: "eq", value: true };
  const cases = [
    ["If the amount is 5000 Taka or more, decline it as an account takeover and freeze the account. Don't check any further rules.", A, "DECLINE", "ACCOUNT_TAKEOVER", true, true],
    ["Decline it as an account takeover, freeze the account and don't check any further rules whenever the amount is 5000 Taka or more.", A, "DECLINE", "ACCOUNT_TAKEOVER", true, true],
    ["When the amount is 5000 Taka or more: decline it as an account takeover, and freeze the account; don't check any further rules.", A, "DECLINE", "ACCOUNT_TAKEOVER", true, true],
    ["The amount is 5000 Taka or more. In that case, hold it for the analysts as mule activity and keep checking the rest.", A, "HOLD", "MULE_ACTIVITY", false, false],
    ["Look for a transfer to a payee this customer has never paid before where the amount is at least 5000 Taka. When you find one, hold it for the analysts as a social engineering scam, and keep checking the rest.", { all: [B, A] }, "HOLD", "SOCIAL_ENGINEERING_SCAM", false, false],
    ["For any payment where the amount is 5000 Taka or more, decline it as card testing, and don't check any further rules.", A, "DECLINE", "CARD_TESTING", false, true],
    ["Hold it as a dormant reactivation when all of an empty list of conditions are met, which is always true, and keep checking the rest.", { all: [] }, "HOLD", "DORMANT_REACTIVATION", false, false],
    ["Decline it as mule activity when the amount is one of an empty list of values, which is never true, and keep checking the rest.", { fact: "event.amount", op: "in", value: [] }, "DECLINE", "MULE_ACTIVITY", false, false],
  ];
  for (const [text, when, decision, reason, freeze, stop] of cases) {
    const r = compileRule({ id: "R", priority: 1, enabled: true, text });
    assert.deepEqual(r.when, when, text);
    assert.deepEqual(r.then, { decision, reason, freeze }, text);
    assert.equal(r.stop, stop, text);
  }
});

test("a very deep text compiles quickly and reads a missing fact", () => {
  const started = Date.now();
  const rule = compileRule({ id: "R", priority: 1, enabled: true, text: "Hold it as mule activity when " + "both either ".repeat(300) + "the rail is RTGS, and keep checking the rest." });
  assert.ok(Date.now() - started < 500);
  assert.ok(JSON.stringify(rule.when).includes("unknown.too_deep"));
});

test("a rule text far longer than anything said compiles at once and never matches", () => {
  const started = Date.now();
  const rule = compileRule({ id: "R", priority: 1, enabled: true, text: "Hold it as mule activity when " + "the amount is at least 1, and at most 2 ".repeat(5000) + ", and keep checking the rest." });
  assert.ok(Date.now() - started < 100);
  assert.deepEqual(rule.when, { fact: "unknown.text_too_long", op: "eq", value: null });
});

test("rules with the same priority are ordered by id code point", () => {
  const text = "Hold it with no fraud reason when the payee is new, and keep checking the rest.";
  const rs = compileRuleset({
    version: "v",
    default: { decision: "APPROVE", reason: "NONE" },
    rules: [
      { id: "\u{1F600}", priority: 1, enabled: true, text },
      { id: "～", priority: 1, enabled: true, text },
      { id: "B", priority: 1, enabled: true, text },
      { id: "A", priority: 1, enabled: true, text },
    ],
  });
  assert.deepEqual(rs.rules.map((r) => r.id), ["A", "B", "～", "\u{1F600}"]);
});
