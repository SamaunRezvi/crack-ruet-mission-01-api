// Turns the desk's spoken rules into exact rules (Rule Language 1.7).
// Hand-written, no model and no network, so every compile is instant and repeatable.
const { SPECS } = require("./features");

const NEVER = { fact: "unknown.never", op: "eq", value: 0 };

// ---------- text preparation ----------

function prepare(raw) {
  let s = String(raw).normalize("NFC");
  s = s.replace(/[\u201C\u201D\u201E\u00AB\u00BB]/g, '"').replace(/[\u2018\u2019]/g, "'");
  s = s.replace(/[\u2013\u2014]/g, "-");
  const quotes = [];
  // Quoted strings become placeholders so their words never read as grammar.
  s = s.replace(/"([^"]*)"/g, (_, body) => {
    quotes.push(body);
    return ` Q${quotes.length - 1}Q `;
  });
  s = s.replace(
    /,?\s*(?:and\s+)?(?:on top of (?:both of |all of |each of )?(?:those|these|that|them|this)|in addition to (?:both of |all of )?(?:those|these|that|them)|in addition|additionally|as well as (?:both of )?(?:those|these|that))\b,?\s*/gi,
    " , and "
  );
  // A parenthesis only lists the kinds an outgoing payment can be, so its
  // commas and "or" must not split the clause.
  s = s.replace(/\(([^)]*)\)/g, (_, inner) =>
    ` ${inner.replace(/\s*,\s*/g, "/").replace(/\s+or\s+/gi, "/").replace(/\s+and\s+/gi, "/")} `
  );
  return { text: s.replace(/\s+/g, " ").trim(), quotes };
}

const WORD_NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

// ---------- outcome ----------

const REASON_PHRASES = [
  [/\bas an? account[- ]takeover\b/i, "ACCOUNT_TAKEOVER"],
  [/\bas an? mule activity\b|\bas mule activity\b/i, "MULE_ACTIVITY"],
  [/\bas an? social engineering scam\b|\bas social engineering scam\b/i, "SOCIAL_ENGINEERING_SCAM"],
  [/\bas card testing\b|\bas an? card testing\b/i, "CARD_TESTING"],
  [/\bas an? dormant reactivation\b|\bas dormant reactivation\b/i, "DORMANT_REACTIVATION"],
  [/\bwith no fraud reason\b|\bwith no reason\b/i, "NONE"],
];

function extractOutcome(sentence) {
  const out = { decision: null, reason: null, freeze: false, stop: null };
  let s = sentence;
  const cut = (re, fn) => {
    const m = re.exec(s);
    if (!m) return false;
    fn(m);
    s = s.slice(0, m.index) + " , " + s.slice(m.index + m[0].length);
    return true;
  };

  cut(/(?:\band\s+)?\bdo(?:es)? not check any further rules\b|(?:\band\s+)?\bdon't check any further rules\b|(?:\band\s+)?\bdo not check any further rules\b/i, () => {
    out.stop = true;
  });
  cut(/(?:\band\s+)?\bkeep checking the rest\b|(?:\band\s+)?\bkeep checking the other rules\b|(?:\band\s+)?\bcontinue checking the rest\b/i, () => {
    out.stop = false;
  });
  cut(/(?:\band\s+)?\bfreeze (?:the|that|this) account\b/i, () => {
    out.freeze = true;
  });
  for (const [re, reason] of REASON_PHRASES) {
    if (cut(re, () => (out.reason = reason))) break;
  }
  cut(/\b(approve|hold|decline)\s+(?:it|the (?:payment|transaction|transfer|event))\b(?:\s+for the analysts)?/i, (m) => {
    out.decision = m[1].toUpperCase().replace("APPROVE", "APPROVE");
  });
  if (!out.decision) {
    cut(/\b(approve|hold|decline)\b(?:\s+for the analysts)?/i, (m) => {
      out.decision = m[1].toUpperCase();
    });
  }
  return { out, rest: s };
}

const FILLER_ONLY =
  /^(?:[,;:.\s]|\b(?:and|then|once|that|matches|it|does|if|so|in|case|when|whenever|also|the|rule|this|is|met|are|all|of|them|true|fires|applies)\b)*$/i;

function splitSentences(text) {
  return text.split(/(?<=[.!?])\s+(?=[A-Z])/).map((x) => x.trim()).filter(Boolean);
}

function splitRule(text) {
  const outcome = { decision: null, reason: null, freeze: false, stop: null };
  const condParts = [];
  for (const sentence of splitSentences(text)) {
    const { out, rest } = extractOutcome(sentence);
    for (const key of ["decision", "reason", "stop"]) if (out[key] !== null && outcome[key] === null) outcome[key] = out[key];
    if (out.freeze) outcome.freeze = true;
    const cleaned = rest.replace(/\bfor the analysts\b/gi, " ");
    if (!FILLER_ONLY.test(cleaned)) condParts.push(cleaned);
  }
  return { outcome, condText: condParts.join(" ") };
}

function tidyCondition(s) {
  let t = s.replace(/\s*,\s*(?:,\s*)+/g, ", ").replace(/\s+/g, " ").trim();
  for (;;) {
    const before = t;
    t = t
      .replace(/^[\s,.;:]+|[\s,.;:]+$/g, "")
      .replace(/^(?:if|when|whenever|where|once|in case|provided that|so long as|as long as|for any event where|every time|in the case where)\b[\s,]*/i, "")
      .replace(/^(?:then|and)\b[\s,]*/i, "")
      .replace(/[\s,]*\b(?:then|and|but|so)\s*$/i, "")
      .replace(/^[\s,.;:]+|[\s,.;:]+$/g, "");
    if (t === before) break;
  }
  return t;
}

// ---------- condition structure ----------

const NUMBER_WORDS = "(?:two|three|four|five|six|seven|eight|nine|ten|\\d+)";
const ALL_HEADER = new RegExp(
  `^(?:all of (?:these|the following)(?: conditions)?(?: (?:are|must be) (?:true|met))?|every one of these|each of these|all ${NUMBER_WORDS} of these|${NUMBER_WORDS} things(?: (?:come|are|happen)(?: together| true)?)?(?: at (?:the )?same time)?|these ${NUMBER_WORDS} things|the following ${NUMBER_WORDS} things|all of the following)\\s*[:\\-]\\s*`,
  "i"
);
const ANY_HEADER = /^(?:any one of these|any of these|any one of the following|at least one of these|one or more of these|any one of)\s*[:\-]\s*/i;

function protect(s) {
  return s
    .replace(/\bor more\b/gi, "OR_MORE")
    .replace(/\bor less\b/gi, "OR_LESS")
    .replace(/\bor higher\b/gi, "OR_MORE")
    .replace(/\bor lower\b/gi, "OR_LESS")
    .replace(/\bis missing or null\b/gi, "is MISSINGNULL")
    .replace(/\bmissing or null\b/gi, "MISSINGNULL");
}

// Splits at top level on commas and and/or words, tracking both/either scopes.
// Returns { items: [string], joiners: ["and"|"or"|","] }.
function splitTop(s) {
  const tokens = s.match(/[,;]|[^\s,;]+/g) || [];
  const items = [];
  const joiners = [];
  const stack = [];
  let cur = [];
  const flush = (joiner) => {
    const text = cur.join(" ").trim();
    if (text) {
      items.push(text);
      joiners.push(joiner);
    }
    cur = [];
  };
  for (let i = 0; i < tokens.length; i++) {
    const w = tokens[i];
    const lw = w.toLowerCase();
    if (lw === "both") {
      stack.push("and");
      cur.push(w);
    } else if (lw === "either") {
      stack.push("or");
      cur.push(w);
    } else if (lw === "and" || lw === "or") {
      if (stack.length && stack[stack.length - 1] === lw) {
        stack.pop();
        cur.push(w);
      } else if (stack.length) {
        cur.push(w);
      } else {
        const prev = joiners.length && cur.length === 0 ? "," : null;
        if (prev === "," && joiners.length) {
          joiners[joiners.length - 1] = lw;
        } else {
          flush(lw);
        }
      }
    } else if (w === "," || w === ";") {
      if (stack.length) cur.push(w);
      else if (cur.length) flush(",");
    } else {
      cur.push(w);
    }
  }
  flush(null);
  return { items, joiners };
}

function stripHeader(s) {
  let m = ALL_HEADER.exec(s);
  if (m) return { kind: "all", rest: s.slice(m[0].length) };
  m = ANY_HEADER.exec(s);
  if (m) return { kind: "any", rest: s.slice(m[0].length) };
  return null;
}

function parseExpr(s, ctx) {
  s = s.replace(/^[\s,.;:]+|[\s,.;:]+$/g, "");
  if (!s) return { all: [] };

  let m = /^(?:it is not the case that|it is not true that|it's not the case that)\s+(.*)$/is.exec(s);
  if (m) return { not: parseNotOperand(m[1], ctx) };

  const header = stripHeader(s);
  if (header) return listNode(header.kind, header.rest, ctx);

  m = /^both\s+(.*)$/is.exec(s);
  if (m) {
    const parts = splitBoth(m[1], "and");
    return { all: parts.map((p) => parseExpr(p, ctx)) };
  }
  m = /^either\s+(.*)$/is.exec(s);
  if (m) {
    const parts = splitBoth(m[1], "or");
    return { any: parts.map((p) => parseExpr(p, ctx)) };
  }

  const { items, joiners } = splitTop(s);
  if (items.length > 1) {
    const usesOr = joiners.slice(0, -1).includes("or") && !joiners.slice(0, -1).includes("and");
    const nodes = items.map((p) => parseExpr(p, ctx));
    return usesOr ? { any: nodes } : { all: nodes };
  }
  return parseAtom(s, ctx);
}

function listNode(kind, rest, ctx) {
  const { items } = splitTop(rest);
  const nodes = items.map((p) => parseExpr(p, ctx));
  return kind === "any" ? { any: nodes } : { all: nodes };
}

// "not" covers one unit: a group header, both/either, or a single clause.
function parseNotOperand(s, ctx) {
  if (stripHeader(s) || /^(?:both|either)\b/i.test(s)) return parseExpr(s, ctx);
  const { items } = splitTop(s);
  if (items.length > 1) {
    const first = parseExpr(items[0], ctx);
    return first;
  }
  return parseExpr(s, ctx);
}

// "both A and B" / "either A or B": split at the matching connector.
function splitBoth(s, conj) {
  const words = s.split(/\s+/);
  const stack = [];
  const re = new RegExp(`^${conj}$`, "i");
  for (let i = 0; i < words.length; i++) {
    const w = words[i].replace(/[,;]+$/, "");
    const lw = w.toLowerCase();
    if (lw === "both") stack.push("and");
    else if (lw === "either") stack.push("or");
    else if (re.test(w) && !stack.length) {
      const left = words.slice(0, i).join(" ");
      const right = words.slice(i + 1).join(" ");
      return [left, right];
    } else if ((lw === "and" || lw === "or") && stack.length && stack[stack.length - 1] === lw) {
      stack.pop();
    }
  }
  return [s];
}

// ---------- atoms ----------

const LIST_RE = /\b(?:is one of|is none of|contains any of these,? ignoring case|contains any of|is any of)\b[:\s]*((?:(?:Q\d+Q|-?\d+|true|false|null)(?:\s*(?:,|and|or)\s*)?)+)/i;

function atomValue(token, quotes) {
  const q = /^Q(\d+)Q$/.exec(token);
  if (q) return quotes[Number(q[1])];
  if (/^-?\d+$/.test(token)) return Number(token);
  if (token === "true") return true;
  if (token === "false") return false;
  return null;
}

const FACT_RULES = require("./lexicon");

// The table fixes two amount filters inside features. Neutralise them so the
// threshold is not read as the comparison of the clause.
function markFilters(s) {
  if (!/\b(?:number of|how many|count)\b/i.test(s)) return s;
  let t = s;
  if (/\b(?:transfers?|cash-?outs?)\b/i.test(t)) {
    t = t.replace(/\b(?:of |worth |with an amount of |whose amount is |where the amount is )?(?:at least 10000(?: Taka)?|10000(?: Taka)? OR_MORE)\b/i, " BIGFILTER ");
  }
  if (/\bcard\b/i.test(t)) {
    t = t.replace(/\b(?:of |worth |with an amount of |whose amount is |where the amount is )?(?:(?:no more than|at most) 100(?: Taka)?|100(?: Taka)? OR_LESS)\b/i, " SMALLFILTER ");
  }
  return t;
}

function parseAtom(rawText, ctx) {
  const text = markFilters(protect(rawText).replace(/\s+/g, " ").trim());
  const lower = text.toLowerCase();
  const quotes = ctx.quotes;

  // 1. extract the comparison (operator and value)
  let op = null;
  let value = null;
  let subject = text;

  const listMatch = LIST_RE.exec(text);
  if (listMatch) {
    const phrase = listMatch[0].toLowerCase();
    const items = listMatch[1].match(/Q\d+Q|-?\d+|true|false|null/gi).map((t) => atomValue(t.toLowerCase() === t ? t : t, quotes));
    value = items;
    op = /none of/.test(phrase) ? "not_in" : /contains/.test(phrase) ? "contains_any" : "in";
    subject = text.slice(0, listMatch.index) + " " + text.slice(listMatch.index + listMatch[0].length);
  } else if (/MISSINGNULL/.test(text)) {
    op = "is_missing";
    value = null;
    subject = text.replace(/\b(?:is|are|was|were)?\s*MISSINGNULL\b/i, " ");
  } else {
    const cmp = findComparison(text, quotes);
    if (cmp) {
      ({ op, value } = cmp);
      subject = cmp.subject;
    }
  }

  const sub = subject.replace(/\s+/g, " ").trim();
  const mapped = mapFact(sub, text, op, value, ctx);
  if (mapped) return mapped;
  return { ...NEVER, fact: `unknown.${sub.slice(0, 40)}`, op: op || "eq", value: value === undefined ? null : value };
}

const NUM = "(-?\\d+)";
const WINDOW_RE = /\bin the (?:last |past |previous )?(\d+) minutes?(?: before| leading up to| prior to)?(?: this (?:one|event|payment|transaction|transfer|cash-out|login))?/i;

function stripWindow(s) {
  const m = WINDOW_RE.exec(s);
  if (!m) return { text: s, window: null };
  return { text: s.slice(0, m.index) + " " + s.slice(m.index + m[0].length), window: Number(m[1]) };
}

function findComparison(text, quotes) {
  const { text: noWin } = stripWindow(text);
  const t = noWin.replace(/\s+/g, " ");
  const tryRe = (re, op, group = 1) => {
    const m = re.exec(t);
    if (!m) return null;
    return { op, token: m[group], match: m };
  };
  const num = "(?:the number )?(-?\\d+)";
  const str = "(?:the string )?(Q\\d+Q)";
  const val = `(?:${num}|${str}|(true|false|null)|(?:the string )?(Q\\d+Q))`;
  const rules = [
    [new RegExp(`\\bis not equal to (?:the (?:number|string) )?(-?\\d+|Q\\d+Q|true|false|null)`, "i"), "neq"],
    [new RegExp(`\\bis something other than (?:the (?:number|string) )?(-?\\d+|Q\\d+Q|true|false|null)`, "i"), "neq"],
    [new RegExp(`\\b(?:does not equal|differs from|is different from) (?:the (?:number|string) )?(-?\\d+|Q\\d+Q|true|false|null)`, "i"), "neq"],
    [new RegExp(`\\b(?:is |are |was |were )?(?:at least|not less than|no less than) ${NUM}`, "i"), "gte"],
    [new RegExp(`${NUM}(?:\\s+(?:taka|minutes?|days?|times?|hours?|percent|%))?\\s*(?:minutes ago |days ago )?OR_MORE`, "i"), "gte"],
    [new RegExp(`\\b(?:is |are |was |were )?(?:no more than|at most|not more than) ${NUM}`, "i"), "lte"],
    [new RegExp(`${NUM}(?:\\s+(?:taka|minutes?|days?|times?|hours?|percent|%))?(?:\\s+ago)?\\s*OR_LESS`, "i"), "lte"],
    [new RegExp(`\\b(?:is |are |was |were )?(?:more than|greater than) ${NUM}`, "i"), "gt"],
    [new RegExp(`\\b(?:is |are |was |were )?(?:less than|fewer than) ${NUM}`, "i"), "lt"],
    [new RegExp(`\\b(?:is|are|was|were|equals?|being|has been|have been) (?:exactly |equal to )?(?:the (?:number|string) )?(-?\\d+|Q\\d+Q|true|false|null)(?![\\w-])`, "i"), "eq"],
    [new RegExp(`\\b(?:exactly|equal to) (?:the (?:number|string) )?(-?\\d+|Q\\d+Q|true|false|null)`, "i"), "eq"],
  ];
  for (const [re, op] of rules) {
    const m = re.exec(t);
    if (!m) continue;
    const token = (m[1] || "").toLowerCase() === m[1] ? m[1] : m[1];
    const v = atomValue(/^Q\d+Q$/i.test(token) ? token.toUpperCase() : token.toLowerCase(), quotes);
    const subject = t.slice(0, m.index) + " " + t.slice(m.index + m[0].length);
    return { op, value: v, subject, whole: m[0] };
  }
  return null;
}

function mapFact(subject, fullText, op, value, ctx) {
  const { window } = stripWindow(fullText);
  const env = { window, full: fullText.toLowerCase(), subject: subject.toLowerCase(), op, value, quotes: ctx.quotes };
  for (const rule of FACT_RULES) {
    const res = rule(env);
    if (res) return res;
  }
  return null;
}

// ---------- ruleset ----------

function compileRule(rule) {
  const { text, quotes } = prepare(rule.text);
  const ctx = { quotes };
  const { outcome, condText } = splitRule(text);
  const condition = tidyCondition(condText);
  const when = condition ? parseExpr(protect(condition), ctx) : { all: [] };
  return {
    id: rule.id,
    priority: rule.priority,
    when,
    then: {
      decision: outcome.decision || "APPROVE",
      reason: outcome.reason || "NONE",
      freeze: outcome.decision === "DECLINE" && outcome.freeze,
    },
    stop: outcome.stop === true,
  };
}

function collectFacts(cond, into) {
  if (cond.all) cond.all.forEach((c) => collectFacts(c, into));
  else if (cond.any) cond.any.forEach((c) => collectFacts(c, into));
  else if (cond.not) collectFacts(cond.not, into);
  else if (cond.fact) into.add(cond.fact);
}

const BUILTIN = new Set([
  "account.balance",
  "txn.hour",
  "txn.geo_is_home",
  "txn.amount_pct_of_monthly_avg",
  "counterparty.is_new",
  "counterparty.first_seen_days",
  "counterparty.confirmed_fraud",
  "counterparty.mins_since_beneficiary_add",
]);

function isKnownFact(key) {
  if (BUILTIN.has(key)) return true;
  return key.startsWith("f.") && Object.hasOwn(SPECS, key.slice(2));
}

function compileRuleset(ruleset) {
  const rules = [];
  const keys = new Set();
  for (const raw of ruleset.rules) {
    if (!raw.enabled) continue;
    let compiled;
    try {
      compiled = compileRule(raw);
    } catch (err) {
      console.error("rule compile error", raw.id, err.message);
      compiled = { id: raw.id, priority: raw.priority, when: NEVER, then: { decision: "APPROVE", reason: "NONE", freeze: false }, stop: false };
    }
    rules.push(compiled);
    collectFacts(compiled.when, keys);
  }
  rules.sort((a, b) => a.priority - b.priority || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return {
    version: ruleset.version,
    default: ruleset.default,
    rules,
    factKeys: [...keys].filter(isKnownFact),
  };
}

module.exports = { compileRuleset, compileRule, prepare, splitRule, tidyCondition };
