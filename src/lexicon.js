// Maps the meaning of one clause to a keyword of the table (Rule Language 2).
// Each rule gets env = { subject, full, window, op, value } (all lowercase text)
// and returns a leaf condition or null.
const { SPECS } = require("./features");

const leaf = (fact, op, value) => ({ fact, op, value });
const has = (re, s) => re.test(s);

// Booleans said in words: negation flips the value.
const NEG = /\b(?:not|never|isn't|aren't|wasn't|weren't|hasn't|haven't|didn't|doesn't|no longer|other than|outside|away from|without)\b/;

function boolLeaf(fact, env, positive) {
  if (env.op === "is_missing") return leaf(fact, "is_missing", null);
  if ((env.op === "eq" || env.op === "neq") && env.value !== undefined) {
    return leaf(fact, env.op, env.value);
  }
  return leaf(fact, "eq", positive);
}

// ---------- feature inference ----------

function inferFeature(env) {
  const s = env.subject.replace(/\s+/g, " ");
  const win = env.window;
  const inc = /\bincluding (?:this|the current)|\bcounting (?:this|the current)|\bplus (?:this|the current)|\bas well as (?:this|the current)|\bthis (?:one|event|payment|transaction) (?:also )?counts|\bincluding itself/.test(s) ||
    /\bincluding (?:this|the current)/.test(env.full);

  const failed = /\b(?:failed|unsuccessful|unsuccessfully|did not succeed|didn't succeed|not successful|failures?)\b/.test(s);
  const okLogin = /\b(?:successful|successfully|succeeded)\b/.test(s) && !failed;
  const login = /\blog(?:in|ins|-in|ged in| in)\b|\bsign(?:ed)?[- ]in\b|\blogged\b/.test(s);
  const simSwap = /\bsim\b/.test(s);
  const pwReset = /\bpassword\b|\breset\b/.test(s);
  const devChange = /\b(?:device|phone|handset) (?:change|changes|changed|(?:was|has|had|wasn't|hasn't|hadn't)(?: not)?(?: been)? (?:changed|switched|replaced))\b|\b(?:switched|moved|changed) (?:over )?to (?:a )?(?:new|different|another) (?:device|phone|handset)\b|\bchange[ds]? (?:their|the|his|her) (?:device|phone|handset)\b|\bmoved the account\b|\bswitched (?:to )?(?:a )?(?:new )?device/.test(s);
  const outgoing = /\boutgoing\b|\b(?:sent|sends?|paid|pays?|moved|spent|spends?) out\b|\bmoney out\b|\bout of (?:the|this) account\b/.test(s);
  const transfer = /\btransfers?\b/.test(s);
  const cashout = /\bcash-?outs?\b|\bmfs\b|\bcash(?:ed|es|ing)? out\b/.test(s);
  const card = /\bcard (?:payments?|transactions?|charges?|purchases?|txns?)\b|\bcard\b/.test(s);
  const bill = /\bbills?\b/.test(s);

  const types = new Set();
  if (outgoing) ["TRANSFER", "MFS_CASHOUT", "CARD_TXN", "BILL_PAY"].forEach((t) => types.add(t));
  if (transfer) types.add("TRANSFER");
  if (cashout) types.add("MFS_CASHOUT");
  if (card) types.add("CARD_TXN");
  if (bill) types.add("BILL_PAY");
  if (login) types.add("LOGIN");
  // money sent or paid to payees is a transfer
  if (!types.size && /\bpayees?\b/.test(s) && /\b(?:sent|sends?|paid|pays?|transferred|moved)\b/.test(s) && !/\bdifferent|distinct|unique\b/.test(s)) types.add("TRANSFER");
  // money the account sent or spent, no kind named, is every outgoing payment
  if (!types.size && !/\bpayees?\b|\bdevice\b|\bcard\b/.test(s) && /\b(?:sent|sends?|spent|spends?|paid|pays?|moved)\b/.test(s)) ["TRANSFER", "MFS_CASHOUT", "CARD_TXN", "BILL_PAY"].forEach((t) => types.add(t));
  const typeKey = [...types].sort().join(",");

  // kind
  let kind = null;
  const minsSince =
    (/\bminutes?\b/.test(env.full) && /\b(?:ago|since|passed|elapsed)\b/.test(env.full)) ||
    /\btime since\b|\bhow long\b/.test(env.full) ||
    // "has had no outgoing payment for at least 10000 minutes"
    /\b(?:no|not|never|without|hasn't|haven't|hadn't)\b.*\bfor (?:(?:at least|more than|over|longer than|no less than|at most|less than|no more than) )?\d+(?: OR_MORE| OR_LESS)? minutes?\b/.test(env.full);
  if (minsSince && (!/\bnumber of\b|\bhow many\b/.test(s) || /\b(?:number of|how many) (?:full |whole )?minutes\b/.test(s))) kind = "since";
  else if (/\b(?:total|sum|combined|altogether|add up|adds up)\b/.test(s)) kind = "sum";
  else if (/\b(?:largest|biggest|highest|maximum|greatest|max)\b/.test(s)) kind = "max";
  else if (/\b(?:different|distinct|unique|separate)\b/.test(s) || (/\bagents\b/.test(s) && !/\bnumber of\b/.test(s))) kind = "distinct";
  // money compared in Taka is a sum, unless the clause counts something
  else if ((/\b(?:money|amounts?|worth)\b/.test(s) || /\d+ taka\b/.test(env.full)) && !/\b(?:number of|how many|count|times)\b/.test(s)) kind = "sum";
  else if (/\bnumber of\b|\bhow many\b|\bcount\b|\btimes\b|\b(?:payments?|transfers?|cash-?outs?|logins?|bills?|transactions?|charges?)\b/.test(s)) kind = "count";

  const key = /\baccount holder\b/.test(s)
    ? "customer"
    : /\bsame card\b|\bthe card\b|\bthis card\b|\bcard_id\b/.test(s)
    ? "card"
    : /\bsame device\b|\bthe device\b|\bthis device\b|\bdevice_id\b|\b(?:same|this|the) (?:phone|handset)\b/.test(s)
      ? "device"
      : /\bpayee\b|\brecipient\b|\bbeneficiary\b/.test(s)
        ? "payee"
        : /\bsame account\b|\bthis account\b|\bthe account\b|\bthat account\b|\bfrom the account\b/.test(s)
          ? "account"
          : /\bcustomer\b|\bthey\b|\btheir\b|\bthem\b|\bhe\b|\bshe\b|\bhis\b|\bher\b|\bhim\b|\bperson\b|\baccount holder\b|\buser\b/.test(s)
            ? "customer"
            : null;
  return { kind, typeKey, key, win, inc, failed, okLogin, login, simSwap, pwReset, devChange, s, big: false, small: false, types };
}

function tagFilter(spec) {
  if (!spec.filter) return "none";
  return spec.filter.tag || "other";
}

function specTypeKey(spec) {
  return [...spec.types].sort().join(",");
}

function featureLeaf(env) {
  const f = inferFeature(env);
  const s = f.s;

  // since-style (minutes since the latest X)
  if (f.kind === "since") {
    let name = null;
    if (f.simSwap && /\bswap/.test(s)) name = "mins_since_sim_swap";
    else if (f.pwReset && /\breset/.test(s)) name = "mins_since_reset";
    else if (f.devChange || /\bdevice\b/.test(s)) name = "mins_since_device_change";
    else if (f.login && f.failed) name = "mins_since_fail";
    else if (f.login) name = "mins_since_login";
    else if (/\boutgoing\b|\bpayment\b|\btransfer\b|\bcash-?out\b|\bcard\b|\bbill\b/.test(s)) name = "mins_since_out";
    if (name) return withCompare("f." + name, env);
  }

  // "the password was reset in the last 30 minutes" is the since keyword at most 30
  if (!env.op && f.win && !/\b(?:number of|how many|times|count)\b/.test(s)) {
    let name = null;
    if (f.simSwap && /\bswap/.test(s)) name = "mins_since_sim_swap";
    else if (f.pwReset && /\breset/.test(s)) name = "mins_since_reset";
    else if (f.devChange) name = "mins_since_device_change";
    // "the SIM was not swapped in the last 60 minutes" denies the whole clause
    if (name) return NEG.test(s) || /\bno (?:sim|password|device)\b/.test(s) ? { not: leaf("f." + name, "lte", f.win) } : leaf("f." + name, "lte", f.win);
  }

  // last memo / reset method / new device
  if (/\bmemo\b|\bnote\b/.test(s) && /\b(?:previous|earlier|last|latest|most recent|prior)\b/.test(s)) {
    const name = f.types.has("MFS_CASHOUT") || /cash-?out/.test(s) ? "last_out_memo" : "last_memo";
    return withCompare("f." + name, env);
  }
  if (f.pwReset && (/\b(?:latest|last|most recent|previous|earlier)\b/.test(s) || /^(?:the |a )?(?:password )?reset(?: method)?$/.test(s.trim())) && /\b(?:method|by|via|through|using)\b|reset/.test(s) && env.value !== null && typeof env.value !== "number") {
    return withCompare("f.last_reset_method", env);
  }
  if (/\bnew device\b/.test(s) || (/\b(?:changed to|moved to|switched to)\b/.test(s) && /\b(?:latest|last|most recent)\b/.test(s))) {
    return withCompare("f.new_device", env);
  }

  if (!f.kind || f.kind === "since" || !f.win) {
    // windowless sums etc are not in the table
    if (f.kind === "since") return null;
    if (!f.kind || !f.win) return null;
  }

  // filters
  const failedFilter = f.failed;
  const bigFilter = /BIGFILTER/i.test(env.full);
  const smallFilter = /SMALLFILTER/i.test(env.full);
  const newPayee = /\bfirst[- ]time payees?\b|\bnew payees?\b|\bnever (?:paid|sent)\b|\bnot (?:paid|sent) before\b/.test(s) && f.kind === "sum";
  let filterTag = "none";
  if (failedFilter && f.login) filterTag = "failed";
  else if (bigFilter) filterTag = "big";
  else if (smallFilter) filterTag = "small";
  else if (newPayee) filterTag = "newpayee";

  // distinct field
  let field = null;
  if (f.kind === "distinct") {
    const noun = /\b(?:different|distinct|unique|separate)\s+(?:[a-z-]+\s+){0,2}?(agents?|devices?|customers?|people|persons?|users?|accounts?|senders?|payers?)\b/.exec(s);
    const n = noun ? noun[1] : "";
    if (/^agent/.test(n) || (!n && /\bagents?\b/.test(s))) field = "agent";
    else if (/^device/.test(n)) field = "device";
    else if (/^(?:customer|people|person|user)/.test(n)) field = "customer";
    else field = "account";
    if (field === "account" && f.key === "device") field = "customer";
    // the table counts a payee's senders by account
    if (field === "customer" && f.key === "payee") field = "account";
  }

  const matches = [];
  for (const [name, spec] of Object.entries(SPECS)) {
    if (spec.agg !== f.kind && !(f.kind === "count" && spec.agg === "count")) continue;
    if (spec.agg === "since" || spec.agg === "last") continue;
    if (spec.window !== f.win) continue;
    if (tagFilter(spec) !== filterTag) continue;
    if (f.kind === "distinct" && spec.fieldTag !== field) continue;
    matches.push([name, spec]);
  }

  const typeKey = f.typeKey;
  let pool = matches.filter(([, spec]) => specTypeKey(spec) === typeKey);
  if (!pool.length && f.kind === "distinct") pool = matches;
  if (!pool.length && f.kind === "count" && f.login && f.key === "device") pool = matches.filter(([, sp]) => sp.types.includes("LOGIN"));
  if (!pool.length) return null;
  if (pool.length > 1) {
    const byInc = pool.filter(([, spec]) => !!spec.include === f.inc);
    if (byInc.length) pool = byInc;
  }
  if (pool.length > 1 && f.key) {
    const byKey = pool.filter(([, spec]) => spec.key === f.key);
    if (byKey.length) pool = byKey;
  }
  // With no key said, the clause is about the customer rather than a device.
  if (pool.length > 1 && !f.key) {
    const byCustomer = pool.filter(([, spec]) => spec.key === "customer");
    if (byCustomer.length) pool = byCustomer;
  }
  // inclusive features exist only as a named pair, prefer the exact flag
  const exact = pool.filter(([, spec]) => !!spec.include === f.inc);
  const pick = exact.length ? exact[0] : pool[0];
  if (!env.op && f.kind === "count") {
    // "made an outgoing payment in the 10 minutes before" has no number: at least 1, or 0 when denied
    if (/\b(?:no|not|never|none|without)\b/.test(s)) return leaf("f." + pick[0], "eq", 0);
    if (/\b(?:an?|any|some|one)\b/.test(s)) return leaf("f." + pick[0], "gte", 1);
  }
  return withCompare("f." + pick[0], env);
}

function withCompare(fact, env) {
  if (!env.op) return null;
  return leaf(fact, env.op, env.value);
}

// ---------- the rule list ----------

const rules = [];
const add = (fn) => rules.push(fn);

// age band and segment said in plain words ("aged 60 or more", "elderly customers")
add((env) => {
  if (typeof env.value === "string" || Array.isArray(env.value)) return null;
  const m =
    /\b(?:aged?|age band)\b.*?(18-25|26-35|36-45|46-59|60\+|60 or_more|60 or older)/.exec(env.full) ||
    /(18-25|26-35|36-45|46-59|60\+|60 or_more|60 or older)(?: years)?(?: old)? (?:age band|age group|band)/.exec(env.full);
  if (!m) return null;
  const band = m[1].startsWith("60") ? "60+" : m[1];
  return leaf("event.customer.age_band", NEG.test(env.subject) || env.op === "neq" ? "neq" : "eq", band);
});
add((env) => {
  if (typeof env.value === "string" || Array.isArray(env.value)) return null;
  const s = env.subject;
  const m = /\b(elderly|students?|salaried|business|expat[ _]family|expat|general)\b/.exec(s);
  if (!m || !/\b(?:customers?|segment|is|are|an?)\b/.test(s)) return null;
  const word = m[1].replace(/s$/, "").replace("_", " ");
  const map = { student: "STUDENT", salaried: "SALARIED", business: "BUSINESS", elderly: "ELDERLY", "expat family": "EXPAT_FAMILY", expat: "EXPAT_FAMILY", general: "GENERAL" };
  // only a denial said next to the segment counts ("is not a student"), not one about the payee
  const near = s.slice(Math.max(0, m.index - 30), m.index);
  return leaf("event.customer.segment", NEG.test(near) || env.op === "neq" ? "neq" : "eq", map[word] || map[m[1]]);
});

// counterparty.* built-ins
add((env) => {
  const s = env.subject;
  if (/\bconfirmed\b.*\bfraud|\bfraudster\b|\banalysts?\b.*\b(?:confirmed|marked|flagged)\b|\bconfirmed as fraud|\b(?:confirmed|marked|flagged)\b.*\b(?:mule|scammer|fraudster)\b/.test(s) && !/\bamount\b/.test(s)) {
    return boolLeaf("counterparty.confirmed_fraud", env, !/\b(?:not|never|hasn't|haven't|no)\b/.test(s));
  }
  return null;
});
add((env) => {
  const s = env.subject;
  const added = /\bbeneficiar/.test(s) || (/\b(?:payee|recipient)\b/.test(s) && /\badded\b/.test(s));
  if (added && /\b(?:minutes?|since|ago)\b/.test(env.full) && env.op) {
    return leaf("counterparty.mins_since_beneficiary_add", env.op, env.value);
  }
  // "the payee was added in the last 10 minutes" is at most 10
  if (added && !env.op && env.window) return leaf("counterparty.mins_since_beneficiary_add", "lte", env.window);
  return null;
});
add((env) => {
  const s = env.subject;
  if (/\bfirst paid\b|\bfirst sent\b|\bfirst seen\b|\bfirst (?:transferred|paid)\b|\bpaying this payee\b/.test(s) && /\bdays?\b/.test(env.full) && env.op) {
    return leaf("counterparty.first_seen_days", env.op, env.value);
  }
  return null;
});
add((env) => {
  const s = env.subject;
  const featureish = /\b(?:number of|how many|total|largest|different|distinct|minutes? since|sum of|count|biggest|highest)\b/.test(s);
  if (!featureish && /\bpayee\b|\brecipient\b|\bbeneficiary\b/.test(s)) {
    const notNew = /\bnot new\b|\bnot a new\b|\bisn't new\b|\bisn't a new\b|\bno longer new\b/.test(s);
    const never = !notNew && /\bnever\b|\bnew payee\b|\bis new\b|\bis a new\b|\bfirst[- ]time\b|\bfirst (?:payment|transfer)\b|\bunknown to\b|\b(?:has|have) not (?:paid|sent)\b|\bhaven't\b|\bhasn't\b/.test(s);
    const already = notNew || /\b(?:has|have|had) (?:already )?(?:paid|sent)\b|\balready (?:paid|sent)\b|\bknown payee\b|\bexisting payee\b|\bpaid before\b|(?<!un)\bknown (?:one|to (?:them|the customer|him|her))\b/.test(s);
    if (never || already) return boolLeaf("counterparty.is_new", env, never);
  }
  return null;
});

// built-in numeric/boolean facts
add((env) => {
  const s = env.subject;
  if (/\bpercent\b|%|\bpercentage\b/.test(s) && /\bmonthly\b/.test(s) && env.op) {
    return leaf("txn.amount_pct_of_monthly_avg", env.op, env.value);
  }
  return null;
});
add((env) => {
  const s = env.subject;
  if ((/\bbalance\b/.test(s) || /\bcould still spend\b|\bavailable to spend\b|\bspendable\b/.test(s)) && !/\bhold/.test(s) && env.op) {
    return leaf("account.balance", env.op, env.value);
  }
  return null;
});
add((env) => {
  const s = env.subject;
  if ((/\bhour\b|\bo'clock\b|\btime of day\b/.test(s) || /\bo'clock\b/.test(env.full)) && env.op) return leaf("txn.hour", env.op, env.value);
  return null;
});
add((env) => {
  const s = env.subject;
  if (typeof env.value === "string" || Array.isArray(env.value)) return null;
  if (/\bhome\b|\busual (?:city|district|place|location)\b|\bnormal (?:city|district)\b|\bregistered (?:city|district)\b/.test(s) && /\b(?:made|happened|done|located|sent|used|placed|carried|initiated|where|from|in|away|outside|geo|place|whether|exactly|event)\b/.test(s)) {
    if (/\bcustomer's (?:home|usual) (?:city|district)\b is\b/.test(s) && env.op) return null;
    return boolLeaf("txn.geo_is_home", env, !NEG.test(s));
  }
  return null;
});

// features. A windowed or counted clause the table does not define reads a
// missing fact, it must never fall through to a plain event field.
add((env) => {
  const found = featureLeaf(env);
  if (found) return found;
  const featureish =
    env.window !== null || /\b(?:number of|how many|total amount of|sum of|largest|biggest|highest|different|distinct)\b/.test(env.subject);
  if (!featureish) return null;
  return leaf("unknown.feature", env.op || "eq", env.value === undefined ? null : env.value);
});

// "channel" is the entry mode or the rail, whichever its values name
add((env) => {
  if (!/\bchannels?\b/.test(env.subject) || !env.op) return null;
  const vals = Array.isArray(env.value) ? env.value : [env.value];
  if (vals.length && vals.every((v) => v === "ONLINE" || v === "POS")) return leaf("event.entry_mode", env.op, env.value);
  if (vals.length && vals.every((v) => ["NPSB", "BEFTN", "RTGS", "INTERNAL"].includes(v))) return leaf("event.rail", env.op, env.value);
  return null;
});

// event.success: "the login worked", "the login did not work"
add((env) => {
  const s = env.subject;
  if (!/\blog(?:in|-in)\b.*\b(?:worked|work|succeeded|succeed|successful|failed)\b|\bwhether the login worked\b|\blogin success\b/.test(s)) return null;
  const bad = /\bfailed\b|\bunsuccessful\b/.test(s);
  return boolLeaf("event.success", env, !(NEG.test(s) || bad));
});

// event fields
const FIELD_RULES = [
  [/\baverage monthly\b|\bmonthly average\b|\bmonthly outgoing\b|\busual monthly\b|\b(?:usually|normally|typically) (?:sends?|spends?|pays?) out\b.*\b(?:a|per|each) month\b/, "event.customer.avg_monthly_out", "num"],
  [/^(?:this one|(?:this|the) (?:payment|transfer|cash-out|transaction|event)|it) (?:is|was|comes to|totals)(?: taka)?$|\bamount\b|\bworth\b|\bsum of money\b|\b(?:money|sum|cash) (?:being |that is |that was )?(?:sent|moved|paid|taken out|transferred|cashed out|spent)\b|\bsum being moved\b/, "event.amount", "num"],
  [/^(?:the customer|they|he|she) (?:sends?|sent|pays?|paid|spends?|withdraws?|takes? out|moves?)(?: out)?(?: taka)?$/, "event.amount", "num"],
  [/\bsegment\b|\b(?:student|salaried|business|elderly|expat family|general) (?:customer|customers|account|accounts|segment)\b/, "event.customer.segment", "enum:segment"],
  [/\bage band\b|\baged?\b/, "event.customer.age_band", "enum:age"],
  [/\b(?:been|banked) with the bank for\b|\bcustomer of the bank for\b|\baccount (?:is|was)? ?\d+ days old\b|\baccount age\b|\bdays since the (?:customer's )?account was opened\b|\baccount was opened\b|\baccount has existed\b/, "event.customer.account_age_days", "num"],
  [/\blast active\b|\binactive\b|\b(?:not|never) been active\b|\bhasn't been active\b|\bno activity\b|\bdormant for\b|\bdays since the customer was last active\b|\bwas last active\b/, "event.customer.last_active_days", "num"],
  [/\bhome (?:city|district|geo|location|town)\b|\busual (?:city|district|town)\b|\bregistered (?:city|district)\b/, "event.customer.home_geo", "str"],
  [/\bagent\b/, "event.agent_id", "str"],
  [/\baccount saved as (?:a )?payee\b|\bsaved payee'?s? account\b|\bbeneficiary'?s? account\b|\baccount (?:that was )?(?:saved|added) as (?:a )?beneficiary\b/, "event.beneficiary.account_id", "str"],
  [/\bsaved payee'?s? bank\b|\bbeneficiary'?s? bank\b/, "event.beneficiary.bank", "str"],
  [/\bsaved payee'?s? name\b|\bbeneficiary'?s? name\b/, "event.beneficiary.name", "str"],
  [/\bdevice before the change\b|\bold device\b|\bdevice (?:it|the account|they) moved from\b/, "event.old_device_id", "str"],
  [/\bdevice after the change\b|\bnew device'?s? id\b|\bdevice (?:it|the account|they) moved to\b/, "event.new_device_id", "str"],
  [/\bhow the password was reset\b|\breset method\b|\bmethod\b/, "event.method", "str"],
  [/\bseq of the earlier event\b|\bverdict is about\b|\bref(?:erenced)? seq\b/, "event.ref_seq", "num"],
  [/\bverdict\b/, "event.verdict", "enum:verdict"],
  [/\bdate (?:this |the )?customer first paid\b|\bfirst paid (?:this|the) payee on\b|\bfirst[- ]seen\b/, "event.counterparty.first_seen", "str"],
  [/\bmerchant'?s? country\b|\bmerchant (?:is )?(?:(?:located|based) )?(?:in|from)\b|\bcountry of the merchant\b|\bmerchant country\b/, "event.merchant.country", "str"],
  [/\bmerchant'?s? categor|\bmerchant (?:sells|type)\b|\bcategory of the merchant\b|\bmerchant categor/, "event.merchant.category", "str"],
  [/\bmerchant\b/, "event.merchant.id", "str"],
  [/\bbiller\b|\bbill category\b|\bkind of bill\b|\btype of bill\b|\bbill\b/, "event.biller_category", "str"],
  [/\bentry mode\b|\bused (?:online|at a point of sale)\b|\bpoint of sale\b|\bonline\b|\bin person\b/, "event.entry_mode", "enum:entry"],
  [/\bcard\b.*\bid\b|\bcard used\b|\bthe card\b|\bwith the card\b|\bcard\b/, "event.card_id", "str"],
  [/\bmemo\b|\bnote\b|\bnarration\b/, "event.memo", "str"],
  [/\brail\b|\bsent (?:by|over|through|via) (?:npsb|beftn|rtgs|internal)\b|\b(?:npsb|beftn|rtgs)\b/, "event.rail", "enum:rail"],
  [/\bpayee'?s? bank\b|\bbank of the payee\b|\bpayee is at\b/, "event.counterparty.bank", "str"],
  [/\bpayee'?s? name\b|\bname of the payee\b/, "event.counterparty.name", "str"],
  [/\bpayee'?s? account\b|\baccount of the payee\b|\bpayee account\b/, "event.counterparty.account_id", "str"],
  [/\bsource country\b|\bremittance (?:came|comes) from\b|\bcountry the remittance\b/, "event.source_country", "str"],
  [/\bsalary (?:was )?paid by\b|\bsalary source\b|\bpaid the salary\b/, "event.source", "str"],
  [/\bdevice\b|\bphone\b|\bhandset\b/, "event.device_id", "str"],
  [/\b(?:city|district|geo|location|place|made in|made from|made at)\b|\b(?:event|transfer|cash-out|payment|login) (?:was|is) made\b/, "event.geo", "str"],
  [/\bcustomer id\b|\bcustomer is\b|\bcustomer's id\b|^(?:the )?customer$/, "event.customer.id", "str"],
  [/\baccount\b/, "event.account_id", "str"],
];

const ENUM_WORDS = {
  segment: [
    [/\bstudents?\b/, "STUDENT"],
    [/\bsalaried\b/, "SALARIED"],
    [/\bbusiness\b/, "BUSINESS"],
    [/\belderly\b/, "ELDERLY"],
    [/\bexpat[ _]family\b|\bexpat\b/, "EXPAT_FAMILY"],
    [/\bgeneral\b/, "GENERAL"],
  ],
  rail: [
    [/\bnpsb\b/, "NPSB"],
    [/\bbeftn\b/, "BEFTN"],
    [/\brtgs\b/, "RTGS"],
    [/\binternal\b/, "INTERNAL"],
  ],
  verdict: [
    [/\bfraud\b/, "FRAUD"],
    [/\blegit(?:imate)?\b/, "LEGIT"],
  ],
  entry: [
    [/\bonline\b/, "ONLINE"],
    [/\bpoint of sale\b|\bin person\b|\bpos\b/, "POS"],
  ],
};

function enumLeaf(fact, kind, env) {
  const s = env.subject;
  const negated = NEG.test(s.replace(/\bnot\b(?= the case)/, ""));
  let word = null;
  if (kind === "enum:age") {
    const m = /\b(18-25|26-35|36-45|46-59|60\+|60 or more|60 or older)\b/.exec(s);
    if (m) word = m[1].startsWith("60") ? "60+" : m[1];
  } else {
    for (const [re, val] of ENUM_WORDS[kind.slice(5)]) if (re.test(s)) { word = val; break; }
  }
  if (typeof env.value === "string" && env.op) return leaf(fact, env.op, env.value);
  if (Array.isArray(env.value) && env.op) return leaf(fact, env.op, env.value);
  if (word) return leaf(fact, negated ? "neq" : "eq", word);
  // a value of another type ("the number 1") is compared as said
  if (env.op && env.value !== undefined) return leaf(fact, env.op, env.value);
  return null;
}

// The plain names of the event types (keyword table, Event types).
const TYPE_NAMES = [
  [/^(?:mfs cash-?out|cash-?out|mfs_cashout)$/, "MFS_CASHOUT"],
  [/^(?:card payment|card_txn)$/, "CARD_TXN"],
  [/^(?:bill payment|bill_pay)$/, "BILL_PAY"],
  [/^transfer$/, "TRANSFER"],
  [/^(?:login|log-in)$/, "LOGIN"],
  [/^(?:device change|device_change)$/, "DEVICE_CHANGE"],
  [/^(?:sim swap|sim_swap)$/, "SIM_SWAP"],
  [/^(?:password reset|password_reset)$/, "PASSWORD_RESET"],
  [/^(?:beneficiary add|beneficiary_add)$/, "BENEFICIARY_ADD"],
  [/^(?:salary credit|salary_credit)$/, "SALARY_CREDIT"],
  [/^(?:incoming remittance|remittance|remittance_in)$/, "REMITTANCE_IN"],
  [/^(?:analyst verdict|analyst_verdict)$/, "ANALYST_VERDICT"],
];
const TYPE_WORD = String.raw`(mfs cash-?out|cash-?out|mfs_cashout|card payment|card_txn|bill payment|bill_pay|transfer|login|log-in|device change|device_change|sim swap|sim_swap|password reset|password_reset|beneficiary add|beneficiary_add|salary credit|salary_credit|incoming remittance|remittance_in|remittance|analyst verdict|analyst_verdict)`;
const typeOf = (word) => {
  for (const [re, t] of TYPE_NAMES) if (re.test(word)) return t;
  return null;
};

add((env) => {
  const s = env.subject;
  const m = /\b(?:event|transaction|kind of event) type\b|\btype of (?:the )?event\b|\bkind of event\b/.exec(s);
  if (!m) return null;
  if ((typeof env.value === "string" || Array.isArray(env.value)) && env.op) return leaf("event.type", env.op, env.value);
  const w = new RegExp(String.raw`\b${TYPE_WORD}\b`).exec(s);
  if (w) return leaf("event.type", NEG.test(s) || env.op === "neq" ? "neq" : "eq", typeOf(w[1]));
  return null;
});

add((env) => {
  const s = env.subject;
  // event type said in words: "it's an MFS cash-out", "it is not a login"
  // "a transfer or a card payment", "a transfer, cash-out or card payment"
  const many = new RegExp(String.raw`^(?:it(?:'s| is| was)|this is|the event is|the transaction is)? ?(not |isn't |is not )?((?:an? )?${TYPE_WORD}(?:/(?:an? )?${TYPE_WORD})+)$`).exec(s.trim());
  if (many && !env.op) {
    const types = [...many[2].matchAll(new RegExp(TYPE_WORD, "g"))].map((x) => typeOf(x[1]));
    return leaf("event.type", many[1] ? "not_in" : "in", types);
  }
  const tm = new RegExp(String.raw`^(?:it(?:'s| is| was)|this is|the event is|the transaction is|it|this|the event|the transaction|(?:the customer|they|he|she) (?:is|are) (?:sending|making|doing|paying)|(?:the customer|they|he|she) (?:sends?|makes?|does))? ?(not |isn't |is not |wasn't |was not )?(?:an?|the) ${TYPE_WORD}$`).exec(s.trim());
  if (tm && !env.op) return leaf("event.type", tm[1] ? "neq" : "eq", typeOf(tm[2]));
  const loose = new RegExp(String.raw`^(?:it(?:'s| is)|this is|the event is|the transaction is)? ?(?:an?|the) ${TYPE_WORD}\b`).exec(s.trim());
  if (loose && !env.op && !/\b(?:npsb|beftn|rtgs|internal|sent|over|via|through|made|from|to)\b/.test(s)) {
    return leaf("event.type", "eq", typeOf(loose[1]));
  }
  return null;
});

add((env) => {
  if (env.op && /\baccount\b/.test(env.subject) && /\bdays old\b|\baccount age\b|\bwas opened\b|\bopened\b|\bhas existed\b|\bold\b/.test(env.full)) {
    return leaf("event.customer.account_age_days", env.op, env.value);
  }
  return null;
});

add((env) => {
  const s = env.subject;
  for (const [re, fact, kind] of FIELD_RULES) {
    if (!re.test(s)) continue;
    if (kind.startsWith("enum:")) {
      const l = enumLeaf(fact, kind, env);
      if (l) return l;
      continue;
    }
    if (!env.op) {
      // bare presence checks are not part of the language
      continue;
    }
    // a text field is never "more than" a number: the clause means something else
    if (kind === "str" && /^(?:gt|gte|lt|lte)$/.test(env.op)) continue;
    return leaf(fact, env.op, env.value);
  }
  return null;
});

module.exports = rules;
