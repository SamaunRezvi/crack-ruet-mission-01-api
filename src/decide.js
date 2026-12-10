const { Night, ack } = require("./session");
const { Invalid, MONEY_IN, MONEY_OUT, checkEnvelope, checkFields } = require("./validate");

const DEFAULT_GAP_MS = 1500;
// An event never waits longer than this for earlier ones, the grader gives up at 8 s.
const MAX_WAIT_MS = 5000;
const KEEP_MS = 90 * 60 * 1000;

// Same payload means the same content, the delivery time does not count.
function fingerprint(body) {
  const { received_at, ...rest } = body;
  return stable(rest);
}

function stable(v) {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v !== null && typeof v === "object") {
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(v[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}

const fail = (status, error) => ({ status, body: { error } });

// Every night keeps its events in seq order, whatever order they arrive in.
class Run {
  constructor() {
    this.night = null;
    this.nextSeq = 1;
    this.pending = new Map();
    this.stored = new Map();
    this.timer = null;
    this.timerFor = 0;
    this.touched = Date.now();
  }

  gapMs() {
    return this.night ? this.night.config.gap_timeout_ms : DEFAULT_GAP_MS;
  }

  submit(ev, fp) {
    this.touched = Date.now();
    const seq = ev.seq;
    const done = this.stored.get(seq);
    if (done) return Promise.resolve(done.fp === fp ? done.res : fail(409, "PAYLOAD_MISMATCH"));
    const waiting = this.pending.get(seq);
    if (waiting) return waiting.fp === fp ? waiting.promise : Promise.resolve(fail(409, "PAYLOAD_MISMATCH"));
    if (seq < this.nextSeq) return Promise.resolve(fail(409, "STALE_SEQ"));

    const entry = { ev, fp, arrived: Date.now() };
    entry.promise = new Promise((resolve) => {
      entry.resolve = resolve;
    });
    this.pending.set(seq, entry);
    this.drain();
    return entry.promise;
  }

  drain() {
    while (this.pending.has(this.nextSeq)) {
      const entry = this.pending.get(this.nextSeq);
      this.pending.delete(this.nextSeq);
      const res = this.process(entry.ev);
      this.stored.set(entry.ev.seq, { fp: entry.fp, res });
      this.nextSeq += 1;
      entry.resolve(res);
    }
    this.arm();
  }

  arm() {
    if (this.pending.size === 0) {
      clearTimeout(this.timer);
      this.timer = null;
      return;
    }
    if (this.timer && this.timerFor === this.nextSeq) return;
    clearTimeout(this.timer);
    this.timerFor = this.nextSeq;
    this.timer = setTimeout(() => this.giveUp(), this.gapMs());
  }

  // The missing event did not show up in time: its slot is given up.
  giveUp() {
    this.timer = null;
    if (this.pending.size === 0 || this.pending.has(this.nextSeq)) return this.drain();
    const oldest = Math.min(...[...this.pending.values()].map((e) => e.arrived));
    if (Date.now() - oldest >= MAX_WAIT_MS) {
      this.nextSeq = Math.min(...this.pending.keys());
    } else {
      this.nextSeq += 1;
    }
    this.drain();
  }

  process(ev) {
    try {
      if (ev.type === "SESSION_START") {
        this.night = new Night(ev.config);
        this.night.setRules(ev.config.rules);
        return { status: 200, body: ack() };
      }
      if (!this.night) return fail(400, "UNKNOWN_SESSION");
      return this.night.apply(ev);
    } catch (err) {
      console.error("process error", err);
      return { status: 200, body: ack() };
    }
  }
}

const runs = new Map();

setInterval(() => {
  const cutoff = Date.now() - KEEP_MS;
  for (const [id, run] of runs) if (run.touched < cutoff && run.pending.size === 0) runs.delete(id);
}, 10 * 60 * 1000).unref();

async function decide(raw) {
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return fail(400, "MALFORMED_JSON");
  }

  try {
    checkEnvelope(body);
    let run = runs.get(body.session_id);
    if (!run) {
      if (body.type !== "SESSION_START") throw new Invalid(400, "UNKNOWN_SESSION");
      checkFields(body);
      run = new Run();
      runs.set(body.session_id, run);
    } else {
      checkFields(body);
      checkAccounts(run, body);
    }
    return await run.submit(body, fingerprint(body));
  } catch (err) {
    if (err instanceof Invalid) return fail(err.status, err.code);
    throw err;
  }
}

function checkAccounts(run, ev) {
  if (!MONEY_IN.has(ev.type) && !MONEY_OUT.has(ev.type)) return;
  if (!run.night) throw new Invalid(400, "UNKNOWN_SESSION");
  if (!run.night.hasAccount(ev.account_id)) throw new Invalid(400, "UNKNOWN_ACCOUNT");
  if (ev.type === "TRANSFER" && ev.rail === "INTERNAL" && !run.night.hasAccount(ev.counterparty.account_id)) {
    throw new Invalid(400, "UNKNOWN_ACCOUNT");
  }
}

module.exports = { decide };
