// Turns the desk's spoken rules into exact rules (Rule Language 1.7).
// Hand-written, no model and no network, so every compile is instant and repeatable.
const { SPECS } = require("./features");
const FACT_RULES = require("./lexicon");

const NEVER = { fact: "unknown.never", op: "eq", value: 0 };

// ---------- text preparation ----------

// Published enum values may be said as plain words inside a list.
const ENUM_WORDS = String.raw`(?:18-25|26-35|36-45|46-59|60\+|MFS_CASHOUT|CARD_TXN|BILL_PAY|TRANSFER|LOGIN|DEVICE_CHANGE|SIM_SWAP|PASSWORD_RESET|BENEFICIARY_ADD|SALARY_CREDIT|REMITTANCE_IN|ANALYST_VERDICT|NPSB|BEFTN|RTGS|INTERNAL|ONLINE|POS|ELDERLY|STUDENT|SALARIED|BUSINESS|EXPAT_FAMILY|GENERAL|FRAUD|LEGIT)(?![\w+-])`;
const ITEM = String.raw`(?:${ENUM_WORDS}|(?:the (?:number|string|boolean)\s+)?(?:Q\d+Q|-?\d+(?![\w-])|true|false)|null)`;
const SEP = String.raw`(?:\s*,\s*and|\s*,\s*or|\s*,|\s+and|\s+or)\s*`;
const LIST_OPS = String.raw`(is one of|is none of|contains any of|is any of|(?:mentions|includes|contains|has) (?:any|one) of|(?:by|via|through|using|with|in|from|at|to) (?:one of|none of))(?: these| the following| the values| the words| them)?(?:\s*,?\s*ignoring case)?\s*:?\s*`;
const LIST_RE = new RegExp(String.raw`\b${LIST_OPS}(${ITEM}(?:${SEP}${ITEM})*)`, "gi");
const EMPTY_LIST_RE = new RegExp(
  String.raw`\b${LIST_OPS}an empty list(?: of values)?(?:\s*,?\s*which is (?:never|always) true)?`,
  "gi"
);
// Numbers said in words. "one" stays a word ("this one", "any one of") unless a hundred or more follows.
const SMALL_NUM = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS_NUM = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const UNIT_NUM = { one: 1, ...SMALL_NUM };
const SCALE_NUM = { hundred: 100, thousand: 1000, lakh: 100000, lac: 100000 };
function numberWords(s) {
  const unit = Object.keys(UNIT_NUM).join("|");
  const tens = Object.keys(TENS_NUM).join("|");
  s = s.replace(new RegExp(String.raw`\b(${tens})[- ](${unit})\b`, "gi"), (m, t, u) => String(TENS_NUM[t.toLowerCase()] + UNIT_NUM[u.toLowerCase()]));
  s = s.replace(new RegExp(String.raw`\b(${unit}|${tens}|a|\d+) (hundred|thousand|lakh|lac)\b`, "gi"), (m, n, k) => {
    const w = n.toLowerCase();
    const base = /^\d+$/.test(w) ? Number(w) : w === "a" ? 1 : UNIT_NUM[w] || TENS_NUM[w];
    return String(base * SCALE_NUM[k.toLowerCase()]);
  });
  s = s.replace(new RegExp(String.raw`\b(${Object.keys(SMALL_NUM).join("|")}|${tens})\b(?! (?:things|conditions|of (?:these|them|the following)))`, "gi"), (m) => String(SMALL_NUM[m.toLowerCase()] || TENS_NUM[m.toLowerCase()]));
  return s;
}

// Just before a number, these words make it a person's age in years
const PERSON_AGE_BEFORE = /(?:\b(?:customer|person|holder|user)(?:'s age)? (?:is|are)|\b(?:they are|he is|she is)|\baged?|\bage is)(?: aged)? (?:over |above |under |below |at least |at most |more than |less than |older than |younger than )?$/i;

// Clock times are the hour of the day: "11 pm" is 23, "23:00" and "4:59" are their hours.
function clockWords(s) {
  s = s.replace(/\bmidnight\b/gi, "0 o'clock").replace(/\b(?:noon|midday)\b/gi, "12 o'clock");
  s = s.replace(/\b(\d{1,2})(?::\d{2})? ?([ap])\.?m\b\.?/gi, (m, h, ap) => {
    const n = Number(h) % 12 + (/p/i.test(ap) ? 12 : 0);
    return `${n} o'clock`;
  });
  s = s.replace(/\b(\d{1,2}):\d{2}\b/g, "$1 o'clock").replace(/\bo'clock o'clock\b/gi, "o'clock");
  s = s.replace(/\b(?:at or after|at or later than|after|later than|from|starting at|since) (\d{1,2}) o'clock\b/gi, "the hour is at least $1 o'clock");
  s = s.replace(/\b(?:at or before|at or earlier than) (\d{1,2}) o'clock\b/gi, "the hour is at most $1 o'clock");
  s = s.replace(/\b(?:before|earlier than|until|till) (\d{1,2}) o'clock\b/gi, "the hour is less than $1 o'clock");
  return s;
}

// Every other way to say a bound becomes one of the published words.
const MORE_W = String.raw`(?:greater|more|higher|bigger|larger)`;
const LESS_W = String.raw`(?:less|fewer|lower|smaller)`;
const COMPARISON_WORDS = [
  [new RegExp(String.raw`\b${MORE_W} than or equal to\b|\bequal to or ${MORE_W} than\b|\bat or above\b|\b(?:not|no) (?:below|under)\b|\bno (?:lower|smaller) than\b|\bnot (?:lower|smaller) than\b|\ba minimum of\b|\bminimum\b(?= \d)`, "gi"), "at least"],
  [new RegExp(String.raw`\b${LESS_W} than or equal to\b|\bequal to or ${LESS_W} than\b|\bat or below\b|\b(?:not|no) (?:above|over)\b|\bno (?:higher|bigger|larger) than\b|\bnot (?:higher|bigger|larger|greater) than\b|\ba maximum of\b|\bmaximum\b(?= \d)`, "gi"), "at most"],
  [/\b(?:higher|bigger|larger) than\b/gi, "more than"],
  [/\b(?:lower|smaller) than\b/gi, "less than"],
  [/\banything (?:but|other than|except)\b/gi, "other than"],
  [/\bprecisely\b/gi, "exactly"],
  [/\s*(?:>=|=>|≥)\s*(?=-?\d)/g, " at least "],
  [/\s*(?:<=|=<|≤)\s*(?=-?\d)/g, " at most "],
  [/\s*(?:!=|<>|≠)\s*(?=-?\d|Q\d)/g, " is not equal to "],
  [/\s*>\s*(?=-?\d)/g, " more than "],
  [/\s*<\s*(?=-?\d)/g, " less than "],
  [/\s*==?\s*(?=-?\d|Q\d)/g, " equal to "],
];
function comparisonWords(s) {
  for (const [re, to] of COMPARISON_WORDS) s = s.replace(re, to);
  return s;
}

// Values joined by "or" or "nor" are a list said loosely: give them the list words.
const VITEM = String.raw`(?:Q\d+Q|${ENUM_WORDS})`;
const VRUN = String.raw`(${VITEM}(?:\s*,\s*${VITEM})*)\s*,?`;
const IMPLIED = [
  [new RegExp(String.raw`\b(?:is|are|was|were) neither ${VRUN} nor (${VITEM})`, "g"), "is none of $1, $2"],
  [new RegExp(String.raw`\b(?:is|are|was|were) not (${VITEM})((?:\s*,\s*(?:and )?not ${VITEM})*)\s*,? (?:and not|nor) (${VITEM})`, "g"), (m, a, mid, b) => `is none of ${[a, ...mid.split(/\s*,\s*(?:and )?not\s*/).filter(Boolean), b].join(", ")}`],
  [new RegExp(String.raw`\b(?:is|are|was|were|equals) (?:either )?${VRUN} or (${VITEM})`, "g"), "is one of $1, $2"],
  [new RegExp(String.raw`\b(?:contains|includes|mentions)(?: the (?:word|words|text|phrase))? (?:either )?${VRUN} or (${VITEM})`, "g"), "contains any of $1, $2"],
  [new RegExp(String.raw`\b(by|via|through|using) (?:either )?${VRUN} or (${VITEM})`, "g"), "$1 one of $2, $3"],
];
const SEG_CODE = { student: "STUDENT", students: "STUDENT", salaried: "SALARIED", business: "BUSINESS", elderly: "ELDERLY", "expat family": "EXPAT_FAMILY", general: "GENERAL" };
const SEG_WORD = String.raw`(?:an? )?(students?|salaried|business|elderly|expat family|general)(?: customers?| persons?)?`;
// "the customer is a student or salaried", "is neither a student nor elderly"
const SEG_LIST_RE = new RegExp(
  String.raw`\b(the customer|the account holder|they|he|she) (?:is|are) (not |neither )?${SEG_WORD}((?:,? (?:or|nor|and not) ${SEG_WORD})+)`,
  "gi"
);
function impliedLists(s) {
  s = s.replace(SEG_LIST_RE, (m, who, neg, first, rest) => {
    const words = [first, ...[...rest.matchAll(new RegExp(SEG_WORD, "gi"))].map((x) => x[1])];
    const codes = words.map((w) => SEG_CODE[w.toLowerCase()]);
    const none = !!neg || /\b(?:nor|and not)\b/i.test(rest);
    return `the customer's segment is ${none ? "none" : "one"} of ${codes.join(", ")}`;
  });
  for (const [re, to] of IMPLIED) s = s.replace(re, to);
  // "none of these hold: A, B" and "neither A nor B" deny every one of them
  s = s.replace(/(?<!\b(?:is|are|was|were|by|via|through|using|with|in|from|at|to|of) )\b(?:none|neither) of (?:these|the following|them|those)(?: things| conditions| two)?(?: (?:holds?|is true|are true|applies|apply|is the case))?\s*[:,]\s*/gi, "it is not the case that any one of these: ");
  s = s.replace(/\bneither (?!of\b)([^.;]+?)\bnor\b/gi, "it is not the case that either $1or");
  return s;
}

const LINK_RE = new RegExp(
  String.raw`,?\s*(?:and\s+)?(?:on top of (?:both of |all of |each of )?(?:those|these|that|them|this)|in addition to (?:both of |all of )?(?:those|these|that|them)|in addition|additionally|as well as (?:both of )?(?:those|these|that))\b,?\s*`,
  "gi"
);

const THIS_EVENT = String.raw`(?:this one|this (?:transfer|payment|event|cash-out|transaction|login|card payment|bill payment)|the current (?:one|event|payment|transfer|transaction))`;
const INCLUDE_AFTER_RE = new RegExp(
  String.raw`(?: ?,)? ?\(? ?(?:with |and )?${THIS_EVENT}(?: is| being)? (?:included|counted(?: too| as well)?|as well|too|also counts|counts(?: too| as well)?|counting)(?: if it qualifies)? ?\)? ?,?`,
  "gi"
);
const INCLUDE_BEFORE_RE = new RegExp(
  String.raw`(?: ?,)? ?\(? ?(?:including|counting|plus|together with|along with)(?: also)? ${THIS_EVENT}(?: too| as well| itself)?(?: if it qualifies)? ?\)? ?,?`,
  "gi"
);
const EXCLUDE_RE = new RegExp(
  String.raw`(?: ?,)? ?\(? ?(?:not counting|excluding|without counting|leaving out|but not|apart from)(?: ${THIS_EVENT})(?: itself)? ?\)? ?,?`,
  "gi"
);

const KIND = String.raw`(?:sent |made )?(?:transfers?|(?:MFS )?cash-?outs?|card payments?|bill payments?|logins?|logged in|log in)`;
const KIND_OR_RE = new RegExp(String.raw`\b(${KIND})\s*,?\s+(?:or|and)\s+(?=(?:an? )?${KIND})`, "gi");
const KIND_ITEM = String.raw`(?:an? )?${KIND}(?:/(?:an? )?${KIND})*`;
const KIND_SERIES = String.raw`(${KIND_ITEM}(?:\s*,\s*${KIND_ITEM})+)`;
const KIND_SERIES_LEAD_RE = new RegExp(
  String.raw`(?:\s*,\s*|\s+-\s+|\s+)(?:meaning|whether|namely|that is|i\.e\.|so|which are|be they)\s+${KIND_SERIES}\s*(?:,|\s-(?=\s))?`,
  "gi"
);
// "it is a transfer, cash-out or card payment": the kind said as a list right after "is"
const KIND_SERIES_IS_RE = new RegExp(String.raw`(\b(?:it is|it's|this is|the event is|the transaction is|is|not) )(${KIND_ITEM}(?:\s*,\s*${KIND_ITEM})+)(?=\s*(?:,|and\b|$|\.))`, "gi");
const KIND_SERIES_DASH_RE = new RegExp(String.raw`\s+-\s+${KIND_SERIES}\s+-(?=\s)`, "gi");
const KIND_SERIES_OF_RE = new RegExp(String.raw`(\b(?:number of|amount of|sum of|total of|of earlier|earlier)\s+)${KIND_SERIES}`, "gi");

function prepare(raw) {
  // Only the delimiters are touched before the quoted values are taken out:
  // a value is compared exactly, so its own characters stay as they were said.
  let s = String(raw).replace(/[\u201C\u201D\u201E\u00AB\u00BB]/g, '"');
  const quotes = [];
  // Quoted strings become placeholders so their words never read as grammar.
  s = s.replace(/"([^"]*)"/g, (_, body) => {
    quotes.push(body);
    return ` Q${quotes.length - 1}Q `;
  });
  s = s.normalize("NFC").replace(/[\u2018\u2019]/g, "'").replace(/[\u2013\u2014]/g, "-");
  s = s.replace(/\s+/g, " ");
  // Single quotes count only around a whole value, so "customer's" stays a word.
  s = s.replace(/(^|[\s(:,])'([^'\n]{1,200}?)'(?=[\s,.;:)!?]|$)/g, (_, pre, body) => {
    quotes.push(body);
    return `${pre} Q${quotes.length - 1}Q `;
  });
  // Value lists become one token, their commas and "or" must not split a clause.
  const lists = [];
  const listWord = (word) => {
    const w = word.toLowerCase();
    if (/^(?:mentions|includes|contains|has) /.test(w)) return "contains any of";
    if (/^is /.test(w)) return w;
    return / none of$/.test(w) ? "is none of" : "is one of";
  };
  s = impliedLists(s);
  s = s.replace(LIST_RE, (_, word, body) => {
    lists.push(body.match(new RegExp(ITEM, "gi")));
    return ` ${listWord(word)} L${lists.length - 1}L `;
  });
  s = s.replace(EMPTY_LIST_RE, (_, word) => {
    lists.push([]);
    return ` ${listWord(word)} L${lists.length - 1}L `;
  });
  // Asides on whether this event counts become one plain phrase, without commas.
  // Whitespace is single first, so these patterns stay linear on any input.
  s = s.replace(/\s+/g, " ");
  s = s.replace(EXCLUDE_RE, " ").replace(INCLUDE_AFTER_RE, " including this one ").replace(INCLUDE_BEFORE_RE, " including this one ");
  // "must also be new" says the same as "is new"
  s = s.replace(/\b(?:must|should|has to|have to|needs? to)(?: also)? be\b/gi, "is");
  // "both of these hold, A and B" is a group header ended by a comma
  s = s.replace(/\b(both|either|all|each|any one|at least one) of (?:these|the following|them)(?: things| conditions)? (?:must |need to |should )?(?:hold|holds|are true|is true|apply|applies|are met|is met)\s*[,:]\s*/gi, (_, w) => {
    const k = w.toLowerCase();
    return k === "both" ? "both " : k === "either" ? "either " : k === "all" || k === "each" ? "all of these: " : "any one of these: ";
  });
  // Other names for the kinds of event in the keyword table
  s = s
    .replace(/\bcard (?:purchase|transaction|charge)(s?)\b|\bpurchase(s?) (?:with|on|using) the card\b/gi, (_, a, b) => `card payment${a || b || ""}`)
    .replace(/\b(?:cash withdrawal|withdrawal|cash-?out)(s?) (?:through|via|at|from) an? (?:MFS )?agents?\b|\bMFS withdrawal(s?)\b|\bagent cash-?out(s?)\b/gi, (_, a, b, c) => `MFS cash-out${a || b || c || ""}`)
    .replace(/\b(?:bank|fund|funds|money) transfer(s?)\b/gi, "transfer$1")
    .replace(/\butility bill(s?)\b/gi, "bill$1")
    .replace(/\bsign[- ]?in(s?)\b/gi, "login$1")
    .replace(/\blog-in(s?)\b/gi, "login$1");
  // Other words for the payee ("beneficiary" keeps its own meaning in the table)
  s = s.replace(/\b(?:recipient|receiver|person being paid|party being paid|person receiving the money)('s)?\b/gi, "payee$1");
  s = s.replace(/\breceiving account\b/gi, "payee account");
  s = s.replace(/\bcounterparty('s)?(?![.\w])/gi, "payee$1");
  // "city or district" is one noun of the table, not two clauses
  s = s.replace(/\b(city|district|town) or (city|district|town)\b/gi, "$1/$2");
  s = numberWords(s);
  s = clockWords(s);
  s = comparisonWords(s);
  // "30,000" and "1,00,000" are one number; "Tk 500", "BDT 500" and the taka sign name the unit first
  s = s.replace(/\b(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})\b(?![.,]?\d)/g, (m) => m.replace(/,/g, ""));
  s = s.replace(/(?:\b(?:Tk|BDT)\.?|৳)\s*(\d+(?:\.\d+)?)\b/gi, "$1 Taka");
  s = s.replace(/\b(\d+(?:\.\d+)?) (?:Taka|Tk\.?|BDT) (?:Taka|Tk\.?|BDT)\b/gi, "$1 Taka");
  // A person's age of 60 or over is the 60+ band
  s = s.replace(/\b((?:customer|person|account holder|user)(?:'s age)? (?:is|are)|they are|he is|she is) (?:aged )?(?:(?:over|above|older than) (?:59|60)|(?:60) (?:years? )?(?:old )?(?:or (?:older|over|above|more))|at least 60(?: years)?(?: old)?)\b/gi, "$1 aged 60 or older");
  // "3x the monthly average", "half of the monthly average", "what the customer usually sends in a month"
  s = s.replace(/\b(\d+)x\b/gi, "$1 times");
  s = s.replace(/\bwhat (?:the customer|they|he|she) (?:usually|normally|typically) (?:sends?|spends?|pays?|moves?)(?: out)? (?:in|per|each|every) (?:a )?month\b/gi, "the monthly average");
  s = s.replace(/\b(half|a quarter|one quarter|a third|one third) of (?=the (?:customer's |their )?(?:usual |normal |typical )?(?:average monthly|monthly))/gi, (m, f) => (/half/i.test(f) ? "50" : /quarter/i.test(f) ? "25" : "33") + " percent of ");
  // Weeks, months and years of a day count are days; a window of days is an age at most that
  s = s.replace(/(?:\b\d+|(?<=\b(?:than|least|most|for|within|in|over|under|about|nearly|just|past|last) )(?:an?|one)) (weeks?|months?|years?)\b/gi, (m, u, at, all) => {
    // an age in years stays years: "60 years or older", "aged 60 years"
    if (/^years?$/i.test(u) && PERSON_AGE_BEFORE.test(all.slice(Math.max(0, at - 40), at))) return m;
    const n = m.split(" ")[0];
    const k = /^w/i.test(u) ? 7 : /^m/i.test(u) ? 30 : 365;
    return `${(/^\d+$/.test(n) ? Number(n) : 1) * k} days`;
  });
  s = s.replace(/\b(?:in|within|during|over) the (?:last|past|previous) (\d+) days\b|\bwithin (\d+) days\b(?! (?:of|after|before)\b)/gi, (m, a, b) => `${a || b} days ago or less`);
  s = s.replace(/\b(?:is|was) (?:newer|younger) than (\d+) days\b/gi, "is less than $1 days old");
  s = s.replace(/\b(?:is|was) older than (\d+) days\b/gi, "is more than $1 days old");
  // "25 mins", "within 60 minutes", "60 minutes before this payment"
  s = s.replace(/\b(\d+) ?(?:mins?|minute)\b\.?/gi, "$1 minutes");
  s = s.replace(/\bwithin (\d+) minutes\b(?! (?:of|after|before)\b)/gi, "in the last $1 minutes");
  s = s.replace(/(?<!\bthe (?:last |past |previous )?)\b(\d+) minutes (?:before|prior to) (?:this|the current) (?:one|payment|event|transaction|transfer|cash-out|login)\b/gi, "$1 minutes ago");
  // Windows said in hours are minutes: "in the last hour", "over the past 2 hours", "2 hours ago"
  s = s.replace(/\b(in|during|over|within|across|throughout|for) the (last |past |previous )?(?:(\d+) hours?|(half an hour|half hour|half-hour)|hour)\b(?! of\b)(?!\s+\d)/gi, (m, p, l, n, half) => `${p} the ${l || ""}${n ? Number(n) * 60 : half ? 30 : 60} minutes`);
  s = s.replace(/\b(?:(\d+) hours?|(an|one) hour|(half an) hour)( ago| before| earlier| or (?:less|more))\b/gi, (m, n, one, half, tail) => `${n ? Number(n) * 60 : half ? 30 : 60} minutes${tail}`);
  // Every way of saying a window becomes "in the N minutes".
  s = s.replace(/\b(?:in|during|over|within|across|throughout|for) the ((?:last |past |previous )?\d+)[ -]minutes?(?: window| period| span| stretch)?\b/gi, "in the $1 minutes");
  s = s.replace(LINK_RE, " , and ");
  // "unless X", "except when X", "but not when X" deny X
  s = s.replace(/^\s*(?:unless|except (?:when|if))\b\s*/i, "it is not the case that ");
  s = s.replace(/(?:\s*,)?\s*\b(?:unless|except (?:when|if)|but not (?:when|if))\b\s*/gi, " , and it is not the case that ");
  // "X as well as Y" joins two clauses, unless it counts this one too
  s = s.replace(/\s*,?\s*\bas well as\b(?! (?:this|the current|both of |all of |those|these|that)\b)\s*/gi, " , and ");
  // Bullets after a colon: "- the payee is new - the amount is ..."
  s = s.replace(/:\s*-\s+([^.]*)/g, (m, body) => ": " + body.replace(/\s+-\s+(?=[a-z(])/gi, " ; "));
  s = s.replace(/\(\s*\d+\s*\)\s*/g, " ; ");
  // "1) ..., 2) ..." and "a) ..., b) ..." mark items too
  s = s.replace(/(^|[\s:;,])(?:\d{1,2}|[a-h])\)\s+/gi, "$1 ; ");
  s = s.replace(KIND_OR_RE, "$1/");
  // "outgoing payments, meaning transfers, MFS cash-outs, card payments or bill payments,"
  s = s.replace(KIND_SERIES_LEAD_RE, (_, series) => ` ${series.replace(/\s*,\s*/g, "/")} `);
  s = s.replace(KIND_SERIES_IS_RE, (_, lead, series) => `${lead}${series.replace(/\s*,\s*/g, "/")}`);
  s = s.replace(KIND_SERIES_DASH_RE, (_, series) => ` ${series.replace(/\s*,\s*/g, "/")} `);
  s = s.replace(KIND_SERIES_OF_RE, (_, head, series) => `${head}${series.replace(/\s*,\s*/g, "/")}`);
  // A parenthesis lists the kinds an outgoing payment can be; around a whole clause it is only brackets.
  s = s.replace(/\(([^)]*)\)/g, (_, inner) =>
    /\b(?:is|are|was|were|has|have|had|OR_MORE|OR_LESS)\b|\d/i.test(inner)
      ? ` ${inner} `
      : ` ${inner.replace(/\s*,\s*/g, "/").replace(/\s+or\s+/gi, "/").replace(/\s+and\s+/gi, "/")} `
  );
  return { text: s.replace(/\s+/g, " ").trim(), quotes, lists };
}

// ---------- outcome ----------

const REASON_PHRASES = [
  [/\bas (?:an? )?account[- ]takeover\b/i, "ACCOUNT_TAKEOVER"],
  [/\bas (?:an? )?mule activity\b/i, "MULE_ACTIVITY"],
  [/\bas (?:an? )?social engineering scam\b/i, "SOCIAL_ENGINEERING_SCAM"],
  [/\bas (?:an? )?card testing\b/i, "CARD_TESTING"],
  [/\bas (?:an? )?dormant reactivation\b/i, "DORMANT_REACTIVATION"],
  [/\b(?:(?:with|for|and|giving|citing|under|using) )?(?:the reason )?no fraud reason\b|\bwith no reason\b/i, "NONE"],
];

// The reason code itself, said directly ("with reason CARD_TESTING").
const REASON_CODE_RE =
  /(?:\b(?:with|for|under)\s+)?(?:\bthe\s+)?(?:\b[Rr]eason(?:\s+code)?\s*:?\s*)?\b(ACCOUNT_TAKEOVER|MULE_ACTIVITY|SOCIAL_ENGINEERING_SCAM|CARD_TESTING|DORMANT_REACTIVATION|NONE)\b/;
const STOP_RE = /(?:\b(?:and|but|then|after that|afterwards)\s+)*\b(?:do not|don't|do n't|does not|doesn't) check any further rules\b(?: after (?:this|that)(?: one| rule)?| at all)?/i;
const CONTINUE_RE = /(?:\b(?:and|but|then|still|after that|afterwards)\s+)*\b(?:keep|continue) checking (?:the rest|the other rules|the remaining rules|the rules)\b(?: of (?:the|them|the rules|the ruleset))?(?: rules| as well| too)?/i;
const FREEZE_RE = /(?:\b(?:and|also|then|and also|as well as)\s+)*\bfreeze (?:the|that|this) account\b(?: too| as well| also)?/i;
// Other ways of saying stop, go on and freeze, read only after the published ones
const STOP_MORE_RE = new RegExp(
  String.raw`(?:\b(?:and|but|then)\s+)*(?:\bstop (?:checking|evaluating|looking at)(?: any)?(?: further| more| other| the remaining| the rest of the)? rules?\b(?: after this(?: one)?)?|\bstop (?:there|here)\b|\bskip (?:all )?(?:the )?(?:remaining|other|rest of the) rules\b|\bno (?:further|more|other) rules (?:should |need to |will |are to )?(?:be |is |are )?(?:checked|evaluated|considered|looked at)\b|\b(?:do not|don't) (?:look at|evaluate|consider|check) (?:any )?(?:of )?(?:the )?(?:other|more|further|remaining) rules\b|\bthis is the last rule(?: to (?:check|be checked))?\b)`,
  "i"
);
const CONTINUE_MORE_RE = /(?:\b(?:and|but|then)\s+)*\b(?:move on|go on|continue|carry on|proceed) (?:to|with) (?:the )?(?:next rules?|other rules|remaining rules|rest(?: of the rules)?)\b|\b(?:check|evaluate) the (?:other|remaining) rules (?:too|as well)\b/i;
// "but do not freeze the account" says no freeze at all
const NO_FREEZE_RE = /(?:\b(?:and|but)\s+)?\b(?:do not|don't|does not|doesn't|without|never) (?:freez(?:e|ing)|lock(?:ing)?|block(?:ing)?) (?:the|that|this) account\b/i;
const FREEZE_MORE_RE = /(?:\b(?:and|also|then)\s+)*\b(?:freezing|lock|locking|block|blocking) (?:the|that|this) account\b(?: too| as well| also)?|(?:\b(?:and)\s+)?(?<!\b(?:when|if|whenever|while|once|unless) )\bthe account (?:is|gets|will be|should be|must be) frozen\b/i;
// The decision said in the passive: "it should be held", "transfers ... are declined"
const PASSIVE_DECISION = { held: "HOLD", declined: "DECLINE", approved: "APPROVE" };
const DECISION_PASSIVE_RE =
  /(?:\b(?:it|this|the (?:payment|transaction|transfer|event|cash-out|card payment|bill payment)|they|these|those)\s+)?\b(?:is|are|gets?|get|be|will be|should be|must be)\s+(held|declined|approved)\b(?:\s+for (?:the )?analysts?(?: review)?)?/i;
// Words that only lead into the decision ("you should hold it").
const DECISION_LEAD = String.raw`(?:\b(?:the desk wants you to|the desk asks you to|you should|you must|you need to|you have to|we should|we will|we|please|go ahead and|just|simply)\s+)?`;
const DECISION_RE = new RegExp(String.raw`${DECISION_LEAD}\b(approve|hold|decline)\s+(?:it|(?:the|this|that) (?:payment|transaction|transfer|event|cash-out|card payment|bill payment))\b(?:\s+for the analysts)?`, "i");
// A bare "hold" in "all of these must hold:" is grammar, not the decision.
const DECISION_BARE_RE = new RegExp(
  String.raw`${DECISION_LEAD}(?<!\b(?:these|those|them|following|must|both|all|which|that|things|conditions|they|also|still|each) )\b(approve|hold|decline)\b(?!\s*[:,]?\s*(?:true|together)\b)(?!\s*:)(?:\s+for the analysts)?`,
  "i"
);

function extractOutcome(sentence, allowBare = true) {
  const out = { decision: null, reason: null, freeze: false, stop: null };
  let s = sentence;
  const cut = (re, fn) => {
    const m = re.exec(s);
    if (!m) return false;
    fn(m);
    s = s.slice(0, m.index) + " , " + s.slice(m.index + m[0].length);
    return true;
  };
  cut(STOP_RE, () => (out.stop = true)) || cut(STOP_MORE_RE, () => (out.stop = true));
  cut(CONTINUE_RE, () => (out.stop = false)) || cut(CONTINUE_MORE_RE, () => (out.stop = false));
  cut(NO_FREEZE_RE, () => {});
  cut(FREEZE_RE, () => (out.freeze = true)) || cut(FREEZE_MORE_RE, () => (out.freeze = true));
  for (const [re, reason] of REASON_PHRASES) {
    if (cut(re, () => (out.reason = reason))) break;
  }
  if (out.reason === null) cut(REASON_CODE_RE, (m) => (out.reason = m[1]));
  if (!cut(DECISION_RE, (m) => (out.decision = m[1].toUpperCase())) && allowBare) {
    if (!cut(DECISION_BARE_RE, (m) => (out.decision = m[1].toUpperCase()))) {
      cut(DECISION_PASSIVE_RE, (m) => (out.decision = PASSIVE_DECISION[m[1].toLowerCase()]));
    }
  }
  return { out, rest: s };
}

const FILLER_ONLY =
  /^(?:[,;:.\s]|\b(?:and|then|once|that|matches|it|does|if|so|in|case|when|whenever|also|the|rule|this|is|met|are|all|of|them|true|fires|applies|done|otherwise|you|find|see|spot|one|such|happens|there)\b)*$/i;

function splitSentences(text) {
  return text
    .split(/(?<=[.!?])\s+(?=[A-Z])/)
    .map((x) => x.trim())
    .filter(Boolean);
}

function splitRule(text) {
  const outcome = { decision: null, reason: null, freeze: false, stop: null };
  const parts = [];
  // When the decision is said in full somewhere ("decline it"), a bare verb elsewhere is not one.
  const allowBare = !DECISION_RE.test(text);
  for (const sentence of splitSentences(text)) {
    const { out, rest } = extractOutcome(sentence, allowBare);
    for (const key of ["decision", "reason", "stop"]) {
      if (out[key] !== null && outcome[key] === null) outcome[key] = out[key];
    }
    if (out.freeze) outcome.freeze = true;
    const cleaned = rest.replace(/\bfor the analysts\b/gi, " ");
    if (!FILLER_ONLY.test(cleaned)) parts.push(cleaned);
  }
  return { outcome, condText: parts.join(" "), parts };
}

const LEAD_RE = /^(?:(?:this|the rule|this rule|it) (?:applies|fires|matches|kicks in|is for the case) (?:when|if|whenever|where)|this is (?:for )?when|if|when|whenever|where|once|in case|provided that|so long as|as long as|for any event where|every time|in the case where|for events where|for any|for every)\b[\s,]*/i;

// "For card payments: ..." limits the rule to that kind of event.
const KIND_SCOPE_RE =
  /^(?:only )?(?:for|on|with|in|among) (?:an? |the |any |every |all )?((?:MFS )?cash-?outs?|transfers?|card payments?|bill payments?)(?: only)?\s*[:,]\s*(?:(?:and )?(?:only )?(?:if|when|whenever|where)\b\s*)?/i;

function tidyCondition(s) {
  let t = s.replace(/\s+/g, " ").trim();
  const scope = KIND_SCOPE_RE.exec(t);
  if (scope) {
    const kind = scope[1].replace(/s$/i, "").replace(/^cash-?out$/i, "MFS cash-out");
    t = `it's a ${kind} , and ${t.slice(scope[0].length)}`;
  }
  t = t.replace(/^(?:(?:look|watch|check|keep an eye) (?:out )?for|here is what to look for|what to look for)(?: this| the following)?\s*:\s*/i, "");
  // "look for a transfer to a new payee where the amount is ..." is two clauses
  const look = /^(?:look|watch|check|keep an eye) (?:out )?for (.*?) (?:where|whose|in which|on which) (.*)$/i.exec(t);
  if (look) t = `${look[1]} , and ${look[2]}`;
  t = t.replace(/^(?:look|watch|check|keep an eye) (?:out )?for /i, "");
  t = t.replace(/^(?:look at|consider|take|this rule is about|this is about|we are looking at)\s+/i, "");
  for (;;) {
    const before = t;
    t = t
      .replace(/^[\s,.;:]+|[\s,.;:]+$/g, "")
      .replace(LEAD_RE, "")
      .replace(/^(?:then|and|but)\b[\s,]*/i, "")
      .replace(/[\s,]*\b(?:then|and|but|so)\s*$/i, "")
      .replace(/(?:\s*,\s*){2,}/g, ", ");
    if (t === before) break;
  }
  return t;
}

// ---------- condition structure ----------

const COUNT = String.raw`(?:two|three|four|five|six|seven|eight|nine|ten|\d+)`;
const HEADER_COLON = /^([^:;"]{3,90}):\s*/;
const ANY_HEAD = /\b(?:any one|any of|at least one|one or more)\b/;
const ALL_HEAD = new RegExp(String.raw`\b(?:all of|all ${COUNT} of|every one|each of|${COUNT} (?:things|conditions)|following|together)\b`);

function listHeader(s) {
  const m = HEADER_COLON.exec(s);
  if (!m) return null;
  const head = m[1].toLowerCase();
  if (ANY_HEAD.test(head)) return { kind: "any", rest: s.slice(m[0].length) };
  if (ALL_HEAD.test(head)) return { kind: "all", rest: s.slice(m[0].length) };
  return null;
}

function protect(s) {
  return s
    .replace(/\bor more\b(?! than)/gi, "OR_MORE")
    .replace(/\bor older\b/gi, "OR_MORE")
    .replace(/\bor younger\b/gi, "OR_LESS")
    .replace(/\bor less\b(?! than)/gi, "OR_LESS")
    .replace(/\bor higher\b/gi, "OR_MORE")
    .replace(/\bor lower\b/gi, "OR_LESS")
    .replace(/(\d(?: (?:taka|minutes?|days?|hours?|percent|o'clock))?) (?:or|and) (?:above|over|greater|later|after)\b/gi, "$1 OR_MORE")
    .replace(/(\d(?: (?:taka|minutes?|days?|hours?|percent|o'clock))?) (?:or|and) (?:earlier|before)\b(?! this)/gi, "$1 OR_LESS")
    .replace(/(\d(?: (?:taka|minutes?|days?|hours?|percent|o'clock))?) (?:or|and) (?:below|under|fewer)\b/gi, "$1 OR_LESS")
    .replace(/\bbetween (-?\d+)(?: Taka| minutes?| days?| hours?| o'clock)? and (-?\d+)\b/gi, "BETWEEN_$1_$2")
    .replace(/\b(?:missing or null|null or missing)\b/gi, "MISSINGNULL")
    // "is missing", "is null", "has no value" say the same thing; "is not missing" is its opposite
    .replace(/\b(is|are|was|were) not (?:missing|null|MISSINGNULL)\b/gi, "$1 PRESENTVAL")
    .replace(/\b(is|are|was|were|has been) (?:missing|null|absent|unknown(?! to\b)|blank|not (?:set|given|provided|recorded|present|available|known))\b/gi, "$1 MISSINGNULL")
    .replace(/\b(?:has|have|had) no value\b/gi, "is MISSINGNULL")
    .replace(/\b(?:has|have|had) a value\b/gi, "is PRESENTVAL")
    .replace(/\b(is|are|was|were) (?:present|set|provided|recorded|filled in|not empty)\b/gi, "$1 PRESENTVAL")
    .replace(/\bthere (?:is|was) no (memo|note)\b/gi, "the $1 is MISSINGNULL");
}

const PURE_WINDOW = /^(?:in|during|within) the (?:last |past |previous )?\d+ minutes?(?: before| leading up to| prior to)?(?: this (?:one|event|payment|transaction|transfer|cash-out|login))?$/i;
const WINDOW_LEAD = /^in the (?:last |past |previous )?\d+ minutes?(?: before| leading up to| prior to)?(?: this (?:one|event|payment|transaction|transfer|cash-out|login))?/i;
const WINDOW_END = /(?:^|\bthat |:\s*)in the (?:last |past |previous )?\d+ minutes?(?: before| leading up to| prior to)?(?: this (?:one|event|payment|transaction|transfer|cash-out|login))?$/i;
// A fragment led by a window continues the clause before it only when what follows the window does.
const isContinuation = (text) => {
  // "no more than 60 minutes have passed since ..." names its own subject
  if (/\b(?:since|passed|elapsed|gone by)\b/i.test(text)) return false;
  if (CONTINUATION.test(text)) return true;
  const m = WINDOW_LEAD.exec(text);
  if (!m) return false;
  const rest = text.slice(m[0].length).trim();
  return rest === "" || CONTINUATION.test(rest);
};
const CONTINUATION =
  /^(?:including|counting|which|that is|that are|ignoring|is|are|was|were|equals?|being|at least|at most|no more than|more than|less than|fewer than|exactly|OR_MORE|OR_LESS|MISSINGNULL|as a whole)\b/i;

// Splits at top level on commas and and/or words, tracking both/either scopes.
function splitTop(s) {
  const tokens = s.match(/[,;]|[^\s,;]+/g) || [];
  const items = [];
  const joiners = [];
  const stack = [];
  let cur = [];
  let segStart = 0;
  const flush = (joiner) => {
    const text = cur.join(" ").trim();
    cur = [];
    segStart = 0;
    if (!text) return;
    items.push(text);
    joiners.push(joiner);
  };
  for (const w of tokens) {
    const lw = w.toLowerCase();
    if (lw === "both") {
      stack.push("and");
      cur.push(w);
      segStart = cur.length;
    } else if (lw === "either") {
      stack.push("or");
      cur.push(w);
      segStart = cur.length;
    } else if (lw === "and" || lw === "or") {
      if (stack.length && stack[stack.length - 1] === lw) {
        stack.pop();
        cur.push(w);
        segStart = cur.length;
      } else if (stack.length) {
        cur.push(w);
        segStart = cur.length;
      } else if (cur.length === 0 && joiners.length) {
        joiners[joiners.length - 1] = lw;
      } else {
        flush(lw);
      }
    } else if (w === "," || w === ";") {
      // "in the 60 minutes before this one, the account made ..." keeps its clause
      if (w === "," && WINDOW_END.test(cur.slice(segStart).join(" "))) continue;
      if (stack.length) cur.push(w);
      else if (cur.length) flush(",");
    } else {
      cur.push(w);
    }
  }
  flush(null);

  // A fragment that cannot stand alone belongs to the clause before it.
  const mi = [];
  const mj = [];
  // A window said first ("in the 60 minutes before this one, ...") belongs to the next clause.
  for (let i = 0; i < items.length - 1; i++) {
    if (PURE_WINDOW.test(items[i])) {
      items[i + 1] = `${items[i]} ${items[i + 1]}`;
      items.splice(i, 1);
      joiners.splice(i, 1);
      i -= 1;
    }
  }
  items.forEach((text, i) => {
    if (mi.length && isContinuation(text)) {
      // The join is kept so "at least 1 and at most 4" can still be two clauses.
      const j = mj[mj.length - 1];
      mi[mi.length - 1] += ` JOIN_${j === "or" ? "or" : "and"} ${text}`;
      mj[mj.length - 1] = joiners[i];
    } else {
      mi.push(text);
      mj.push(joiners[i]);
    }
  });
  return { items: mi, joiners: mj };
}

function splitPair(s, conj) {
  const words = s.split(/\s+/);
  const stack = [];
  for (let i = 0; i < words.length; i++) {
    const lw = words[i].replace(/[,;]+$/, "").toLowerCase();
    if (lw === "both") stack.push("and");
    else if (lw === "either") stack.push("or");
    else if (lw === conj && !stack.length) {
      return [words.slice(0, i).join(" "), words.slice(i + 1).join(" ")];
    } else if ((lw === "and" || lw === "or") && stack.length && stack[stack.length - 1] === lw) {
      stack.pop();
    }
  }
  return [s];
}

const NOT_RE = /^(?:it is not the case that|it is not true that|it's not the case that|it isn't the case that)\s+(.*)$/is;
const NOT_TAIL = /(?:it is not the case that|it is not true that|it's not the case that|it isn't the case that)\s*$/i;
const GROUP_START = new RegExp(
  String.raw`\b(?:any one|any of|at least one|one or more|all of|all ${COUNT} of|every one|each of|${COUNT} (?:things|conditions)|(?:all )?the following)\b`,
  "i"
);

// "the payee is new and any one of these is true: A, B" is a clause, then a group.
function splitBeforeGroup(s) {
  const head = HEADER_COLON.exec(s);
  if (!head) return null;
  const g = GROUP_START.exec(head[1]);
  if (!g) return null;
  let k = g.index;
  const tail = NOT_TAIL.exec(head[1].slice(0, k));
  if (tail) k = tail.index;
  const before = s.slice(0, k);
  const m = /^(.*?)[\s,]*\b(and|or)?(?:\s+also)?[\s,]*$/is.exec(before);
  const left = m ? m[1].trim() : before.trim();
  if (!left || !/\w{3}/.test(left)) return null;
  return { left, joiner: m && m[2] && m[2].toLowerCase() === "or" ? "or" : "and", group: s.slice(k) };
}

// Graded rules nest at most 5 levels; a deeper text reads a missing fact
// instead of costing a hostile request seconds of CPU.
const MAX_DEPTH = 24;

function parseExpr(s, ctx) {
  ctx.depth = (ctx.depth || 0) + 1;
  try {
    if (ctx.depth > MAX_DEPTH) return { fact: "unknown.too_deep", op: "eq", value: null };
    return parseGroup(s, ctx);
  } finally {
    ctx.depth -= 1;
  }
}

const FILLER_FRAGMENT =
  /^(?:(?:also|too|then|but|first|after that|after this(?: one| rule)?|as well|of the rules|finally|now|so|and|or|please|in that case|in this case|if so|once that matches|when that happens|in which case|that is)\s*)+$/i;

// Words that only introduce a clause in the middle of a sentence ("provided that").
const MID_LEAD =
  /^(?:(?:but |and |or )?(?:only )?(?:if|when|whenever|where|provided(?: that)?|as long as|so long as|assuming(?: that)?|in case|given that|on condition that)\b[\s,]*)+/i;

function parseGroup(s, ctx) {
  s = s.replace(/^[\s,.;:]+|[\s,.;:]+$/g, "").replace(MID_LEAD, "");
  if (!s) return { all: [] };

  const not = NOT_RE.exec(s);
  if (not && listHeader(not[1])) return { not: parseExpr(not[1], ctx) };
  const pre = splitBeforeGroup(s);
  if (pre) {
    const nodes = [parseExpr(pre.left, ctx), parseExpr(pre.group, ctx)];
    return pre.joiner === "or" ? { any: nodes } : { all: nodes };
  }
  // A group said with a header takes everything after its colon.
  const header = listHeader(s);
  if (header) {
    const { items } = splitTop(header.rest);
    // A header inside the list opens a group that runs to the end of it.
    const inner = items.findIndex((p, i) => i < items.length - 1 && HEADER_COLON.test(p) && (listHeader(p) || splitBeforeGroup(p)));
    if (inner >= 0) items.splice(inner, items.length - inner, items.slice(inner).join(", "));
    const nodes = items.map((p) => parseExpr(p, ctx));
    return header.kind === "any" ? { any: nodes } : { all: nodes };
  }

  // Top level first: "either A or B, and C" is a group and then a clause.
  const split = splitTop(s);
  // "dormant, meaning they were last active 180 days ago": the restatement is the clause.
  for (let i = 0; i + 1 < split.items.length; i++) {
    const m = /^(?:meaning|that is|i\.e\.|in other words|which means)\b[\s,]*(?:that\s+)?/i.exec(split.items[i + 1]);
    if (m && !FILLER_FRAGMENT.test(split.items[i + 1])) {
      split.items[i + 1] = split.items[i + 1].slice(m[0].length);
      split.items.splice(i, 1);
      split.joiners.splice(i, 1);
      i -= 1;
    }
  }
  // Words left over from the outcome ("also", "but first") are not clauses.
  const keep = split.items.map((t) => !FILLER_FRAGMENT.test(t));
  const items = split.items.filter((_, i) => keep[i]);
  const joiners = split.joiners.filter((_, i) => keep[i]);
  if (items.length > 1) {
    const inner = joiners.slice(0, -1);
    const usesOr = inner.includes("or") && !inner.includes("and");
    const nodes = items.map((p) => parseExpr(p, ctx));
    if (usesOr) return { any: nodes };
    // "A and B or C" with no grouping word: and binds tighter, so (A and B) or C
    if (inner.includes("or")) {
      const runs = [[nodes[0]]];
      for (let i = 1; i < nodes.length; i++) {
        if (inner[i - 1] === "or") runs.push([nodes[i]]);
        else runs[runs.length - 1].push(nodes[i]);
      }
      return { any: runs.map((r) => (r.length === 1 ? r[0] : { all: r })) };
    }
    return { all: nodes };
  }
  const one = items[0] || s;
  const not1 = NOT_RE.exec(one);
  if (not1) return { not: parseExpr(not1[1], ctx) };
  let m = /^both\s+(.*)$/is.exec(one);
  if (m) return { all: splitPair(m[1], "and").map((p) => parseExpr(p, ctx)) };
  m = /^either\s+(.*)$/is.exec(one);
  if (m) return { any: splitPair(m[1], "or").map((p) => parseExpr(p, ctx)) };
  return parseAtom(one, ctx);
}

// "not" covers one unit: a group or a single clause.
function parseUnit(s, ctx) {
  if (listHeader(s) || /^(?:both|either)\b/i.test(s)) return parseExpr(s, ctx);
  const { items } = splitTop(s);
  return parseExpr(items[0] || s, ctx);
}

// ---------- atoms ----------

function tokenValue(token, ctx) {
  const t = token.trim().replace(/^the (?:number|string|boolean)\s+/i, "");
  if (/^Q\d+Q$/i.test(t)) return ctx.quotes[Number(t.slice(1, -1))];
  if (/^-?\d+(?:\.\d+)?$/.test(t)) return Number(t);
  if (/^true$/i.test(t)) return true;
  if (/^false$/i.test(t)) return false;
  if (/^null$/i.test(t)) return null;
  if (new RegExp(`^${ENUM_WORDS}$`, "i").test(t)) return /^\d/.test(t) ? t : t.toUpperCase();
  return undefined;
}

const WINDOW_RE = /\bin the (?:last |past |previous )?(\d+) minutes?(?: before| leading up to| prior to)?(?: this (?:one|event|payment|transaction|transfer|cash-out|login))?/i;

function stripWindow(s) {
  const m = WINDOW_RE.exec(s);
  if (!m) return { text: s, window: null };
  return { text: s.slice(0, m.index) + " " + s.slice(m.index + m[0].length), window: Number(m[1]) };
}

const VAL = String.raw`(?:the (?:number|string) )?(-?\d+(?:\.\d+)?|Q\d+Q|true|false|null)(?![\w+-])`;
const NUM = String.raw`(-?\d+(?:\.\d+)?)`;
const UNIT = String.raw`(?:\s+(?:taka|minutes?|days?|times?|hours?|percent|%|o'clock))?(?:\s+old)?`;
const COMPARATORS = [
  [new RegExp(String.raw`\bis not equal to ${VAL}`, "i"), "neq"],
  [new RegExp(String.raw`\b(?:other than|different from|apart from|besides|except for|except) ${VAL}`, "i"), "neq"],
  [new RegExp(String.raw`\b(?:is not|are not|was not|were not|isn't|aren't|wasn't|weren't) ${VAL}`, "i"), "neq"],
  [new RegExp(String.raw`\bis something other than ${VAL}`, "i"), "neq"],
  [new RegExp(String.raw`\b(?:does not equal|differs from|is different from) ${VAL}`, "i"), "neq"],
  [new RegExp(String.raw`\b(?:at least|not less than|no less than) ${NUM}`, "i"), "gte"],
  [new RegExp(String.raw`${NUM}${UNIT}(?:\s+ago)?\s*OR_MORE`, "i"), "gte"],
  [new RegExp(String.raw`\b(?:no more than|at most|not more than) ${NUM}`, "i"), "lte"],
  [new RegExp(String.raw`${NUM}${UNIT}(?:\s+ago)?\s*OR_LESS`, "i"), "lte"],
  [new RegExp(String.raw`\b(?:more than|greater than) ${NUM}`, "i"), "gt"],
  [new RegExp(String.raw`\b(?:less than|fewer than) ${NUM}`, "i"), "lt"],
  [new RegExp(String.raw`\b(?:exceeds?|exceeded|exceeding|is above|is over|goes above|goes over|above|over) ${NUM}`, "i"), "gt"],
  [new RegExp(String.raw`\b(?:is below|is under|falls below|goes below|below|under) ${NUM}`, "i"), "lt"],
  [new RegExp(String.raw`\bup to ${NUM}`, "i"), "lte"],
  [new RegExp(String.raw`\b(?:is|are|was|were|equals?|being|has been|have been) (?:exactly |equal to )?${VAL}`, "i"), "eq"],
  [new RegExp(String.raw`\b(?:exactly|equal to) ${VAL}`, "i"), "eq"],
  [new RegExp(String.raw`\b(?:was |were )?(?:done |made |carried out |performed )?(?:by|via|through|using) ${VAL}`, "i"), "eq"],
];

function findComparison(text, ctx) {
  const listM = /\b(is one of|is none of|contains any of|is any of)\s+L(\d+)L/i.exec(text);
  if (listM) {
    const word = listM[1].toLowerCase();
    return {
      op: word === "is none of" ? "not_in" : word === "contains any of" ? "contains_any" : "in",
      value: ctx.lists[Number(listM[2])].map((t) => tokenValue(t, ctx)),
      subject: text.slice(0, listM.index) + " " + text.slice(listM.index + listM[0].length),
    };
  }
  if (/\bPRESENTVAL\b/.test(text)) {
    return { op: "is_missing", value: null, negate: true, subject: text.replace(/\b(?:is|are|was|were)?\s*PRESENTVAL\b/i, " ") };
  }
  if (/\bMISSINGNULL\b/.test(text)) {
    return { op: "is_missing", value: null, subject: text.replace(/\b(?:is|are|was|were)?\s*MISSINGNULL\b/i, " ") };
  }
  // "the memo contains "gift"" is a one-value contains any of
  const has = /\b(does not |doesn't |do not |don't )?(?:contains?|includes?|mentions?)(?: the (?:word|text|phrase))? (Q\d+Q)(?![\w+-])/i.exec(text);
  if (has) {
    return { op: "contains_any", value: [tokenValue(has[2].toUpperCase(), ctx)], negate: !!has[1], subject: text.slice(0, has.index) + " " + text.slice(has.index + has[0].length) };
  }
  // "the memo has "urgent" in it", "the word "urgent" appears in the memo"
  const inside = /\b(?:has|have|had) (Q\d+Q) (?:somewhere )?in (?:it|them)\b|\b(?:the (?:word|text|phrase) )?(Q\d+Q) (?:appears|shows up|is found|occurs) (?:somewhere )?in\b/i.exec(text);
  if (inside) {
    return { op: "contains_any", value: [tokenValue((inside[1] || inside[2]).toUpperCase(), ctx)], subject: text.slice(0, inside.index) + " " + text.slice(inside.index + inside[0].length) };
  }
  for (const [re, op] of COMPARATORS) {
    const m = re.exec(text);
    if (!m) continue;
    const token = m[1];
    const value = tokenValue(/^q\d+q$/i.test(token) ? token.toUpperCase() : token, ctx);
    return { op, value, subject: text.slice(0, m.index) + " " + text.slice(m.index + m[0].length) };
  }
  // A lone quoted value after any other wording ("made in "Dhaka"") is an equality.
  const quoted = text.match(/\bQ\d+Q\b/g);
  if (quoted && quoted.length === 1) {
    const m = new RegExp(String.raw`\b${quoted[0]}\b`).exec(text);
    // "made outside "Dhaka"", "not made in "Dhaka"" say not equal
    const denied = /\b(?:outside|away from|not|never|isn't|aren't|wasn't|weren't|other than)\b/i.test(text.slice(0, m.index));
    const subject = (text.slice(0, m.index) + " " + text.slice(m.index + m[0].length)).replace(/\b(?:outside|away from|other than)\b/gi, " ");
    return { op: denied ? "neq" : "eq", value: tokenValue(quoted[0], ctx), subject };
  }
  return null;
}

// The table fixes two amount filters inside features. Mark them so the
// threshold is not read as the comparison of the clause.
function markFilters(s) {
  if (!/\b(?:number of|how many|count)\b/i.test(s) && !/\bin the (?:last |past |previous )?\d+ minutes\b/i.test(s)) return s;
  let t = s;
  if (/\b(?:transfers?|cash-?outs?)\b/i.test(t)) {
    t = t.replace(/\b(?:of |worth |with an amount of |whose amount is |where the amount is )?(?:at least 10000(?: Taka)?|10000(?: Taka)? OR_MORE)\b/i, " BIGFILTER ");
  }
  if (/\bcard\b/i.test(t)) {
    t = t.replace(/\b(?:of |worth |with an amount of |whose amount is |where the amount is )?(?:(?:no more than|at most) 100(?: Taka)?|100(?: Taka)? OR_LESS)\b/i, " SMALLFILTER ");
  }
  return t;
}

const TIMES_WORDS = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twice: 2, double: 2, triple: 3, thrice: 3 };
const TIMES_RE =
  /\b(?:(\d+|two|three|four|five|six|seven|eight|nine|ten) times|(twice|double|triple|thrice))(?: the| their| his| her| its| this)?(?: customer's| account's)?(?: usual| normal| typical)?(?: average)? (?:monthly (?:average|outflow|outgoing|out|spend(?:ing)?)|average monthly)(?: outgoing| outflow| spend(?:ing)?| out| amount)?\b/i;

// A fragment merged onto the clause before it is a second comparison on the
// same subject when both sides compare something.
function splitJoined(rawText, ctx) {
  const pieces = protect(rawText).split(/\s*\bJOIN_(and|or)\b\s*/);
  if (pieces.length === 1) return null;
  const compares = (t) => findComparison(stripWindow(markFilters(t)).text, ctx) !== null;
  const groups = [pieces[0]];
  const joins = [];
  for (let i = 1; i < pieces.length; i += 2) {
    const last = groups[groups.length - 1];
    const next = pieces[i + 1];
    if (compares(last) && compares(next)) {
      const cmp = findComparison(markFilters(last), ctx);
      groups.push(`${cmp.subject} ${next}`);
      joins.push(pieces[i]);
    } else {
      groups[groups.length - 1] = `${last} ${next}`;
    }
  }
  if (groups.length === 1) return { text: groups[0] };
  const nodes = groups.map((g) => parseAtom(g, ctx));
  return { node: joins.includes("or") && !joins.includes("and") ? { any: nodes } : { all: nodes } };
}

// "(it's) a transfer of more than 30000 Taka": the kind, then a size
const SIZED_RE = new RegExp(
  String.raw`^(?:(?:it is|it's|this is|it was|the event is|(?:the|this) (?:payment|transaction|event) is|(?:the customer |they |he |she )?(?:now )?(?:sends?|makes?|made|sent|pays?|takes? out|does|(?:is|are) (?:sending|making|paying|doing))) )?(an? (?:(?:MFS )?cash-?out|transfer|card payment|bill payment|(?:utility )?bill)) (?:(of|for|worth|whose amount is|with an amount of|with an amount that is|for an amount of|where the amount is|that is|which is|amounting to|totall?ing) )?(.+)$`,
  "i"
);
// What a size starts with: a comparison word or the number itself
const SIZE_START = /^(?:more|less|fewer|greater|at (?:least|most)|no (?:more|less)|not (?:more|less)|over|above|under|below|exactly|up to|exceeding|-?\d|BETWEEN_)/i;
const hasUnknown = (node) =>
  node.fact ? node.fact.startsWith("unknown.") : node.not ? hasUnknown(node.not) : (node.all || node.any || []).some(hasUnknown);

// A real number, not the digits inside a quote or list placeholder
const hasNumber = (t) => /\d/.test(t.replace(/\b[QL]\d+[QL]\b/gi, " "));

function parseAtom(rawText, ctx) {
  // "Any payment of ...", "Every card payment of ...", "Transfers of ..." name one payment
  // only when a size or a payee follows, so "all transfers in the last 30 minutes" stays a feature
  const ONE = String.raw`(?= (?:of|for|worth|that (?:is|are)|which (?:is|are)|above|over|exceeding|to (?:a|an|the|this|new)\b))`;
  rawText = rawText
    .trim()
    .replace(new RegExp(String.raw`^(?:any|every|each|all)\s+(?=(?:outgoing )?(?:payments?|transactions?|transfers?|(?:MFS )?cash-?outs?|card payments?|bill payments?)${ONE})`, "i"), "a ")
    .replace(new RegExp(String.raw`^(?:an? )?(transfer|(?:MFS )?cash-?out|card payment|bill payment)s${ONE}`, "i"), (m, k) => `a ${k}`)
    .replace(/^(?:an? |the )?(?:outgoing )?(?:payments?|transactions?) (?:of|for|worth|that is|which is) (?=more|less|fewer|greater|at (?:least|most)|no |not |over|above|under|below|exactly|up to|exceeding|-?\d|BETWEEN_)/i, "the amount is ");
  // "an elderly customer sends ..." is the segment and then the rest about the customer
  const who = /^(?:an?|the) (elderly|students?|salaried|business|expat family|general)(?: customer| person| client)?('s)? (?!customers?\b)(.+)$/i.exec(rawText.trim());
  if (who && /\b(?:sends?|sent|pays?|paid|makes?|made|transfers?|goes|is|has|had|was|logs?|cash(?:es)?)\b/i.test(who[3])) {
    const rest = parseAtom(`the customer${who[2] || ""} ${who[3]}`, ctx);
    // only when the rest reads as something known; otherwise the clause is read whole as before
    if (!hasUnknown(rest)) return { all: [parseAtom(`the customer is ${who[1]}`, ctx), rest] };
  }
  // "the transfer from an elderly customer is ..." names the segment inside the subject
  const from = /^(the|this) ((?:MFS )?cash-?out|transfer|card payment|bill payment|payment|transaction) (?:from|by|made by|sent by|of) (?:an?|the) (elderly|students?|salaried|business|expat family|general)(?: customer| person| client)? (.+)$/i.exec(rawText.trim());
  if (from) return { all: [parseAtom(`the customer is ${from[3]}`, ctx), parseAtom(`${from[1]} ${from[2]} ${from[4]}`, ctx)] };
  // "the transfer is more than 5000 Taka" is the kind and the amount
  const own = /^(?:the|this) ((?:MFS )?cash-?out|transfer|card payment|bill payment)(?: itself)? (?:is|was|comes to|totals) (.+)$/i.exec(rawText.trim());
  if (own && hasNumber(own[2]) && !/\b(?:minutes?|hours?|days?|seconds?|percent|times)\b|%/i.test(own[2])) {
    return { all: [parseAtom(`it's a ${own[1]}`, ctx), parseAtom(`the amount is ${own[2]}`, ctx)] };
  }
  // "it's a transfer of more than 30000 Taka" is the kind and the amount
  let sized = SIZED_RE.exec(rawText.trim());
  if (sized && !(sized[2] || SIZE_START.test(sized[3]))) sized = null;
  if (sized && (!hasNumber(sized[3]) || /\bminutes?\b|\bin the (?:last|past|previous)\b|\bearlier\b|\bbefore (?:this|it|that|now)\b/i.test(sized[3]))) sized = null;
  // "the customer cashes out more than 5000 Taka", "pays a bill of more than 5000 Taka"
  const verb = sized ? null : /^(?:the customer|they|he|she) (?:(cash(?:es)? out)|pays? an? (?:utility )?(bill)(?: of| for| worth)?) (.+)$/i.exec(rawText.trim());
  if (verb && hasNumber(verb[3]) && SIZE_START.test(verb[3]) && !/\bminutes?\b/i.test(verb[3])) {
    return { all: [parseAtom(verb[1] ? "it's a cash-out" : "it's a bill payment", ctx), parseAtom(`the amount is ${verb[3]}`, ctx)] };
  }
  if (sized) sized = [sized[0], sized[1].replace(/ bill$/i, " bill payment"), sized[3]];
  if (sized) {
    // "a transfer of 30000 Taka or more to a payee they have never paid before" is three clauses
    const to = /^(.*?\d.*?)\s+(to (?:a|the|this|that|an) (?:new )?payee\b.*)$/i.exec(sized[2]);
    if (to) {
      return { all: [parseAtom(`it's ${sized[1]}`, ctx), parseAtom(`the amount is ${to[1]}`, ctx), parseAtom(`it's ${sized[1]} ${to[2]}`, ctx)] };
    }
    return { all: [parseAtom(`it's ${sized[1]}`, ctx), parseAtom(`the amount is ${sized[2]}`, ctx)] };
  }
  const joined = splitJoined(rawText, ctx);
  if (joined && joined.node) return joined.node;
  if (joined) rawText = joined.text;
  let text = markFilters(protect(rawText).replace(/\s+/g, " ").trim());

  // "between 0 and 5" includes both ends
  const range = /\b(?:is |are |was |were )?BETWEEN_(-?\d+)_(-?\d+)(?: inclusive)?/.exec(text);
  if (range) {
    const at = (words) => parseAtom(text.slice(0, range.index) + ` is ${words} ` + text.slice(range.index + range[0].length), ctx);
    return { all: [at(`at least ${range[1]}`), at(`at most ${range[2]}`)] };
  }
  // "3 times the monthly average" is the percent built-in
  const times = TIMES_RE.exec(text);
  if (times) {
    const word = (times[1] || times[2]).toLowerCase();
    const n = /^\d+$/.test(word) ? Number(word) : TIMES_WORDS[word];
    text = `${text.slice(0, times.index)}${n * 100} percent${text.slice(times.index + times[0].length)} percent of monthly average`;
  }

  const empty = /\b(all|any)(?: one)? of an empty list of conditions\b/i.exec(text);
  if (empty) return empty[1].toLowerCase() === "all" ? { all: [] } : { any: [] };

  const { text: noWindow, window } = stripWindow(text);
  const cmp = findComparison(noWindow, ctx);
  const subject = (cmp ? cmp.subject : noWindow).replace(/\s+/g, " ").trim();
  const env = {
    subject: subject.toLowerCase(),
    full: text.toLowerCase(),
    window,
    op: cmp ? cmp.op : null,
    value: cmp ? cmp.value : undefined,
  };
  for (const rule of FACT_RULES) {
    const leaf = rule(env);
    if (leaf) return cmp && cmp.negate ? { not: leaf } : leaf;
  }
  // Something the table does not define reads a missing fact.
  return { fact: `unknown.${subject.slice(0, 40)}`, op: env.op || "eq", value: env.value === undefined ? null : env.value };
}

// ---------- ruleset ----------

// A sentence that only announces a group ("Two things must be true.")
const ALL_SENTENCE =
  /^(?:(?:all|both|each|every one) of (?:these|them|the following)(?: things| conditions)?|(?:two|three|four|five|\d+|all|both) (?:things|conditions)|the following)(?: (?:must|need to|have to|should))?(?: all| both)? (?:be true|is true|hold|apply|be met|is met|come together|are true|are met|hold true|all hold|are all true)$/i;
const ANY_SENTENCE =
  /^(?:any one|at least one|one or more|any) of (?:these|them|the following)(?: things| conditions)?(?: is enough| will do| is true| holds| (?:must|needs to|has to|should) (?:be true|hold))$/i;
// A sentence that only names the kind of event ("This rule is only about cash-outs.")
const SCOPE_SENTENCE =
  /^(?:(?:this rule|the rule|it|this) (?:only )?(?:applies|is|counts) (?:only )?(?:to|about|for) |(?:look|looking) (?:only )?at |consider |check |only (?:for|on) |for )?(?:an? |the |any |all )?((?:MFS )?cash-?outs?|transfers?|card payments?|bill payments?)(?: only)?$/i;
const ORDINAL_LEAD = /^(?:first(?:ly)?|second(?:ly)?|third(?:ly)?|fourth|fifth|also|finally|next|plus|in addition|additionally|moreover|on top of that|besides that)\b,?\s*/i;

// Each sentence of the condition is its own part; sentences add up unless a
// sentence like "Any one of these is enough." says otherwise.
function conditionOf(parts, ctx) {
  const nodes = [];
  const scopes = [];
  let kind = "all";
  for (const raw of parts) {
    let t = tidyCondition(raw);
    for (;;) {
      const before = t;
      t = tidyCondition(t.replace(ORDINAL_LEAD, ""));
      if (t === before) break;
    }
    if (!t) continue;
    if (ALL_SENTENCE.test(t)) continue;
    const scope = SCOPE_SENTENCE.exec(t);
    if (scope) {
      scopes.push(parseAtom(`it's a ${scope[1].replace(/s$/i, "")}`, ctx));
      continue;
    }
    if (ANY_SENTENCE.test(t)) {
      kind = "any";
      continue;
    }
    nodes.push(parseExpr(protect(t), ctx));
  }
  // the kind named on its own limits the whole rule, even an any-group
  if (scopes.length && kind === "any" && nodes.length > 1) return { all: [...scopes, { any: nodes }] };
  if (scopes.length) nodes.push(...scopes);
  if (nodes.length === 0) return { all: [] };
  if (nodes.length === 1) return nodes[0];
  return kind === "any" ? { any: nodes } : { all: nodes };
}

// A spoken rule is a few hundred characters. A far longer text is not one the
// desk would say, and parsing it would only cost CPU, so it never matches.
const MAX_TEXT = 4000;

// A label before the rule ("Rule 7:", "R-7 -", "3."), a quote around the whole text,
// "(priority 5)" and "!" are not part of what the rule says.
function tidyRuleText(text) {
  let t = String(text).trim();
  if (/^["“].*["”]$/s.test(t) && !/["“”]/.test(t.slice(1, -1))) t = t.slice(1, -1).trim();
  t = t.replace(/^(?:rule\s+)?(?:#?\d{1,4}|[A-Z]{1,6}-[A-Za-z0-9_-]+|R\d+)\s*[:.)-]\s+(?=[A-Za-z])/i, "");
  t = t.replace(/\s*\((?:priority|prio|p)\s*[:=]?\s*\d+\)/gi, "");
  // Other words for the three decisions
  t = t
    .replace(/\b(?:put it on hold|send it to the analysts|flag it for review|flag it|place it on hold)\b/gi, "hold it")
    .replace(/\b(?:reject|block|deny|refuse) it\b/gi, "decline it")
    .replace(/\b(?:allow it|let it through|let it pass|clear it)\b/gi, "approve it");
  return t.replace(/!+(?=\s|$)/g, ".");
}

function compileRule(rule) {
  if (String(rule.text).length > MAX_TEXT) {
    return {
      id: rule.id,
      priority: rule.priority,
      when: { fact: "unknown.text_too_long", op: "eq", value: null },
      then: { decision: "APPROVE", reason: "NONE", freeze: false },
      stop: false,
    };
  }
  const { text, quotes, lists } = prepare(tidyRuleText(rule.text));
  const ctx = { quotes, lists };
  const { outcome, parts } = splitRule(text);
  const when = conditionOf(parts, ctx);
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

// Ids tie-break by Unicode code point, not by UTF-16 unit (they differ for characters above U+FFFF).
function byCodePoint(a, b) {
  const x = Array.from(String(a));
  const y = Array.from(String(b));
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = x[i].codePointAt(0) - y[i].codePointAt(0);
    if (d !== 0) return d;
  }
  return x.length - y.length;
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
      compiled = {
        id: raw.id,
        priority: raw.priority,
        when: NEVER,
        then: { decision: "APPROVE", reason: "NONE", freeze: false },
        stop: false,
      };
    }
    rules.push(compiled);
    collectFacts(compiled.when, keys);
  }
  rules.sort((a, b) => a.priority - b.priority || byCodePoint(a.id, b.id));
  return {
    version: ruleset.version,
    default: ruleset.default,
    rules,
    factKeys: [...keys].filter(isKnownFact),
  };
}

module.exports = { compileRuleset, compileRule, prepare, splitRule, tidyCondition };
