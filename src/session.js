const { parseTs, parseDay } = require("./time");
const { MONEY_IN, MONEY_OUT } = require("./validate");
const { runRules } = require("./evaluate");
const { compileRuleset } = require("./compile");

const ack = () => ({
  decision: "ACK",
  reason_codes: ["NONE"],
  matched_rules: [],
  actions: [],
});

const SIMPLE_EXPLANATIONS = {
  APPROVE: "Approved",
  HOLD: "Held for analyst review",
  DECLINE: "Declined",
};

// One simulated night: balances, holds, freezes, history and the live rules.
class Night {
  constructor(config) {
    this.config = config;
    this.holdCapacity = config.hold_capacity_per_hour;
    this.accounts = new Map();
    for (const a of config.accounts) {
      this.accounts.set(a.account_id, {
        customerId: a.customer_id,
        balance: a.balance,
        frozen: false,
      });
    }
    this.ruleset = null;
    this.history = [];
    this.fraudPayees = new Set();
    this.holds = new Map();
    this.holdsUsed = new Map();
    this.beneficiaryAdds = new Map();
    this.view = {
      isMoneyOut: false,
      balance: 0,
      fraudPayees: this.fraudPayees,
      dayOf: parseDay,
      lastBeneficiaryAdd: (customerId, accountId) =>
        this.beneficiaryAdds.get(`${customerId}\u0000${accountId}`),
    };
  }

  setRules(rules) {
    this.ruleset = compileRuleset(rules);
  }

  hasAccount(id) {
    return this.accounts.has(id);
  }

  // Applies one valid, in-order event. Returns { status, body }.
  apply(ev) {
    const ts = parseTs(ev.ts);
    const cur = { type: ev.type, ev, sec: ts.sec, hour: ts.hour, dayNum: ts.dayNum, hourKey: ts.hourKey };

    if (MONEY_IN.has(ev.type) || MONEY_OUT.has(ev.type)) {
      return { status: 200, body: this.money(cur) };
    }
    if (ev.type === "RULES_UPDATE") {
      this.setRules(ev.rules);
      return { status: 200, body: ack() };
    }
    if (ev.type === "ANALYST_VERDICT") {
      this.verdict(ev);
      return { status: 200, body: ack() };
    }
    if (ev.type === "BENEFICIARY_ADD") {
      this.beneficiaryAdds.set(`${ev.customer.id}\u0000${ev.beneficiary.account_id}`, ts.sec);
    }
    if (ev.type !== "SESSION_END") this.history.push(cur);
    return { status: 200, body: ack() };
  }

  money(cur) {
    const ev = cur.ev;
    const account = this.accounts.get(ev.account_id);

    if (MONEY_IN.has(ev.type)) {
      account.balance += ev.amount;
      this.history.push(cur);
      return {
        ...ack(),
        decision: "APPROVE",
        balance_after: account.balance,
        explanation: `Approved: ${ev.amount} credited, incoming money is never blocked.`,
      };
    }

    const early = (code, text) => {
      this.history.push(cur);
      return {
        decision: "DECLINE",
        reason_codes: [code],
        matched_rules: [],
        actions: [],
        balance_after: account.balance,
        explanation: text,
      };
    };
    if (account.frozen) return early("ACCOUNT_FROZEN", "Declined: the source account is frozen.");
    if (account.balance < ev.amount) {
      return early(
        "INSUFFICIENT_FUNDS",
        `Declined: available balance ${account.balance} is lower than ${ev.amount}.`
      );
    }

    this.view.isMoneyOut = true;
    this.view.balance = account.balance;
    const out = this.ruleset
      ? runRules(this.ruleset, { cur, history: this.history, view: this.view })
      : { decision: "APPROVE", reasons: ["NONE"], matched: [], freeze: false, facts: {} };
    this.view.isMoneyOut = false;

    let { decision, reasons } = out;
    if (decision === "HOLD") {
      const used = this.holdsUsed.get(cur.hourKey) || 0;
      if (used >= this.holdCapacity) {
        decision = "APPROVE";
        reasons = ["HOLD_CAPACITY_EXCEEDED"];
      } else {
        this.holdsUsed.set(cur.hourKey, used + 1);
      }
    }

    const actions = [];
    if (decision === "DECLINE" && out.freeze) {
      actions.push({ type: "FREEZE", account_id: ev.account_id });
      account.frozen = true;
    }

    const toAccount =
      ev.type === "TRANSFER" && ev.rail === "INTERNAL" ? ev.counterparty.account_id : null;
    if (decision === "APPROVE") {
      account.balance -= ev.amount;
      this.credit(toAccount, ev.amount);
    } else if (decision === "HOLD") {
      account.balance -= ev.amount;
      this.holds.set(ev.seq, { open: true, account: ev.account_id, amount: ev.amount, toAccount });
    }

    this.history.push(cur);
    const matchedText = out.matched.length ? ` by ${out.matched.join(", ")}` : "";
    return {
      decision,
      reason_codes: reasons,
      matched_rules: out.matched,
      actions,
      balance_after: account.balance,
      facts: out.facts,
      explanation: `${SIMPLE_EXPLANATIONS[decision]}${matchedText} (${reasons.join(", ")}).`,
    };
  }

  credit(accountId, amount) {
    if (accountId === null) return;
    const target = this.accounts.get(accountId);
    if (target) target.balance += amount;
  }

  verdict(ev) {
    const ref = this.history.find((rec) => rec.ev.seq === ev.ref_seq);
    if (!ref || ref.ev.seq >= ev.seq) return;
    if (ev.verdict === "FRAUD" && ref.type === "TRANSFER") {
      this.fraudPayees.add(ref.ev.counterparty.account_id);
    }
    const hold = this.holds.get(ev.ref_seq);
    if (!hold || !hold.open) return;
    hold.open = false;
    if (ev.verdict === "FRAUD") {
      this.accounts.get(hold.account).balance += hold.amount;
    } else {
      this.credit(hold.toAccount, hold.amount);
    }
  }
}

module.exports = { Night, ack };
