const test = require("node:test");
const assert = require("node:assert/strict");
const { compileRule } = require("./src/compile");

const CASES = require("./test/fixtures/clauses");

for (const [clause, fact, op, value] of CASES) {
  test(`reads: ${clause.slice(0, 80)}`, () => {
    const rule = compileRule({
      id: "R",
      priority: 1,
      enabled: true,
      text: `Hold it for the analysts as mule activity when ${clause}, and keep checking the rest.`,
    });
    assert.deepEqual(rule.when, { fact, op, value });
  });
}

test("reads a range with both ends included", () => {
  const rule = compileRule({ id: "R", priority: 1, enabled: true, text: "Hold it as card testing when the hour is between 0 and 5, and keep checking the rest." });
  assert.deepEqual(rule.when, { all: [{ fact: "txn.hour", op: "gte", value: 0 }, { fact: "txn.hour", op: "lte", value: 5 }] });
});

test("reads a reason code said directly", () => {
  const rule = compileRule({ id: "R", priority: 1, enabled: true, text: "Decline it with reason CARD_TESTING when the amount is more than 5, and keep checking the rest." });
  assert.equal(rule.then.reason, "CARD_TESTING");
  assert.deepEqual(rule.when, { fact: "event.amount", op: "gt", value: 5 });
});

test("reads two comparisons on one subject", () => {
  const rule = compileRule({ id: "R", priority: 1, enabled: true, text: "Hold it as card testing when the transaction hour is at least 1 and at most 4, and keep checking the rest." });
  assert.deepEqual(rule.when, { all: [{ fact: "txn.hour", op: "gte", value: 1 }, { fact: "txn.hour", op: "lte", value: 4 }] });
  const either = compileRule({ id: "R", priority: 1, enabled: true, text: "Hold it as card testing when the amount is less than 10 or more than 90000, and keep checking the rest." });
  assert.deepEqual(either.when, { any: [{ fact: "event.amount", op: "lt", value: 10 }, { fact: "event.amount", op: "gt", value: 90000 }] });
});

test("reads a kind said together with its amount", () => {
  const rule = compileRule({ id: "R", priority: 1, enabled: true, text: "Hold it as mule activity when it is a transfer of more than 30000 Taka, and keep checking the rest." });
  assert.deepEqual(rule.when, { all: [{ fact: "event.type", op: "eq", value: "TRANSFER" }, { fact: "event.amount", op: "gt", value: 30000 }] });
});

const whenOf = (text) => compileRule({ id: "R", priority: 1, enabled: true, text }).when;
const NEW = { fact: "counterparty.is_new", op: "eq", value: true };
const RTGS = { fact: "event.rail", op: "eq", value: "RTGS" };
const SMALL = { fact: "event.amount", op: "lt", value: 100 };

test("keeps a group that comes before another clause", () => {
  assert.deepEqual(whenOf("Hold it as mule activity when either the rail is RTGS or the amount is less than 100, and the payee is new, and keep checking the rest."), { all: [{ any: [RTGS, SMALL] }, NEW] });
  assert.deepEqual(whenOf("Hold it as mule activity when both the rail is RTGS and the amount is less than 100, or the payee is new, and keep checking the rest."), { any: [{ all: [RTGS, SMALL] }, NEW] });
});

test("keeps a clause that comes before a group header", () => {
  assert.deepEqual(whenOf("Hold it as mule activity when the payee is new and any one of these is true: the rail is RTGS, the amount is less than 100. Keep checking the rest."), { all: [NEW, { any: [RTGS, SMALL] }] });
  assert.deepEqual(whenOf("Hold it as mule activity when the payee is new, or all three of these hold: the rail is RTGS, the amount is less than 100, the payee is new. Keep checking the rest."), { any: [NEW, { all: [RTGS, SMALL, NEW] }] });
  assert.deepEqual(whenOf("Hold it as mule activity when the payee is new and it is not the case that all of these are met: the rail is RTGS, the amount is less than 100. Keep checking the rest."), { all: [NEW, { not: { all: [RTGS, SMALL] } }] });
});

test("not covers only the clause or group it is said over", () => {
  assert.deepEqual(whenOf("Hold it as mule activity when it is not the case that the rail is RTGS, and the payee is new, and keep checking the rest."), { all: [{ not: RTGS }, NEW] });
  assert.deepEqual(whenOf("Hold it as mule activity when it is not the case that all of these are met: the rail is RTGS, the amount is less than 100. Keep checking the rest."), { not: { all: [RTGS, SMALL] } });
  assert.deepEqual(whenOf("Hold it as mule activity when it is not the case that either the rail is RTGS or the amount is less than 100, and the payee is new, and keep checking the rest."), { all: [{ not: { any: [RTGS, SMALL] } }, NEW] });
});

test("a header inside a list takes the rest of the list", () => {
  assert.deepEqual(whenOf("Hold it as mule activity when all of these are met: the payee is new, any one of these: the rail is RTGS, the amount is less than 100. Keep checking the rest."), { all: [NEW, { any: [RTGS, SMALL] }] });
});

test("words that only lead into the decision are not conditions", () => {
  assert.deepEqual(whenOf("If the rail is RTGS, the desk wants you to hold it as mule activity and keep checking the rest."), RTGS);
  assert.deepEqual(whenOf("In case the rail is RTGS, you should hold it as a dormant reactivation, then keep checking the rest."), RTGS);
});

test("a lead-in like 'This applies when' is not a clause", () => {
  assert.deepEqual(whenOf("Hold it as mule activity and keep checking the rest. This applies when the rail is RTGS."), RTGS);
  assert.deepEqual(whenOf("Hold it as mule activity and keep checking the rest. The rule fires if the rail is RTGS."), RTGS);
});

test("every way of saying whether this event counts", () => {
  const B = "the number of different accounts that sent transfers to this payee account in the 60 minutes before this one";
  const S = "the total amount of outgoing payments (transfers, MFS cash-outs, card payments or bill payments) from the same account in the 30 minutes before this one";
  const tail = ", and keep checking the rest.";
  const cases = [
    [`${B}, this one included, is 3 or more`, "f.senders_to_cp_60m"],
    [`${B}, with this one counted too, is 3 or more`, "f.senders_to_cp_60m"],
    [`${B} (this transfer also counts) is 3 or more`, "f.senders_to_cp_60m"],
    [`${B}, including this one, is 3 or more`, "f.senders_to_cp_60m"],
    [`${B}, not counting this one, is 3 or more`, "f.payers_60m"],
    [`${B}, excluding this one, is 3 or more`, "f.payers_60m"],
    [`${B} is 3 or more`, "f.payers_60m"],
    [`${S}, this one included, is 3 or more`, "f.out_sum_30m_inc"],
    [`${S}, plus this payment, is 3 or more`, "f.out_sum_30m_inc"],
    [`${S}, not counting this one, is 3 or more`, "f.out_sum_30m"],
  ];
  for (const [clause, fact] of cases) {
    assert.deepEqual(whenOf(`Hold it as mule activity when ${clause}${tail}`), { fact, op: "gte", value: 3 }, clause);
  }
});

test("every way of saying a window", () => {
  for (const w of ["in the 45 minutes before this event", "during the 45 minutes before this event", "over the 45 minutes before this one", "within the 45 minutes before this one", "in the 45-minute window before this one", "in the past 45 minutes"]) {
    assert.deepEqual(whenOf(`Hold it as an account takeover when the number of failed logins by this customer ${w} is 2 or more, and keep checking the rest.`), { fact: "f.failed_logins_45m", op: "gte", value: 2 }, w);
  }
});

test("the four kinds of outgoing payment said in any shape", () => {
  for (const k of [
    "outgoing payments (a transfer, an MFS cash-out, a card payment or a bill payment)",
    "outgoing payments, meaning transfers, MFS cash-outs, card payments or bill payments,",
    "outgoing payments - transfers, MFS cash-outs, card payments and bill payments -",
    "transfers, MFS cash-outs, card payments or bill payments",
    "outgoing payments, whether transfers, MFS cash-outs, card payments or bill payments,",
  ]) {
    assert.deepEqual(whenOf(`Hold it as mule activity when the number of ${k} from the same account in the 20 minutes before this one is at least 2, and keep checking the rest.`), { fact: "f.out_count_20m", op: "gte", value: 2 }, k);
  }
});

test("a leading kind of event limits the rule to it", () => {
  assert.deepEqual(whenOf("For card payments: if the amount is more than 5000 Taka, decline it as card testing. Don't check any further rules."), { all: [{ fact: "event.type", op: "eq", value: "CARD_TXN" }, { fact: "event.amount", op: "gt", value: 5000 }] });
  assert.deepEqual(whenOf("For MFS cash-outs only, when the amount is more than 5000 Taka, hold it as mule activity and keep checking the rest."), { all: [{ fact: "event.type", op: "eq", value: "MFS_CASHOUT" }, { fact: "event.amount", op: "gt", value: 5000 }] });
  assert.deepEqual(whenOf("Hold it as mule activity when this one is more than 5000 Taka, and keep checking the rest."), { fact: "event.amount", op: "gt", value: 5000 });
  assert.deepEqual(whenOf("Hold it as a dormant reactivation when the customer now sends a transfer of at least 20000 Taka, and keep checking the rest."), { all: [{ fact: "event.type", op: "eq", value: "TRANSFER" }, { fact: "event.amount", op: "gte", value: 20000 }] });
});

test("conditions spread over several sentences add up", () => {
  const ELDERLY = { fact: "event.customer.segment", op: "eq", value: "ELDERLY" };
  assert.deepEqual(whenOf("Look at transfers to a payee the customer has never paid before. If the customer is elderly, hold it as a social engineering scam and keep checking the rest."), { all: [NEW, ELDERLY] });
  assert.deepEqual(whenOf("The customer is elderly. The payee is new. Hold it as a social engineering scam and keep checking the rest."), { all: [ELDERLY, NEW] });
  assert.deepEqual(whenOf("Two things must be true. First, the customer is elderly. Second, the payee is new. Then hold it as a social engineering scam and keep checking the rest."), { all: [ELDERLY, NEW] });
  assert.deepEqual(whenOf("Hold it as a social engineering scam when the customer is elderly. The payee must also be new. Keep checking the rest."), { all: [ELDERLY, NEW] });
  assert.deepEqual(whenOf("Any one of these is enough. The customer is elderly. The payee is new. Hold it as a social engineering scam and keep checking the rest."), { any: [ELDERLY, NEW] });
  assert.deepEqual(whenOf("If any one of these is true: the rail is RTGS, the amount is less than 100. The payee is new. Hold it as mule activity and keep checking the rest."), { all: [{ any: [RTGS, SMALL] }, NEW] });
});

test("every published enum value with is and is not, quoted or plain", () => {
  const items = [
    ["the customer's age band", "event.customer.age_band", ["18-25", "26-35", "36-45", "46-59", "60+"]],
    ["the customer's segment", "event.customer.segment", ["STUDENT", "SALARIED", "BUSINESS", "ELDERLY", "EXPAT_FAMILY", "GENERAL"]],
    ["the rail", "event.rail", ["NPSB", "BEFTN", "RTGS", "INTERNAL"]],
    ["the entry mode", "event.entry_mode", ["ONLINE", "POS"]],
  ];
  const words = [["is", "eq"], ["is not", "neq"], ["is not equal to", "neq"], ["is something other than", "neq"]];
  for (const [subject, fact, values] of items) {
    for (const v of values) {
      for (const [w, op] of words) {
        for (const said of [v, `"${v}"`]) {
          assert.deepEqual(whenOf(`Hold it as mule activity when ${subject} ${w} ${said}, and keep checking the rest.`), { fact, op, value: v }, `${subject} ${w} ${said}`);
        }
      }
    }
  }
});

test("every comparison word on every kind of numeric subject", () => {
  const subjects = [
    ["the amount", "event.amount"],
    ["the account balance", "account.balance"],
    ["the hour a clock in Dhaka showed", "txn.hour"],
    ["the amount as a percent of the customer's monthly average", "txn.amount_pct_of_monthly_avg"],
    ["the number of days since the customer first paid this payee", "counterparty.first_seen_days"],
    ["the minutes since the customer last added this payee as a beneficiary", "counterparty.mins_since_beneficiary_add"],
    ["the number of failed logins by this customer in the 60 minutes before this one", "f.failed_logins_60m"],
    ["the number of minutes since the customer's latest SIM swap", "f.mins_since_sim_swap"],
    ["the total amount of outgoing payments (transfers, MFS cash-outs, card payments or bill payments) from the same account in the 15 minutes before this one", "f.out_sum_15m"],
    ["the largest earlier transfer from this account in the 60 minutes before this one", "f.tr_max_60m"],
    ["the days since the customer's account was opened", "event.customer.account_age_days"],
    ["the customer's average monthly outgoing amount", "event.customer.avg_monthly_out"],
  ];
  const forms = [
    ["is 7 or more", "gte", 7], ["is at least 7", "gte", 7], ["is 7 or less", "lte", 7], ["is no more than 7", "lte", 7],
    ["is more than 7", "gt", 7], ["is less than 7", "lt", 7], ["is 7", "eq", 7], ["equals 7", "eq", 7],
    ["is not equal to 7", "neq", 7], ["is something other than 7", "neq", 7], ["is 7 Taka or more", "gte", 7],
    ["is less than 7 minutes", "lt", 7], ["is -7 or less", "lte", -7],
  ];
  for (const [subject, fact] of subjects) {
    for (const [words, op, value] of forms) {
      assert.deepEqual(whenOf(`Hold it as mule activity when ${subject} ${words}, and keep checking the rest.`), { fact, op, value }, `${subject} ${words}`);
    }
  }
});

test("a kind with its amount said in a relative clause", () => {
  assert.deepEqual(whenOf("Hold it as mule activity when it's a transfer whose amount is at least 50000 Taka, and keep checking the rest."), { all: [{ fact: "event.type", op: "eq", value: "TRANSFER" }, { fact: "event.amount", op: "gte", value: 50000 }] });
  assert.deepEqual(whenOf("Hold it as mule activity when it's an MFS cash-out with an amount of more than 20000 Taka, and keep checking the rest."), { all: [{ fact: "event.type", op: "eq", value: "MFS_CASHOUT" }, { fact: "event.amount", op: "gt", value: 20000 }] });
});

test("hold used as a verb in a group header is not the decision", () => {
  const rule = (text) => compileRule({ id: "R", priority: 1, enabled: true, text });
  let r = rule("All of these must hold: the rail is RTGS, the payee is new. Decline it as mule activity and keep checking the rest.");
  assert.equal(r.then.decision, "DECLINE");
  assert.deepEqual(r.when, { all: [RTGS, NEW] });
  r = rule("When both of these hold, the rail is RTGS and the payee is new, approve it with no fraud reason and don't check any further rules.");
  assert.equal(r.then.decision, "APPROVE");
  assert.deepEqual(r.when, { all: [RTGS, NEW] });
  r = rule("If any one of these holds, the rail is RTGS or the payee is new, hold it as mule activity and keep checking the rest.");
  assert.equal(r.then.decision, "HOLD");
  assert.deepEqual(r.when, { any: [RTGS, NEW] });
});

test("words around the outcome never become clauses", () => {
  const rule = (text) => compileRule({ id: "R", priority: 1, enabled: true, text });
  const cases = [
    ["If the rail is RTGS, decline it as mule activity, also freeze the account, and do not check any further rules after this one.", "DECLINE", true, true],
    ["If the rail is RTGS, decline it as mule activity and freeze the account; after that, don't check any further rules.", "DECLINE", true, true],
    ["If the rail is RTGS, decline it as mule activity but keep checking the rest of the rules.", "DECLINE", false, false],
    ["If the rail is RTGS, then keep checking the rest, but first decline it as mule activity.", "DECLINE", false, false],
    ["Decline it as mule activity when the rail is RTGS; freeze the account too, and don't check any further rules.", "DECLINE", true, true],
  ];
  for (const [text, decision, freeze, stop] of cases) {
    const r = rule(text);
    assert.deepEqual(r.when, RTGS, text);
    assert.deepEqual([r.then.decision, r.then.freeze, r.stop], [decision, freeze, stop], text);
  }
});

test("a lead word in the middle of a sentence keeps the negation after it", () => {
  assert.deepEqual(whenOf("If the rail is RTGS, decline it as mule activity, provided it is not the case that the amount is less than 100, and keep checking the rest."), { all: [RTGS, { not: SMALL }] });
  assert.deepEqual(whenOf("Decline it as mule activity when the rail is RTGS, but only if it is not the case that the payee is new. Keep checking the rest."), { all: [RTGS, { not: NEW }] });
});

test("a quoted value keeps every character exactly as said", () => {
  const apostrophe = "Rahim" + String.fromCharCode(0x2019) + "s Store";
  const dashed = "A" + String.fromCharCode(0x2013) + "B";
  const decomposed = "Cafe" + String.fromCharCode(0x301);
  for (const v of [apostrophe, dashed, decomposed]) {
    assert.deepEqual(whenOf(`Hold it as mule activity when the payee's name is "${v}", and keep checking the rest.`), { fact: "event.counterparty.name", op: "eq", value: v });
  }
  const curly = String.fromCharCode(0x201c) + "Dhaka" + String.fromCharCode(0x201d);
  assert.deepEqual(whenOf(`Hold it as mule activity when where this event was made is ${curly}, and keep checking the rest.`), { fact: "event.geo", op: "eq", value: "Dhaka" });
});

test("no fraud reason said in other forms", () => {
  for (const text of ["Approve it, no fraud reason, when the rail is RTGS, and keep checking the rest.", "Approve it for no fraud reason when the rail is RTGS, and keep checking the rest.", "Approve it with no fraud reason when the rail is RTGS, and keep checking the rest."]) {
    const r = compileRule({ id: "R", priority: 1, enabled: true, text });
    assert.equal(r.then.reason, "NONE", text);
    assert.deepEqual(r.when, RTGS, text);
  }
});

test("a transfer with its amount and its payee is three clauses", () => {
  assert.deepEqual(
    whenOf("Decline it as a dormant reactivation and keep checking the rest when the customer was last active 180 days or more before tonight and sends a transfer of 30000 Taka or more to a payee they have never paid before."),
    { all: [{ fact: "event.customer.last_active_days", op: "gte", value: 180 }, { all: [{ fact: "event.type", op: "eq", value: "TRANSFER" }, { fact: "event.amount", op: "gte", value: 30000 }, NEW] }] }
  );
});

test("a restatement after meaning replaces the vaguer words before it", () => {
  assert.deepEqual(
    whenOf("Hold it as a dormant reactivation when the account has been dormant, meaning the customer was last active 180 days or more before tonight, and keep checking the rest."),
    { fact: "event.customer.last_active_days", op: "gte", value: 180 }
  );
});

test("so long as after a clause keeps that clause", () => {
  assert.deepEqual(whenOf("Hold it as mule activity when the rail is RTGS, so long as the payee is new, and keep checking the rest."), { all: [RTGS, NEW] });
});

test("or after and and before only compare when a number comes first", () => {
  assert.deepEqual(whenOf("Hold it as mule activity when the rail is RTGS and before that the payee is new, and keep checking the rest."), { all: [RTGS, NEW] });
  assert.deepEqual(whenOf("Hold it as mule activity when the hour is 22 or later, and keep checking the rest."), { fact: "txn.hour", op: "gte", value: 22 });
  assert.deepEqual(whenOf("Hold it as mule activity when the amount is 500 Taka or under, and keep checking the rest."), { fact: "event.amount", op: "lte", value: 500 });
});

test("a clause that opens with the kind of customer is the segment and the rest", () => {
  const ELDERLY = { fact: "event.customer.segment", op: "eq", value: "ELDERLY" };
  assert.deepEqual(whenOf("Hold it as mule activity when an elderly customer's transfer goes to a payee they have never paid before, and keep checking the rest."), { all: [ELDERLY, NEW] });
  assert.deepEqual(whenOf("Hold it as mule activity when an elderly customer sends a transfer of more than 5000 Taka, and keep checking the rest."), { all: [ELDERLY, { all: [{ fact: "event.type", op: "eq", value: "TRANSFER" }, { fact: "event.amount", op: "gt", value: 5000 }] }] });
  assert.deepEqual(whenOf("Hold it as mule activity when a student sends more than 5000 Taka, and keep checking the rest."), { all: [{ fact: "event.customer.segment", op: "eq", value: "STUDENT" }, { fact: "event.amount", op: "gt", value: 5000 }] });
});

test("the kind as the subject, a one-value contains, and a payee's different customers", () => {
  const AMT = (op, value) => ({ fact: "event.amount", op, value });
  const TR = { fact: "event.type", op: "eq", value: "TRANSFER" };
  const h = (c) => whenOf(`Hold it as mule activity when ${c}, and keep checking the rest.`);
  assert.deepEqual(h("the payment is more than 5000 Taka"), AMT("gt", 5000));
  assert.deepEqual(h("the transfer is more than 5000 Taka"), { all: [TR, AMT("gt", 5000)] });
  assert.deepEqual(h("the card payment is at least 100 Taka"), { all: [{ fact: "event.type", op: "eq", value: "CARD_TXN" }, AMT("gte", 100)] });
  assert.deepEqual(h("the transfer from an elderly customer is more than 5000 Taka"), { all: [{ fact: "event.customer.segment", op: "eq", value: "ELDERLY" }, { all: [TR, AMT("gt", 5000)] }] });
  assert.deepEqual(h('the payee name contains "Lottery"'), { fact: "event.counterparty.name", op: "contains_any", value: ["Lottery"] });
  assert.deepEqual(h('the memo does not mention "gift"'), { not: { fact: "event.memo", op: "contains_any", value: ["gift"] } });
  assert.deepEqual(h("the payee account has received money from 5 or more different customers in the last 60 minutes"), { fact: "f.payers_60m", op: "gte", value: 5 });
  assert.deepEqual(h('the cash-out was made in "Dhaka"').fact, "event.geo");
});

test("missing said plainly, N times a monthly outflow, and no payment for N minutes", () => {
  const h = (c) => whenOf(`Hold it for the analysts with no fraud reason when ${c}, and keep checking the rest.`);
  assert.deepEqual(h("the memo is missing"), { fact: "event.memo", op: "is_missing", value: null });
  assert.deepEqual(h("the memo is null"), { fact: "event.memo", op: "is_missing", value: null });
  assert.deepEqual(h("the memo is not missing"), { not: { fact: "event.memo", op: "is_missing", value: null } });
  assert.deepEqual(h("the customer's age band is not known"), { fact: "event.customer.age_band", op: "is_missing", value: null });
  assert.deepEqual(h("the amount is 5 times the customer's usual monthly outflow or more"), { fact: "txn.amount_pct_of_monthly_avg", op: "gte", value: 500 });
  assert.deepEqual(h("the account has had no outgoing payment for at least 10000 minutes"), { fact: "f.mins_since_out", op: "gte", value: 10000 });
  assert.deepEqual(h("the customer has not logged in for more than 30 minutes"), { fact: "f.mins_since_login", op: "gt", value: 30 });
});

test("a kind with its size said without a lead, after a verb, or with other words", () => {
  const AMT = (op, value) => ({ fact: "event.amount", op, value });
  const T = (value) => ({ fact: "event.type", op: "eq", value });
  const h = (c) => whenOf(`Hold it with no fraud reason when ${c}, and keep checking the rest.`);
  assert.deepEqual(h("a card payment of more than 20000 Taka is made"), { all: [T("CARD_TXN"), AMT("gt", 20000)] });
  assert.deepEqual(h("it is a card payment above 20000 Taka"), { all: [T("CARD_TXN"), AMT("gt", 20000)] });
  assert.deepEqual(h("it is a transfer over 20000 Taka"), { all: [T("TRANSFER"), AMT("gt", 20000)] });
  assert.deepEqual(h("the customer pays a bill of more than 5000 Taka"), { all: [T("BILL_PAY"), AMT("gt", 5000)] });
  assert.deepEqual(h("the customer cashes out more than 5000 Taka"), { all: [T("MFS_CASHOUT"), AMT("gt", 5000)] });
  assert.deepEqual(h("a card payment of 100 Taka or less was made in the last 10 minutes"), { fact: "f.small_card_10m", op: "gte", value: 1 });
  // a text field is never ordered against a number
  assert.ok(h("there was a card payment of 100 Taka or less before this one").fact.startsWith("unknown."));
});

test("a sentence that only names the kind limits the whole rule", () => {
  const TR = { fact: "event.type", op: "eq", value: "TRANSFER" };
  const AMT = { fact: "event.amount", op: "gt", value: 5000 };
  assert.deepEqual(whenOf("Look at transfers only. Hold it as mule activity when the amount is more than 5000 Taka, and keep checking the rest."), { all: [AMT, TR] });
  assert.deepEqual(whenOf("Hold it as mule activity when the amount is more than 5000 Taka, and keep checking the rest. This applies to transfers only."), { all: [AMT, TR] });
  assert.deepEqual(whenOf("This rule is only about cash-outs. Hold it as mule activity when the amount is more than 5000 Taka, and keep checking the rest."), { all: [AMT, { fact: "event.type", op: "eq", value: "MFS_CASHOUT" }] });
  assert.deepEqual(whenOf("Look at transfers only. Any one of these is enough. The amount is more than 5000 Taka. The payee is new. Hold it as mule activity and keep checking the rest."), { all: [TR, { any: [AMT, NEW] }] });
});

test("values joined by or and nor are a list, none of these denies them all", () => {
  const h = (c) => whenOf(`Hold it for the analysts with no fraud reason when ${c}, and keep checking the rest.`);
  const GEO = (op) => ({ fact: "event.geo", op, value: ["Dhaka", "Chittagong"] });
  assert.deepEqual(h('the city is "Dhaka" or "Chittagong"'), GEO("in"));
  assert.deepEqual(h('the city is either "Dhaka" or "Chittagong"'), GEO("in"));
  assert.deepEqual(h('the city is neither "Dhaka" nor "Chittagong"'), GEO("not_in"));
  assert.deepEqual(h('the city is not "Dhaka" and not "Chittagong"'), GEO("not_in"));
  assert.deepEqual(h('the memo mentions "gift" or "prize" or "lottery"'), { fact: "event.memo", op: "contains_any", value: ["gift", "prize", "lottery"] });
  assert.deepEqual(h("the customer's age band is 18-25 or 26-35"), { fact: "event.customer.age_band", op: "in", value: ["18-25", "26-35"] });
  const NOT_ANY = { not: { any: [NEW, { fact: "event.amount", op: "gt", value: 5000 }] } };
  assert.deepEqual(h("none of these hold: the payee is new, the amount is more than 5000 Taka"), NOT_ANY);
  assert.deepEqual(h("neither the payee is new nor the amount is more than 5000 Taka"), NOT_ANY);
  assert.deepEqual(h('the city is "Dhaka" or the payee is new'), { any: [{ fact: "event.geo", op: "eq", value: "Dhaka" }, NEW] });
});

test("kinds of customer joined by or and nor are a segment list", () => {
  const h = (c) => whenOf(`Hold it for the analysts with no fraud reason when ${c}, and keep checking the rest.`);
  const SEG = (op, value) => ({ fact: "event.customer.segment", op, value });
  assert.deepEqual(h("the customer is a student or salaried"), SEG("in", ["STUDENT", "SALARIED"]));
  assert.deepEqual(h("the customer is not a student and not elderly"), SEG("not_in", ["STUDENT", "ELDERLY"]));
  assert.deepEqual(h("the customer is neither a student nor elderly"), SEG("not_in", ["STUDENT", "ELDERLY"]));
  assert.deepEqual(h("the customer is elderly or the amount is more than 5 Taka"), { any: [SEG("eq", "ELDERLY"), { fact: "event.amount", op: "gt", value: 5 }] });
});

test("windows in hours, cashed out, sent out and sent to new payees", () => {
  const h = (c) => whenOf(`Hold it as mule activity when ${c}, and keep checking the rest.`);
  assert.deepEqual(h("this device has been used by 3 or more different customers in the last hour"), { fact: "f.dev_people_60m", op: "gte", value: 3 });
  assert.deepEqual(h("the biggest card payment on this card in the past 2 hours is at least 50000 Taka"), { fact: "f.card_max_120m", op: "gte", value: 50000 });
  assert.deepEqual(h("the SIM was swapped less than 2 hours ago"), { fact: "f.mins_since_sim_swap", op: "lt", value: 120 });
  assert.deepEqual(h("the password was reset in the last half hour"), { fact: "f.mins_since_reset", op: "lte", value: 30 });
  assert.deepEqual(h("the hour of the day is at least 1"), { fact: "txn.hour", op: "gte", value: 1 });
  assert.deepEqual(h("the account has cashed out at least 3 times in the last 10 minutes"), { fact: "f.cashouts_10m", op: "gte", value: 3 });
  assert.deepEqual(h("the customer cashed out 4 or more times in the last hour"), { fact: "f.cash_count_60m", op: "gte", value: 4 });
  assert.deepEqual(h("the account has sent out more than 50000 Taka in total during the last 30 minutes"), { fact: "f.out_sum_30m", op: "gt", value: 50000 });
  assert.deepEqual(h("the amount sent to new payees from this account in the last 90 minutes adds up to more than 50000 Taka"), { fact: "f.out_new_sum_90m", op: "gt", value: 50000 });
});

test("a merchant located in, not active for N days, a payee added in a window", () => {
  const h = (c) => whenOf(`Hold it with no fraud reason when ${c}, and keep checking the rest.`);
  assert.deepEqual(h('the merchant is in "AE"'), { fact: "event.merchant.country", op: "eq", value: "AE" });
  assert.deepEqual(h('the merchant is located in "AE"'), { fact: "event.merchant.country", op: "eq", value: "AE" });
  assert.deepEqual(h('the merchant is "M-1"'), { fact: "event.merchant.id", op: "eq", value: "M-1" });
  assert.deepEqual(h("the customer has not been active for at least 180 days"), { fact: "event.customer.last_active_days", op: "gte", value: 180 });
  assert.deepEqual(h("the beneficiary was added in the last 10 minutes"), { fact: "counterparty.mins_since_beneficiary_add", op: "lte", value: 10 });
});

test("other ways to say stop, go on, freeze and not freeze", () => {
  const out = (t) => { const r = compileRule({ id: "r", text: t }); return [r.when, r.then.freeze, r.stop]; };
  const base = "Decline it as an account takeover when the payee is new";
  assert.deepEqual(out(`${base}, and stop checking further rules.`), [NEW, false, true]);
  assert.deepEqual(out(`${base}, and skip the remaining rules.`), [NEW, false, true]);
  assert.deepEqual(out(`${base}; no further rules should be checked.`), [NEW, false, true]);
  assert.deepEqual(out(`${base}, and move on to the next rule.`), [NEW, false, false]);
  assert.deepEqual(out(`${base}, freezing the account, and don't check any further rules.`), [NEW, true, true]);
  assert.deepEqual(out(`${base}, but do not freeze the account, and don't check any further rules.`), [NEW, false, true]);
  assert.deepEqual(out(`${base}. Freeze the account. Don't check any further rules.`), [NEW, true, true]);
});

test("money the account sent with no kind named is every outgoing payment", () => {
  const h = (c) => whenOf(`Hold it with no fraud reason when ${c}, and keep checking the rest.`);
  assert.deepEqual(h("the account has sent more than 30000 Taka in the last 30 minutes"), { fact: "f.out_sum_30m", op: "gt", value: 30000 });
  assert.deepEqual(h("counting this one, the account has sent more than 30000 Taka in the last 30 minutes"), { fact: "f.out_sum_30m_inc", op: "gt", value: 30000 });
  assert.deepEqual(h("the account has sent more than 30000 Taka in the last 30 minutes, this payment included"), { fact: "f.out_sum_30m_inc", op: "gt", value: 30000 });
  assert.deepEqual(h("3 or more different accounts have sent money to this payee in the last 60 minutes"), { fact: "f.payers_60m", op: "gte", value: 3 });
});

test("a denied event in a window is the denial of the whole clause", () => {
  const h = (c) => whenOf(`Hold it with no fraud reason when ${c}, and keep checking the rest.`);
  assert.deepEqual(h("the SIM was not swapped in the last 60 minutes"), { not: { fact: "f.mins_since_sim_swap", op: "lte", value: 60 } });
  assert.deepEqual(h("there was no SIM swap in the last 60 minutes"), { not: { fact: "f.mins_since_sim_swap", op: "lte", value: 60 } });
  assert.deepEqual(h("the password has not been reset in the last 30 minutes"), { not: { fact: "f.mins_since_reset", op: "lte", value: 30 } });
  assert.deepEqual(h("the customer did not change their device in the last 60 minutes"), { not: { fact: "f.mins_since_device_change", op: "lte", value: 60 } });
  assert.deepEqual(h("the SIM was swapped in the last 60 minutes"), { fact: "f.mins_since_sim_swap", op: "lte", value: 60 });
  assert.deepEqual(h("it isn't a card payment"), { fact: "event.type", op: "neq", value: "CARD_TXN" });
});

test("numbers with separators, decimals, and the unit said first", () => {
  const h = (c) => whenOf(`Hold it with no fraud reason when ${c}, and keep checking the rest.`);
  const AMT = (op, value) => ({ fact: "event.amount", op, value });
  assert.deepEqual(h("the amount is at least 30,000 Taka"), AMT("gte", 30000));
  assert.deepEqual(h("the amount is at least 1,00,000 Taka"), AMT("gte", 100000));
  assert.deepEqual(h("the amount is at least 1,000,000 Taka"), AMT("gte", 1000000));
  assert.deepEqual(h("the amount is at least Tk 30000"), AMT("gte", 30000));
  assert.deepEqual(h("the amount is at least Tk. 30,000"), AMT("gte", 30000));
  assert.deepEqual(h("the amount is at least BDT 30000"), AMT("gte", 30000));
  assert.deepEqual(h("the amount is more than 30000.50 Taka"), AMT("gt", 30000.5));
  assert.deepEqual(h("the hour is one of 10,20"), { fact: "txn.hour", op: "in", value: [10, 20] });
});

test("numbers in words, short minutes, within N minutes and N minutes before this one", () => {
  const h = (c) => whenOf(`Hold it with no fraud reason when ${c}, and keep checking the rest.`);
  assert.deepEqual(h("there were three or more failed logins for the customer in the last 25 minutes"), { fact: "f.failed_25m", op: "gte", value: 3 });
  assert.deepEqual(h("the customer had at least five failed logins in the last 25 mins"), { fact: "f.failed_25m", op: "gte", value: 5 });
  assert.deepEqual(h("the SIM was swapped in the last sixty minutes"), { fact: "f.mins_since_sim_swap", op: "lte", value: 60 });
  assert.deepEqual(h("the amount is at least twenty-five thousand Taka"), { fact: "event.amount", op: "gte", value: 25000 });
  assert.deepEqual(h("the amount is at least one lakh Taka"), { fact: "event.amount", op: "gte", value: 100000 });
  assert.deepEqual(h("the SIM was swapped within 60 minutes"), { fact: "f.mins_since_sim_swap", op: "lte", value: 60 });
  assert.deepEqual(h("the SIM was swapped no more than 60 minutes before this payment"), { fact: "f.mins_since_sim_swap", op: "lte", value: 60 });
  assert.deepEqual(h('the memo is "five thousand"'), { fact: "event.memo", op: "eq", value: "five thousand" });
  assert.deepEqual(whenOf("Two things must be true. The payee is new. The amount is at least 5000 Taka. Hold it with no fraud reason and keep checking the rest."), { all: [NEW, { fact: "event.amount", op: "gte", value: 5000 }] });
});

test("weeks, months and years are days, a window of days is an age at most that", () => {
  const h = (c) => whenOf(`Hold it with no fraud reason when ${c}, and keep checking the rest.`);
  const AGE = (op, value) => ({ fact: "event.customer.account_age_days", op, value });
  assert.deepEqual(h("the account was opened in the last 7 days"), AGE("lte", 7));
  assert.deepEqual(h("the account is less than a week old"), AGE("lt", 7));
  assert.deepEqual(h("the account is less than 2 weeks old"), AGE("lt", 14));
  assert.deepEqual(h("the account is newer than 30 days"), AGE("lt", 30));
  assert.deepEqual(h("the customer has been with the bank for less than 1 year"), AGE("lt", 365));
  assert.deepEqual(h("the customer was last active more than 6 months ago"), { fact: "event.customer.last_active_days", op: "gt", value: 180 });
  assert.deepEqual(h("the customer first paid this payee in the last 2 days"), { fact: "counterparty.first_seen_days", op: "lte", value: 2 });
  assert.deepEqual(h("the payee was first seen less than 3 days ago"), { fact: "counterparty.first_seen_days", op: "lt", value: 3 });
  assert.deepEqual(h("the customer usually sends out less than 1000 Taka a month"), { fact: "event.customer.avg_monthly_out", op: "lt", value: 1000 });
});

test("other words for a device change", () => {
  const h = (c) => whenOf(`Hold it with no fraud reason when ${c}, and keep checking the rest.`);
  const DC = { fact: "f.mins_since_device_change", op: "lte", value: 30 };
  assert.deepEqual(h("the device changed in the last 30 minutes"), DC);
  assert.deepEqual(h("the customer switched to a new phone in the last 30 minutes"), DC);
  assert.deepEqual(h("the device was not changed in the last 30 minutes"), { not: DC });
  assert.deepEqual(h("the customer changed to a different device less than 30 minutes ago"), { fact: "f.mins_since_device_change", op: "lt", value: 30 });
});

test("brackets around a whole clause are only brackets", () => {
  const h = (c) => whenOf(`Hold it with no fraud reason when ${c}, and keep checking the rest.`);
  assert.deepEqual(whenOf("If (the amount is 30000 Taka or more) then hold it for the analysts with no fraud reason and keep checking the rest."), { fact: "event.amount", op: "gte", value: 30000 });
  assert.deepEqual(h("the amount is (at least) 5000 Taka"), { fact: "event.amount", op: "gte", value: 5000 });
  assert.deepEqual(h("the payee is new (never paid before)"), NEW);
});

test("every other way to say a bound reads as the published words", () => {
  const op = (c) => { const w = whenOf(`Hold it with no fraud reason when the amount is ${c}, and keep checking the rest.`); return [w.fact, w.op, w.value]; };
  const cases = [
    ["greater than or equal to 5000 Taka", "gte"], ["equal to or more than 5000 Taka", "gte"],
    ["less than or equal to 5000 Taka", "lte"], ["equal to or less than 5000 Taka", "lte"],
    [">= 5000 Taka", "gte"], ["> 5000 Taka", "gt"], ["<= 5000 Taka", "lte"], ["< 5000", "lt"], ["= 5000", "eq"], ["!= 5000", "neq"],
    ["not below 5000 Taka", "gte"], ["not above 5000 Taka", "lte"], ["not under 5000 Taka", "gte"], ["not over 5000 Taka", "lte"],
    ["at or above 5000 Taka", "gte"], ["at or below 5000 Taka", "lte"], ["a minimum of 5000 Taka", "gte"], ["a maximum of 5000 Taka", "lte"],
    ["higher than 5000 Taka", "gt"], ["lower than 5000 Taka", "lt"], ["no lower than 5000 Taka", "gte"], ["no higher than 5000 Taka", "lte"],
    ["anything but 5000 Taka", "neq"], ["precisely 5000 Taka", "eq"],
  ];
  for (const [c, want] of cases) assert.deepEqual(op(c), ["event.amount", want, 5000], c);
});

test("clock times are the hour of the day", () => {
  const h = (c) => whenOf(`Hold it with no fraud reason when ${c}, and keep checking the rest.`);
  const HR = (op, value) => ({ fact: "txn.hour", op, value });
  assert.deepEqual(h("the payment happens at or after 23:00"), HR("gte", 23));
  assert.deepEqual(h("the payment happens after 11 pm"), HR("gte", 23));
  assert.deepEqual(h("it happens before 5 am"), HR("lt", 5));
  assert.deepEqual(h("it happens between midnight and 4 am"), { all: [HR("gte", 0), HR("lte", 4)] });
  assert.deepEqual(h("it is made between 1:00 and 4:59"), { all: [HR("gte", 1), HR("lte", 4)] });
  assert.deepEqual(h("it happens at 5 am or earlier"), HR("lte", 5));
});

test("a person's age stays in years, an account's age in years is days", () => {
  const h = (c) => whenOf(`Hold it with no fraud reason when ${c}, and keep checking the rest.`);
  const OLD = { fact: "event.customer.age_band", op: "eq", value: "60+" };
  assert.deepEqual(h("the customer is 60 years or older"), OLD);
  assert.deepEqual(h("the customer is aged 60 years or more"), OLD);
  assert.deepEqual(h("the customer is over 60"), OLD);
  assert.deepEqual(h("the customer is aged 60 or over"), OLD);
  assert.deepEqual(h("the account is 2 years old or less"), { fact: "event.customer.account_age_days", op: "lte", value: 730 });
  assert.deepEqual(h("the customer has been with the bank for less than 1 year"), { fact: "event.customer.account_age_days", op: "lt", value: 365 });
});

test("a kind of customer doing a kind of payment, and the fallback when the rest is unknown", () => {
  const ELDERLY = { fact: "event.customer.segment", op: "eq", value: "ELDERLY" };
  const TR = { fact: "event.type", op: "eq", value: "TRANSFER" };
  assert.deepEqual(whenOf('If an elderly customer is sending a transfer and the memo contains any of these, ignoring case: "otp", "lottery", "prize", hold it for the analysts as a social engineering scam. Keep checking the rest.'), { all: [{ all: [ELDERLY, TR] }, { fact: "event.memo", op: "contains_any", value: ["otp", "lottery", "prize"] }] });
  assert.deepEqual(whenOf("Hold it as mule activity when the customer is sending a transfer, and keep checking the rest."), TR);
  assert.deepEqual(whenOf("Hold it as mule activity when they make a cash-out, and keep checking the rest."), { fact: "event.type", op: "eq", value: "MFS_CASHOUT" });
});

test("a segment denial is only the one said next to it, no memo, the reset method", () => {
  const h = (c) => whenOf(`Hold it with no fraud reason when ${c}, and keep checking the rest.`);
  const ELDERLY = { fact: "event.customer.segment", op: "eq", value: "ELDERLY" };
  assert.deepEqual(h("the customer is elderly and has never paid this payee"), { all: [ELDERLY, NEW] });
  assert.deepEqual(h("the customer isn't in the elderly segment"), { fact: "event.customer.segment", op: "neq", value: "ELDERLY" });
  assert.deepEqual(h("there is no memo"), { fact: "event.memo", op: "is_missing", value: null });
  assert.deepEqual(h('the reset was done by "SMS"'), { fact: "f.last_reset_method", op: "eq", value: "SMS" });
  assert.deepEqual(h("the reset happened in the last 30 minutes"), { fact: "f.mins_since_reset", op: "lte", value: 30 });
});

test("items marked 1) or a), dash bullets after a colon, and as well as", () => {
  const AMT = { fact: "event.amount", op: "gte", value: 20000 };
  assert.deepEqual(whenOf("Hold it as mule activity and keep checking the rest when all of these are true: 1) the payee is new, 2) the amount is at least 20000 Taka, 3) it's a transfer."), { all: [NEW, AMT, { fact: "event.type", op: "eq", value: "TRANSFER" }] });
  assert.deepEqual(whenOf("Hold it as mule activity and keep checking the rest when all of these are true: - the payee is new - the amount is at least 20000 Taka."), { all: [NEW, AMT] });
  assert.deepEqual(whenOf("Hold it as mule activity when the payee is new as well as the amount being at least 20000 Taka, and keep checking the rest."), { all: [NEW, AMT] });
  assert.deepEqual(whenOf("Hold it as mule activity when any one of these is true: a) the payee is new, b) the amount is at least 20000 Taka. Keep checking the rest."), { any: [NEW, AMT] });
});

test("a word that appears in the memo is a one-value contains", () => {
  const h = (c) => whenOf(`Hold it with no fraud reason when ${c}, and keep checking the rest.`);
  const URGENT = { fact: "event.memo", op: "contains_any", value: ["urgent"] };
  assert.deepEqual(h('the memo has "urgent" in it'), URGENT);
  assert.deepEqual(h('the word "urgent" appears in the memo'), URGENT);
  assert.deepEqual(h('the memo includes the word "urgent"'), URGENT);
});

test("the decision said in the passive, and a rule that opens with the payment it is about", () => {
  const r = (t) => { const x = compileRule({ id: "r", text: t }); return [x.when, x.then.decision, x.then.freeze, x.stop]; };
  const T = (value) => ({ fact: "event.type", op: "eq", value });
  assert.deepEqual(r("Any payment of at least 100000 Taka should be held for the analysts with no fraud reason, and keep checking the rest."), [{ fact: "event.amount", op: "gte", value: 100000 }, "HOLD", false, false]);
  assert.deepEqual(r("Transfers of more than 50000 Taka to a new payee are held as mule activity; keep checking the rest."), [{ all: [T("TRANSFER"), { fact: "event.amount", op: "gt", value: 50000 }, NEW] }, "HOLD", false, false]);
  assert.deepEqual(r("Every card payment of more than 20000 Taka is declined as card testing and the account is frozen; don't check any further rules."), [{ all: [T("CARD_TXN"), { fact: "event.amount", op: "gt", value: 20000 }] }, "DECLINE", true, true]);
  assert.deepEqual(r("If the payee is new, the payment should be held for the analysts as mule activity, and keep checking the rest."), [NEW, "HOLD", false, false]);
  assert.deepEqual(r("When the amount is at least 70000 Taka, it must be held for the analysts with no fraud reason, and keep checking the rest."), [{ fact: "event.amount", op: "gte", value: 70000 }, "HOLD", false, false]);
});

test("a channel is the entry mode or the rail, whichever its values name", () => {
  const h = (c) => whenOf(`Hold it with no fraud reason when ${c}, and keep checking the rest.`);
  assert.deepEqual(h("the channel is ONLINE or POS"), { fact: "event.entry_mode", op: "in", value: ["ONLINE", "POS"] });
  assert.deepEqual(h("the channel is not ONLINE"), { fact: "event.entry_mode", op: "neq", value: "ONLINE" });
  assert.deepEqual(h("the payment channel is one of NPSB, RTGS"), { fact: "event.rail", op: "in", value: ["NPSB", "RTGS"] });
});

test("more ways to say a new or known payee, and counterparty for payee", () => {
  const h = (c) => whenOf(`Hold it with no fraud reason when ${c}, and keep checking the rest.`);
  const KNOWN = { fact: "counterparty.is_new", op: "eq", value: false };
  assert.deepEqual(h("it is the first payment to this payee"), NEW);
  assert.deepEqual(h("the payee is unknown to the customer"), NEW);
  assert.deepEqual(h("the counterparty is new"), NEW);
  assert.deepEqual(h("the payee is a known one"), KNOWN);
  assert.deepEqual(h('the counterparty\'s bank is "City Bank"'), { fact: "event.counterparty.bank", op: "eq", value: "City Bank" });
  assert.deepEqual(h("the memo is unknown"), { fact: "event.memo", op: "is_missing", value: null });
});

test("3x, half of, and what the customer usually sends in a month", () => {
  const h = (c) => whenOf(`Hold it with no fraud reason when ${c}, and keep checking the rest.`);
  const PCT = (op, value) => ({ fact: "txn.amount_pct_of_monthly_avg", op, value });
  assert.deepEqual(h("the amount is over 3x the customer's monthly average"), PCT("gt", 300));
  assert.deepEqual(h("the amount is more than half of the monthly average"), PCT("gt", 50));
  assert.deepEqual(h("the amount is at least 150 percent of what the customer usually sends in a month"), PCT("gte", 150));
});

test("unless, except when and but not when deny their clause", () => {
  const NOT_SMALL = { not: { fact: "event.amount", op: "lt", value: 1000 } };
  assert.deepEqual(whenOf("Hold it as mule activity when the payee is new, unless the amount is less than 1000 Taka, and keep checking the rest."), { all: [NEW, NOT_SMALL] });
  assert.deepEqual(whenOf("Hold it as mule activity when the payee is new except when the amount is less than 1000 Taka, and keep checking the rest."), { all: [NEW, NOT_SMALL] });
  assert.deepEqual(whenOf("Unless the customer is a student, hold it with no fraud reason when the amount is at least 50000 Taka, and keep checking the rest."), { all: [{ not: { fact: "event.customer.segment", op: "eq", value: "STUDENT" } }, { fact: "event.amount", op: "gte", value: 50000 }] });
  assert.deepEqual(whenOf("Hold it with no fraud reason when the amount is at least 50000 Taka but not when the customer is salaried, and keep checking the rest."), { all: [{ fact: "event.amount", op: "gte", value: 50000 }, { not: { fact: "event.customer.segment", op: "eq", value: "SALARIED" } }] });
});

test("a lone quoted value after outside, away from or not says not equal", () => {
  const h = (c) => whenOf(`Hold it with no fraud reason when ${c}, and keep checking the rest.`);
  const GEO = (op) => ({ fact: "event.geo", op, value: "Dhaka" });
  assert.deepEqual(h('the payment is made outside "Dhaka"'), GEO("neq"));
  assert.deepEqual(h('the payment is not made in "Dhaka"'), GEO("neq"));
  assert.deepEqual(h('the payment is made away from "Dhaka"'), GEO("neq"));
  assert.deepEqual(h('the payment is made in "Dhaka"'), GEO("eq"));
});

test("present, set and has a value are the opposite of missing", () => {
  const h = (c) => whenOf(`Hold it with no fraud reason when ${c}, and keep checking the rest.`);
  const MISSING = { fact: "event.memo", op: "is_missing", value: null };
  assert.deepEqual(h("the memo is present"), { not: MISSING });
  assert.deepEqual(h("the memo has a value"), { not: MISSING });
  assert.deepEqual(h("the memo is not empty"), { not: MISSING });
  assert.deepEqual(h("the memo is not present"), MISSING);
});

test("agents counted without the word different are still distinct agents", () => {
  const h = (c) => whenOf(`Hold it with no fraud reason when ${c}, and keep checking the rest.`);
  assert.deepEqual(h("the account has used more than 2 agents in the last 90 minutes"), { fact: "f.agents_90m", op: "gt", value: 2 });
  assert.deepEqual(h("the account cashed out 3 or more times in the last 10 minutes"), { fact: "f.cashouts_10m", op: "gte", value: 3 });
});

test("a list of event kinds is one of those types", () => {
  const h = (c) => whenOf(`Hold it with no fraud reason when ${c}, and keep checking the rest.`);
  const TYPE = (op, value) => ({ fact: "event.type", op, value });
  assert.deepEqual(h('the event type is one of "TRANSFER", "CARD_TXN"'), TYPE("in", ["TRANSFER", "CARD_TXN"]));
  assert.deepEqual(h("the event type is TRANSFER or CARD_TXN"), TYPE("in", ["TRANSFER", "CARD_TXN"]));
  assert.deepEqual(h("it is a transfer or a card payment"), TYPE("in", ["TRANSFER", "CARD_TXN"]));
  assert.deepEqual(h("it is a transfer, cash-out or card payment"), TYPE("in", ["TRANSFER", "MFS_CASHOUT", "CARD_TXN"]));
  assert.deepEqual(h("it is not a transfer or a cash-out"), TYPE("not_in", ["TRANSFER", "MFS_CASHOUT"]));
  assert.deepEqual(h('the kind of event is none of "BILL_PAY", "CARD_TXN"'), TYPE("not_in", ["BILL_PAY", "CARD_TXN"]));
  assert.deepEqual(h("it is a transfer, a cash-out, or a card payment and the amount is at least 5000 Taka"), { all: [TYPE("in", ["TRANSFER", "MFS_CASHOUT", "CARD_TXN"]), { fact: "event.amount", op: "gte", value: 5000 }] });
});

test("a label, a quote around the whole text, priority notes and ! are not part of the rule", () => {
  const body = "Hold it as mule activity when the payee is new, and keep checking the rest.";
  for (const t of [`Rule 7: ${body}`, `R-7 - ${body}`, `Rule R-ATO: ${body}`, `3. ${body}`, `"${body}"`, body.replace(/\.$/, "!"), body.replace(/\.$/, " (priority 5).")]) {
    assert.deepEqual(whenOf(t), NEW, t);
  }
  assert.deepEqual(whenOf('Hold it as mule activity when the memo is "R-7: x", and keep checking the rest.'), { fact: "event.memo", op: "eq", value: "R-7: x" });
});

test("other words for the three decisions", () => {
  const d = (w, r) => { const x = compileRule({ id: "r", text: `${w} when the payee is new, and keep checking the rest.`.replace(/^/, "") }); return x.then.decision; };
  for (const w of ["Put it on hold", "Send it to the analysts", "Flag it for review"]) assert.equal(d(w), "HOLD", w);
  for (const w of ["Reject it", "Block it"]) assert.equal(d(w), "DECLINE", w);
  for (const w of ["Allow it", "Let it through", "Approve this payment"]) assert.equal(d(w), "APPROVE", w);
  assert.deepEqual(whenOf("Block it as card testing when the payee is new, and keep checking the rest."), NEW);
});

test("and and or with no grouping word: and binds tighter", () => {
  const AMT = { fact: "event.amount", op: "gte", value: 5000 };
  const ELD = { fact: "event.customer.segment", op: "eq", value: "ELDERLY" };
  assert.deepEqual(whenOf("Hold it with no fraud reason when the payee is new and the amount is at least 5000 Taka or the customer is elderly, and keep checking the rest."), { any: [{ all: [NEW, AMT] }, ELD] });
  assert.deepEqual(whenOf("Hold it with no fraud reason when the customer is elderly or the payee is new and the amount is at least 5000 Taka, and keep checking the rest."), { any: [ELD, { all: [NEW, AMT] }] });
});
