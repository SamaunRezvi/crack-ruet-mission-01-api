// Features: values computed from the night's history (keyword table, Rule Language 1.6).
const OUT4 = ["TRANSFER", "MFS_CASHOUT", "CARD_TXN", "BILL_PAY"];

const KEYS = {
  account: (e) => e.account_id,
  customer: (e) => (e.customer ? e.customer.id : undefined),
  card: (e) => e.card_id,
  device: (e) => e.device_id,
  payee: (e) => (e.counterparty ? e.counterparty.account_id : undefined),
};

const amountOf = (e) => e.amount;
const accountOf = (e) => e.account_id;
const customerIdOf = (e) => (e.customer ? e.customer.id : undefined);

const tagged = (tag, fn) => Object.assign(fn, { tag });
const failedLogin = tagged("failed", (e) => e.success === false);
const okLogin = tagged("ok", (e) => e.success === true);
const bigMove = tagged("big", (e) => e.amount >= 10000);
const smallCard = tagged("small", (e) => e.amount <= 100);
const newPayee = tagged("newpayee", (e) => !e.counterparty || e.counterparty.first_seen == null);

const count = (types, key, window, extra = {}) => ({ agg: "count", types, key, window, ...extra });

const SPECS = {
  agents_90m: { agg: "distinct", types: ["MFS_CASHOUT"], key: "account", window: 90, field: (e) => e.agent_id, fieldTag: "agent", include: true },
  bills_20m: count(["BILL_PAY"], "account", 20),
  card_30m: count(["CARD_TXN"], "card", 30),
  card_cnt_5m: count(["CARD_TXN"], "card", 5),
  card_count_10m: count(["CARD_TXN"], "card", 10),
  card_max_120m: { agg: "max", types: ["CARD_TXN"], key: "card", window: 120, field: amountOf, include: true },
  card_max_30m: { agg: "max", types: ["CARD_TXN"], key: "card", window: 30, field: amountOf },
  card_txn_15m: count(["CARD_TXN"], "card", 15),
  cash_count_60m: count(["MFS_CASHOUT"], "customer", 60),
  cash_max_45m: { agg: "max", types: ["MFS_CASHOUT"], key: "account", window: 45, field: amountOf },
  cashouts_10m: count(["MFS_CASHOUT"], "account", 10),
  cp_senders_30m: { agg: "distinct", types: ["TRANSFER"], key: "payee", window: 30, field: accountOf, fieldTag: "account", include: true },
  cust_amt_60m: { agg: "sum", types: ["TRANSFER", "LOGIN"], key: "customer", window: 60, field: amountOf },
  dev_big_60m: count(["TRANSFER", "MFS_CASHOUT"], "device", 60, { filter: bigMove }),
  dev_fail_30m: count(["LOGIN"], "device", 30, { filter: failedLogin }),
  dev_people_60m: { agg: "distinct", types: ["LOGIN", "TRANSFER"], key: "device", window: 60, field: customerIdOf, fieldTag: "customer" },
  devices_60m: { agg: "distinct", types: ["LOGIN"], key: "customer", window: 60, field: (e) => e.device_id, fieldTag: "device" },
  failed_25m: count(["LOGIN"], "customer", 25, { filter: failedLogin }),
  last_memo: { agg: "last", types: ["TRANSFER"], key: "account", field: (e) => e.memo },
  last_out_memo: { agg: "last", types: ["TRANSFER", "MFS_CASHOUT"], key: "account", field: (e) => e.memo },
  last_reset_method: { agg: "last", types: ["PASSWORD_RESET"], key: "customer", field: (e) => e.method },
  mins_since_device_change: { agg: "since", types: ["DEVICE_CHANGE"], key: "customer" },
  mins_since_fail: { agg: "since", types: ["LOGIN"], key: "customer", filter: failedLogin },
  mins_since_login: { agg: "since", types: ["LOGIN"], key: "customer", filter: okLogin },
  mins_since_out: { agg: "since", types: OUT4, key: "account" },
  mins_since_reset: { agg: "since", types: ["PASSWORD_RESET"], key: "customer" },
  mins_since_sim_swap: { agg: "since", types: ["SIM_SWAP"], key: "customer" },
  new_device: { agg: "last", types: ["DEVICE_CHANGE"], key: "customer", field: (e) => e.new_device_id },
  out_cnt_60m: count(OUT4, "account", 60),
  out_new_sum_90m: { agg: "sum", types: ["TRANSFER"], key: "account", window: 90, field: amountOf, filter: newPayee },
  out_sum_30m_inc: { agg: "sum", types: OUT4, key: "account", window: 30, field: amountOf, include: true },
  payers_60m: { agg: "distinct", types: ["TRANSFER"], key: "payee", window: 60, field: accountOf, fieldTag: "account" },
  senders_15m: { agg: "distinct", types: ["TRANSFER"], key: "payee", window: 15, field: accountOf, fieldTag: "account", include: true },
  senders_to_cp_60m: { agg: "distinct", types: ["TRANSFER"], key: "payee", window: 60, field: accountOf, fieldTag: "account", include: true },
  small_card_10m: count(["CARD_TXN"], "card", 10, { filter: smallCard }),
  tr_max_60m: { agg: "max", types: ["TRANSFER"], key: "account", window: 60, field: amountOf },
};

for (const n of [20, 30, 45, 60]) {
  SPECS[`failed_logins_${n}m`] = count(["LOGIN"], "customer", n, { filter: failedLogin });
}
for (const n of [10, 15, 20, 25, 30]) {
  SPECS[`out_count_${n}m`] = count(OUT4, "account", n);
}
for (const n of [15, 30, 60, 90]) {
  SPECS[`out_sum_${n}m`] = { agg: "sum", types: OUT4, key: "account", window: n, field: amountOf };
}

const sameValue = (a, b) => typeof a === typeof b && a === b;

// history: array of { type, ev, sec } in seq order. cur: { type, ev, sec }.
function computeFeature(name, cur, history) {
  const spec = SPECS[name];
  if (!spec) return null;
  const keyOf = KEYS[spec.key];
  const curKey = keyOf(cur.ev);
  if (curKey === undefined || curKey === null) return null;

  const matches = (rec) =>
    spec.types.includes(rec.type) &&
    sameValue(keyOf(rec.ev), curKey) &&
    (!spec.filter || spec.filter(rec.ev));
  const inWindow = (rec) =>
    rec.sec >= cur.sec - spec.window * 60 && rec.sec <= cur.sec;

  if (spec.agg === "since" || spec.agg === "last") {
    for (let i = history.length - 1; i >= 0; i--) {
      const rec = history[i];
      if (!matches(rec)) continue;
      if (spec.agg === "since") return Math.floor((cur.sec - rec.sec) / 60);
      const value = spec.field(rec.ev);
      return value === undefined ? null : value;
    }
    return null;
  }

  const pool = history.filter((rec) => matches(rec) && inWindow(rec));
  if (spec.include && matches(cur)) pool.push(cur);

  if (spec.agg === "count") return pool.length;
  if (spec.agg === "distinct") {
    const seen = [];
    for (const rec of pool) {
      const v = spec.field(rec.ev);
      if (v === undefined || v === null) continue;
      if (!seen.some((s) => sameValue(s, v))) seen.push(v);
    }
    return seen.length;
  }
  const values = pool.map((rec) => spec.field(rec.ev)).filter((v) => typeof v === "number");
  if (spec.agg === "sum") return values.reduce((a, b) => a + b, 0);
  if (spec.agg === "max") return values.length ? Math.max(...values) : null;
  return null;
}

module.exports = { SPECS, computeFeature };
