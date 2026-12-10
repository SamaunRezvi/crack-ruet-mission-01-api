const { SPECS, computeFeature } = require("./features");

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const isMissing = (v) => v === undefined || v === null;
const norm = (s) => s.normalize("NFC").toLowerCase();

function compareLeaf(fact, op, value) {
  if (op === "is_missing") return isMissing(fact);
  if (isMissing(fact)) return false;
  switch (op) {
    case "eq":
      return typeof fact === typeof value && fact === value;
    case "neq":
      return typeof fact === typeof value && fact !== value;
    case "gt":
      return isNum(fact) && isNum(value) && fact > value;
    case "gte":
      return isNum(fact) && isNum(value) && fact >= value;
    case "lt":
      return isNum(fact) && isNum(value) && fact < value;
    case "lte":
      return isNum(fact) && isNum(value) && fact <= value;
    case "in":
      return Array.isArray(value) && value.some((v) => typeof v === typeof fact && v === fact);
    case "not_in":
      return Array.isArray(value) && !value.some((v) => typeof v === typeof fact && v === fact);
    case "contains_any": {
      if (typeof fact !== "string" || !Array.isArray(value)) return false;
      const hay = norm(fact);
      return value.some((v) => typeof v === "string" && hay.includes(norm(v)));
    }
    default:
      return false;
  }
}

function readPath(obj, path) {
  let cur = obj;
  for (const part of path.split(".")) {
    if (cur === null || typeof cur !== "object" || Array.isArray(cur)) return undefined;
    cur = cur[part];
    if (cur === undefined) return undefined;
  }
  return cur === null ? undefined : cur;
}

// Resolves one keyword for the current event. ctx: { cur, history, view }
// view supplies session state: balance, confirmedFraud, lastBeneficiaryAdd.
function resolveFact(keyword, ctx) {
  const { cur } = ctx;
  const ev = cur.ev;
  if (keyword.startsWith("event.")) return readPath(ev, keyword.slice(6));
  if (keyword.startsWith("f.")) {
    const name = keyword.slice(2);
    if (!Object.hasOwn(SPECS, name)) return undefined;
    const v = computeFeature(name, cur, ctx.history);
    return v === null ? undefined : v;
  }
  const outgoing = ctx.view.isMoneyOut;
  const isTransfer = cur.type === "TRANSFER";
  switch (keyword) {
    case "account.balance":
      return outgoing ? ctx.view.balance : undefined;
    case "txn.hour":
      return outgoing ? cur.hour : undefined;
    case "txn.geo_is_home":
      return outgoing && typeof ev.geo === "string" ? ev.geo === ev.customer.home_geo : undefined;
    case "txn.amount_pct_of_monthly_avg":
      return outgoing
        ? Math.floor((ev.amount * 100) / Math.max(1, ev.customer.avg_monthly_out))
        : undefined;
    case "counterparty.is_new":
      return isTransfer ? ev.counterparty.first_seen === null : undefined;
    case "counterparty.first_seen_days":
      return isTransfer && ev.counterparty.first_seen !== null
        ? cur.dayNum - ctx.view.dayOf(ev.counterparty.first_seen)
        : undefined;
    case "counterparty.confirmed_fraud":
      return isTransfer ? ctx.view.fraudPayees.has(ev.counterparty.account_id) : undefined;
    case "counterparty.mins_since_beneficiary_add": {
      if (!isTransfer) return undefined;
      const added = ctx.view.lastBeneficiaryAdd(ev.customer.id, ev.counterparty.account_id);
      return added === undefined ? undefined : Math.floor((cur.sec - added) / 60);
    }
    default:
      return undefined;
  }
}

function evalCondition(cond, ctx, memo) {
  if (cond.all) return cond.all.every((c) => evalCondition(c, ctx, memo));
  if (cond.any) return cond.any.some((c) => evalCondition(c, ctx, memo));
  if (cond.not) return !evalCondition(cond.not, ctx, memo);
  if (!memo.has(cond.fact)) memo.set(cond.fact, resolveFact(cond.fact, ctx));
  return compareLeaf(memo.get(cond.fact), cond.op, cond.value);
}

const SEVERITY = { APPROVE: 0, HOLD: 1, DECLINE: 2 };

// ruleset: { default, rules: [compiled] sorted, factKeys }.
function runRules(ruleset, ctx) {
  const memo = new Map();
  const matched = [];
  for (const rule of ruleset.rules) {
    if (!evalCondition(rule.when, ctx, memo)) continue;
    matched.push(rule);
    if (rule.stop) break;
  }

  const facts = {};
  for (const key of ruleset.factKeys) {
    if (!memo.has(key)) memo.set(key, resolveFact(key, ctx));
    const v = memo.get(key);
    facts[key] = v === undefined ? null : v;
  }

  if (matched.length === 0) {
    return {
      decision: ruleset.default.decision,
      reasons: [ruleset.default.reason],
      matched: [],
      freeze: false,
      facts,
    };
  }
  const { decision, reasons } = aggregate(matched);
  return {
    decision,
    reasons,
    matched: matched.map((r) => r.id),
    freeze: decision === "DECLINE" && matched.some((r) => r.then.decision === "DECLINE" && r.then.freeze),
    facts,
  };
}

// The documents do not say how several matched rules combine. The strictest
// decision wins and every matched rule's reason is listed in evaluation order.
// Kept in one place so it can change if the organisers rule otherwise.
function aggregate(matched) {
  let top = -1;
  for (const r of matched) top = Math.max(top, SEVERITY[r.then.decision]);
  const decision = Object.keys(SEVERITY).find((d) => SEVERITY[d] === top);
  return { decision, reasons: matched.map((r) => r.then.reason) };
}

module.exports = { compareLeaf, readPath, resolveFact, runRules };
