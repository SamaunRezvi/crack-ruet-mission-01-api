const { parseTs, parseDay } = require("./time");

class Invalid extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

const EVENT_TYPES = new Set([
  "ANALYST_VERDICT",
  "BENEFICIARY_ADD",
  "BILL_PAY",
  "CARD_TXN",
  "DEVICE_CHANGE",
  "LOGIN",
  "MFS_CASHOUT",
  "PASSWORD_RESET",
  "REMITTANCE_IN",
  "RULES_UPDATE",
  "SALARY_CREDIT",
  "SESSION_END",
  "SESSION_START",
  "SIM_SWAP",
  "TRANSFER",
]);
const MONEY_IN = new Set(["SALARY_CREDIT", "REMITTANCE_IN"]);
const MONEY_OUT = new Set(["TRANSFER", "MFS_CASHOUT", "CARD_TXN", "BILL_PAY"]);

const SEGMENTS = ["STUDENT", "SALARIED", "BUSINESS", "ELDERLY", "EXPAT_FAMILY", "GENERAL"];
const AGE_BANDS = ["18-25", "26-35", "36-45", "46-59", "60+"];
const RAILS = ["NPSB", "BEFTN", "RTGS", "INTERNAL"];
const ENTRY_MODES = ["ONLINE", "POS"];
const VERDICTS = ["FRAUD", "LEGIT"];
const DECISIONS = ["APPROVE", "HOLD", "DECLINE"];
const REASONS = [
  "ACCOUNT_TAKEOVER",
  "MULE_ACTIVITY",
  "SOCIAL_ENGINEERING_SCAM",
  "CARD_TESTING",
  "DORMANT_REACTIVATION",
  "NONE",
];

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const missing = () => new Invalid(400, "MISSING_FIELD");
const invalid = () => new Invalid(400, "INVALID_FIELD");

function present(obj, key) {
  const v = obj[key];
  if (v === undefined || v === null) throw missing();
  return v;
}

const bad = () => {
  throw invalid();
};

const check = {
  str: (v) => typeof v === "string" || bad(),
  int: (v) => Number.isSafeInteger(v) || bad(),
  nonNeg: (v) => (Number.isSafeInteger(v) && v >= 0) || bad(),
  pos: (v) => (Number.isSafeInteger(v) && v > 0) || bad(),
  bool: (v) => typeof v === "boolean" || bad(),
  ts: (v) => parseTs(v) !== null || bad(),
  obj: (v) => isObj(v) || bad(),
  oneOf: (list) => (v) => list.includes(v) || bad(),
};

function fields(obj, spec) {
  for (const [key, test] of spec) {
    test(present(obj, key));
  }
}

const CUSTOMER = [
  ["id", check.str],
  ["segment", check.oneOf(SEGMENTS)],
  ["age_band", check.oneOf(AGE_BANDS)],
  ["account_age_days", check.nonNeg],
  ["last_active_days", check.nonNeg],
  ["avg_monthly_out", check.nonNeg],
  ["home_geo", check.str],
];

const customerBlock = (v) => {
  check.obj(v);
  fields(v, CUSTOMER);
};

const counterpartyBlock = (v) => {
  check.obj(v);
  fields(v, [
    ["account_id", check.str],
    ["bank", check.str],
    ["name", check.str],
  ]);
  if (!("first_seen" in v)) throw missing();
  if (v.first_seen !== null && parseDay(v.first_seen) === null) throw invalid();
};

const merchantBlock = (v) => {
  check.obj(v);
  fields(v, [
    ["id", check.str],
    ["category", check.str],
    ["country", check.str],
  ]);
};

const beneficiaryBlock = (v) => {
  check.obj(v);
  fields(v, [
    ["account_id", check.str],
    ["bank", check.str],
    ["name", check.str],
  ]);
};

function validateRuleset(v) {
  check.obj(v);
  fields(v, [
    ["version", check.str],
    [
      "default",
      (d) => {
        check.obj(d);
        fields(d, [
          ["decision", check.oneOf(DECISIONS)],
          ["reason", check.oneOf(REASONS)],
        ]);
      },
    ],
    [
      "rules",
      (list) => {
        if (!Array.isArray(list)) throw invalid();
        for (const rule of list) {
          check.obj(rule);
          fields(rule, [
            ["id", check.str],
            ["priority", check.int],
            ["enabled", check.bool],
            ["text", check.str],
          ]);
        }
      },
    ],
  ]);
}

const config = (v) => {
  check.obj(v);
  fields(v, [
    ["night_start", check.ts],
    ["night_end", check.ts],
    ["hold_capacity_per_hour", check.nonNeg],
    ["gap_timeout_ms", check.nonNeg],
    [
      "accounts",
      (list) => {
        if (!Array.isArray(list)) throw invalid();
        for (const a of list) {
          check.obj(a);
          fields(a, [
            ["account_id", check.str],
            ["customer_id", check.str],
            ["balance", check.int],
          ]);
        }
      },
    ],
    ["rules", validateRuleset],
  ]);
};

const customer = ["customer", customerBlock];
const account = ["account_id", check.str];
const amount = ["amount", check.pos];

const TYPE_FIELDS = {
  ANALYST_VERDICT: [
    ["ref_seq", check.pos],
    ["verdict", check.oneOf(VERDICTS)],
  ],
  BENEFICIARY_ADD: [customer, ["beneficiary", beneficiaryBlock]],
  BILL_PAY: [customer, account, amount, ["biller_category", check.str]],
  CARD_TXN: [
    customer,
    account,
    amount,
    ["card_id", check.str],
    ["merchant", merchantBlock],
    ["entry_mode", check.oneOf(ENTRY_MODES)],
  ],
  DEVICE_CHANGE: [
    customer,
    ["old_device_id", check.str],
    ["new_device_id", check.str],
  ],
  LOGIN: [customer, ["device_id", check.str], ["geo", check.str], ["success", check.bool]],
  MFS_CASHOUT: [customer, account, amount, ["agent_id", check.str], ["geo", check.str]],
  PASSWORD_RESET: [customer, ["device_id", check.str], ["method", check.str]],
  REMITTANCE_IN: [customer, account, amount, ["source_country", check.str]],
  RULES_UPDATE: [["rules", validateRuleset]],
  SALARY_CREDIT: [customer, account, amount, ["source", check.str]],
  SESSION_END: [],
  SESSION_START: [["config", config]],
  SIM_SWAP: [customer],
  TRANSFER: [
    customer,
    account,
    amount,
    ["rail", check.oneOf(RAILS)],
    ["device_id", check.str],
    ["geo", check.str],
    ["counterparty", counterpartyBlock],
  ],
};

// Pass 1: shape of the body, type and envelope. Throws Invalid.
function checkEnvelope(body) {
  if (!isObj(body)) throw new Invalid(400, "MALFORMED_JSON");
  for (const key of ["session_id", "seq", "type", "ts", "received_at"]) {
    present(body, key);
  }
  check.str(body.session_id);
  check.pos(body.seq);
  check.str(body.type);
  check.ts(body.ts);
  check.ts(body.received_at);
  // The bank never receives an event before it happened
  if (parseTs(body.received_at).sec < parseTs(body.ts).sec) throw invalid();
  if (!EVENT_TYPES.has(body.type)) throw new Invalid(400, "UNKNOWN_TYPE");
}

// Pass 2: fields of the type. Throws Invalid.
function checkFields(body) {
  fields(body, TYPE_FIELDS[body.type]);
  if (body.memo !== undefined && body.memo !== null) check.str(body.memo);
}

module.exports = {
  Invalid,
  EVENT_TYPES,
  MONEY_IN,
  MONEY_OUT,
  checkEnvelope,
  checkFields,
};
