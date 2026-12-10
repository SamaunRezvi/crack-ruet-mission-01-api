const test = require("node:test");
const assert = require("node:assert/strict");
const { compileRule } = require("./src/compile");

// Each clause is said the way the keyword table explains the keyword.
const CASES = [
  // features
  ["the number of different MFS agents among this account's MFS cash-outs in the 90 minutes before this one, counting this one, is 2 or more", "f.agents_90m", "gte", 2],
  ["the number of earlier bill payments from the same account in the 20 minutes before this one is at least 2", "f.bills_20m", "gte", 2],
  ["the number of earlier card payments with the same card in the 30 minutes before this one is more than 4", "f.card_30m", "gt", 4],
  ["the number of earlier card payments with the same card in the 5 minutes before this one is at least 2", "f.card_cnt_5m", "gte", 2],
  ["the number of earlier card payments with the same card in the 15 minutes before this one is 3 or more", "f.card_txn_15m", "gte", 3],
  ["the highest card payment amount on the same card in the 120 minutes before this one, including this one, is at least 20000 Taka", "f.card_max_120m", "gte", 20000],
  ["the biggest earlier card payment on the same card in the 30 minutes before this one is less than 500 Taka", "f.card_max_30m", "lt", 500],
  ["the number of earlier MFS cash-outs by this customer in the 60 minutes before this one is at least 3", "f.cash_count_60m", "gte", 3],
  ["the biggest earlier MFS cash-out from this account in the 45 minutes before this one is 25000 Taka or more", "f.cash_max_45m", "gte", 25000],
  ["the number of different sending accounts that made transfers to this payee account in the 30 minutes before this one, including this one, is at least 3", "f.cp_senders_30m", "gte", 3],
  ["the sum of the amounts of this customer's earlier transfers and logins in the 60 minutes before this one is more than 80000 Taka", "f.cust_amt_60m", "gt", 80000],
  ["the number of earlier transfers or MFS cash-outs of at least 10000 Taka from the same device in the 60 minutes before this one is 2 or more", "f.dev_big_60m", "gte", 2],
  ["the number of earlier failed logins from this device in the 30 minutes before this one is at least 2", "f.dev_fail_30m", "gte", 2],
  ["the number of different customers who logged in or made transfers on this device in the 60 minutes before this one is at least 2", "f.dev_people_60m", "gte", 2],
  ["the number of different devices this customer logged in from in the 60 minutes before this one is more than 2", "f.devices_60m", "gt", 2],
  ["the number of failed logins by this customer in the 25 minutes before this one is at least 3", "f.failed_25m", "gte", 3],
  ["the number of failed logins by this customer in the 60 minutes before this one is 5 or more", "f.failed_logins_60m", "gte", 5],
  ["the customer failed to log in at least 2 times in the 30 minutes before this event", "f.failed_logins_30m", "gte", 2],
  ["the memo of this account's most recent earlier transfer contains any of these, ignoring case: \"gift\"", "f.last_memo", "contains_any", ["gift"]],
  ["the memo of the latest earlier transfer or MFS cash-out from this account is missing or null", "f.last_out_memo", "is_missing", null],
  ["the method of the customer's most recent password reset is \"CALL_CENTER\"", "f.last_reset_method", "eq", "CALL_CENTER"],
  ["the customer's latest password reset was done by one of these: \"CALL_CENTER\", \"BRANCH\"", "f.last_reset_method", "in", ["CALL_CENTER", "BRANCH"]],
  ["the customer's latest device change was 10 minutes ago or less", "f.mins_since_device_change", "lte", 10],
  ["the customer's last failed login was 5 minutes ago or less", "f.mins_since_fail", "lte", 5],
  ["the number of minutes since the customer's last successful login is less than 3", "f.mins_since_login", "lt", 3],
  ["the minutes since this account's last outgoing payment (a transfer, MFS cash-out, card payment or bill payment) are less than 2", "f.mins_since_out", "lt", 2],
  ["the customer's password was reset 15 minutes ago or less", "f.mins_since_reset", "lte", 15],
  ["the customer's SIM was swapped more than 120 minutes ago", "f.mins_since_sim_swap", "gt", 120],
  ["the device the customer switched to in their latest device change is \"D-2\"", "f.new_device", "eq", "D-2"],
  ["the number of outgoing payments (transfers, MFS cash-outs, card payments or bill payments) from the same account in the 60 minutes before this one is at least 6", "f.out_cnt_60m", "gte", 6],
  ["the number of outgoing payments (transfers, MFS cash-outs, card payments or bill payments) from the same account in the 15 minutes before this one is at least 3", "f.out_count_15m", "gte", 3],
  ["the number of outgoing payments (transfers, MFS cash-outs, card payments or bill payments) from the same account in the 20 minutes before this one is at least 3", "f.out_count_20m", "gte", 3],
  ["the number of outgoing payments (transfers, MFS cash-outs, card payments or bill payments) from the same account in the 30 minutes before this one is at least 3", "f.out_count_30m", "gte", 3],
  ["the total amount of this account's earlier transfers to payees it had never paid before, in the 90 minutes before this one, is at least 100000 Taka", "f.out_new_sum_90m", "gte", 100000],
  ["the total amount of outgoing payments (transfers, MFS cash-outs, card payments or bill payments) from the same account in the 60 minutes before this one is more than 150000 Taka", "f.out_sum_60m", "gt", 150000],
  ["the total amount of outgoing payments (transfers, MFS cash-outs, card payments or bill payments) from the same account in the 90 minutes before this one is more than 150000 Taka", "f.out_sum_90m", "gt", 150000],
  ["the total amount of outgoing payments (transfers, MFS cash-outs, card payments or bill payments) from the same account in the 30 minutes before this one is more than 150000 Taka", "f.out_sum_30m", "gt", 150000],
  ["the number of different accounts that sent transfers to this payee account in the 60 minutes before this one is 3 or more", "f.payers_60m", "gte", 3],
  ["the number of different accounts that sent transfers to this payee account in the 15 minutes before this one, including this one, is 2 or more", "f.senders_15m", "gte", 2],
  ["the number of earlier card payments of 100 Taka or less with the same card in the 10 minutes before this one is at least 4", "f.small_card_10m", "gte", 4],
  ["the largest earlier transfer from this account in the 60 minutes before this one is at least 50000 Taka", "f.tr_max_60m", "gte", 50000],
  // built-in facts
  ["what the customer could still spend from the account just before this event is less than 2000 Taka", "account.balance", "lt", 2000],
  ["the hour a clock in Dhaka showed when the event happened is 3 or less", "txn.hour", "lte", 3],
  ["whether the place of the event is exactly the customer's usual city is false", "txn.geo_is_home", "eq", false],
  ["the amount as a percentage of the customer's average monthly outgoing amount is 300 or more", "txn.amount_pct_of_monthly_avg", "gte", 300],
  ["whether the payee is new is true", "counterparty.is_new", "eq", true],
  ["how many days ago the customer first paid this payee is 2 or less", "counterparty.first_seen_days", "lte", 2],
  ["whether the bank's analysts have confirmed this payee as a fraudster is true", "counterparty.confirmed_fraud", "eq", true],
  ["the full minutes since this customer last added this payee as a beneficiary are 30 or less", "counterparty.mins_since_beneficiary_add", "lte", 30],
  // typed values
  ["whether the payee is new equals the string \"true\"", "counterparty.is_new", "eq", "true"],
  ["the amount is the string \"7000\"", "event.amount", "eq", "7000"],
  ["the amount is equal to the number -5", "event.amount", "eq", -5],
  // event fields
  ["the customer's segment is \"EXPAT_FAMILY\"", "event.customer.segment", "eq", "EXPAT_FAMILY"],
  ["the customer's age band is 18-25", "event.customer.age_band", "eq", "18-25"],
  ["the days since the customer's account was opened are less than 30", "event.customer.account_age_days", "lt", 30],
  ["the days since the customer was last active before tonight are 200 or more", "event.customer.last_active_days", "gte", 200],
  ["the customer's usual city is none of these: \"Dhaka\", \"Rajshahi\"", "event.customer.home_geo", "not_in", ["Dhaka", "Rajshahi"]],
  ["where this event was made is \"Chittagong\"", "event.geo", "eq", "Chittagong"],
  ["the transfer rail is INTERNAL", "event.rail", "eq", "INTERNAL"],
  ["the payee's account is \"X-771\"", "event.counterparty.account_id", "eq", "X-771"],
  ["the merchant's country is something other than \"BD\"", "event.merchant.country", "neq", "BD"],
  ["the card was used at a point of sale", "event.entry_mode", "eq", "POS"],
  ["the transfer rail is one of these: RTGS, NPSB", "event.rail", "in", ["RTGS", "NPSB"]],
  ["the customer's segment is none of these: STUDENT, ELDERLY", "event.customer.segment", "not_in", ["STUDENT", "ELDERLY"]],
  ["the customer's age band is one of these: 18-25, 60+", "event.customer.age_band", "in", ["18-25", "60+"]],
  ["the amount is one of these: 100, 200 or 300", "event.amount", "in", [100, 200, 300]],
  ["the memo mentions any of 'gift', 'lottery' or 'prize'", "event.memo", "contains_any", ["gift", "lottery", "prize"]],
  ["the customer's memo contains one of \"loan\", \"refund\"", "event.memo", "contains_any", ["loan", "refund"]],
  ["the amount exceeds 50000 Taka", "event.amount", "gt", 50000],
  ["the amount is above 50000", "event.amount", "gt", 50000],
  ["the balance falls below 1000 Taka", "account.balance", "lt", 1000],
  ["the amount is 20000 Taka or above", "event.amount", "gte", 20000],
  ["the amount is up to 500 Taka", "event.amount", "lte", 500],
  ["the amount is more than 3 times the customer's monthly average", "txn.amount_pct_of_monthly_avg", "gt", 300],
  ["the amount is at least twice the monthly average", "txn.amount_pct_of_monthly_avg", "gte", 200],
  ["the payee was added less than 10 minutes ago", "counterparty.mins_since_beneficiary_add", "lt", 10],
  ["the recipient was added 30 minutes ago or less", "counterparty.mins_since_beneficiary_add", "lte", 30],
  ["the time of day is 22 or later", "txn.hour", "gte", 22],
  ["the hour is 5 or earlier", "txn.hour", "lte", 5],
  ["the password was reset in the last 30 minutes", "f.mins_since_reset", "lte", 30],
  ["the customer's SIM was swapped in the past 60 minutes", "f.mins_since_sim_swap", "lte", 60],
  ["the customer is aged 60 or older", "event.customer.age_band", "eq", "60+"],
  ["in the 60 minutes before this one, this account made 3 or more outgoing payments (transfers, MFS cash-outs, card payments or bill payments)", "f.out_cnt_60m", "gte", 3],
  ["this card was used for 3 or more earlier card payments of no more than 100 Taka each in the 10 minutes before this one", "f.small_card_10m", "gte", 3],
  ["the device saw 2 or more earlier transfers or MFS cash-outs of at least 10000 Taka each in the 60 minutes before this one", "f.dev_big_60m", "gte", 2],
  ["the customer had 2 or more failed logins in the 15 minutes before this one", "unknown.feature", "gte", 2],
  ["this card was used for 3 or more earlier card payments in the 20 minutes before this one", "unknown.feature", "gte", 3],
  ["the customer's segment is the number 1", "event.customer.segment", "eq", 1],
  ["the amount is one of these: 100, the string \"100\"", "event.amount", "in", [100, "100"]],
  ["the memo is one of these: \"rent\", null", "event.memo", "in", ["rent", null]],
  ["the number of failed logins from this phone in the 30 minutes before this one is 2 or more", "f.dev_fail_30m", "gte", 2],
  ["the number of failed logins the customer had in the 30 minutes before this one is 2 or more", "f.failed_logins_30m", "gte", 2],
  ["the customer's usual city or district is \"Dhaka\"", "event.customer.home_geo", "eq", "Dhaka"],
  ["the sum being moved is 5000 Taka or more", "event.amount", "gte", 5000],
  ["the money sent is more than 5000 Taka", "event.amount", "gt", 5000],
  ["the customer has been with the bank for less than 30 days", "event.customer.account_age_days", "lt", 30],
  ["the customer usually sends out less than 1000 Taka a month", "event.customer.avg_monthly_out", "lt", 1000],
  // the operator words of the rule language
  ["whether the payee is new equals the number 1","counterparty.is_new","eq",1],
  ["whether the payee is new equals true","counterparty.is_new","eq",true],
  ["whether the payee is new is equal to false","counterparty.is_new","eq",false],
  ["whether the payee has been confirmed as a fraudster is not equal to true","counterparty.confirmed_fraud","neq",true],
  ["whether this event's place is exactly the customer's usual city or district equals false","txn.geo_is_home","eq",false],
  ["the amount equals 5000","event.amount","eq",5000],
  ["the amount is equal to 5000 Taka","event.amount","eq",5000],
  ["the amount is not equal to 5000","event.amount","neq",5000],
  ["the rail is something other than RTGS","event.rail","neq","RTGS"],
  ["the rail is not equal to INTERNAL","event.rail","neq","INTERNAL"],
  ["the customer's segment is something other than \"STUDENT\"","event.customer.segment","neq","STUDENT"],
  ["the memo is something other than \"\"","event.memo","neq",""],
  ["the hour a clock in Dhaka showed when the event happened is 3 or more","txn.hour","gte",3],
  ["the hour on a Dhaka clock is less than 6","txn.hour","lt",6],
  ["the payee's name contains any of these, ignoring case: \"\", \"x\"","event.counterparty.name","contains_any",["","x"]],
  ["the merchant's category is none of these: \"GROCERY\"","event.merchant.category","not_in",["GROCERY"]],
  ["the merchant's country is one of these: \"BD\"","event.merchant.country","in",["BD"]],
  ["the event's place is missing or null","event.geo","is_missing",null],
  // event fields that only other event types carry must stay apart from money-event fields
  ["whether the login worked is false", "event.success", "eq", false],
  ["the device before the change is \"D-1\"", "event.old_device_id", "eq", "D-1"],
  ["the device after the change is \"D-9\"", "event.new_device_id", "eq", "D-9"],
  ["how the password was reset is \"CALL_CENTER\"", "event.method", "eq", "CALL_CENTER"],
  ["the account saved as a payee is \"X-1\"", "event.beneficiary.account_id", "eq", "X-1"],
  ["the saved payee's bank is \"City Bank\"", "event.beneficiary.bank", "eq", "City Bank"],
  ["the saved payee's name is \"Rakib\"", "event.beneficiary.name", "eq", "Rakib"],
  ["the seq of the earlier event the verdict is about is 4", "event.ref_seq", "eq", 4],
  ["the analysts' verdict is FRAUD", "event.verdict", "eq", "FRAUD"],
  ["the date this customer first paid this payee is missing or null", "event.counterparty.first_seen", "is_missing", null],
  ["the customer is \"C-1\"", "event.customer.id", "eq", "C-1"],
  ["the event type is SIM swap", "event.type", "eq", "SIM_SWAP"],
  ["it is not a bill payment", "event.type", "neq", "BILL_PAY"],
  ["it's a beneficiary add", "event.type", "eq", "BENEFICIARY_ADD"],
  ["it's an incoming remittance", "event.type", "eq", "REMITTANCE_IN"],
];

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
