const test = require("node:test");
const assert = require("node:assert/strict");
const { compileRule } = require("./src/compile");
const CASES = require("./test/fixtures/clauses");

// Random condition trees, said with the desk's grouping words, built from clauses
// that are already known to compile on their own. Seeded, so every run is the same.
const LEAVES = CASES.filter(([, fact]) => !String(fact).startsWith("unknown")).map(([text, fact, op, value]) => ({ text, leaf: { fact, op, value } }));

function makeRandom(seed) {
  let s = seed;
  const rnd = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
  return { rnd, pick: (a) => a[Math.floor(rnd() * a.length)] };
}

function generate({ rnd, pick }, depth) {
  if (depth === 0 || rnd() < 0.35) return { t: "leaf", ...pick(LEAVES) };
  const kind = pick(["all", "any", "not"]);
  if (kind === "not") return { t: "not", c: generate({ rnd, pick }, depth - 1) };
  const n = pick([2, 2, 3]);
  return { t: kind, cs: Array.from({ length: n }, () => generate({ rnd, pick }, depth - 1)) };
}

function say(node, top, rnd) {
  if (node.t === "leaf") return node.text;
  if (node.t === "not") return `it is not the case that ${say(node.c, false, rnd)}`;
  const parts = node.cs.map((c) => say(c, false, rnd));
  if (top && parts.length === 3 && rnd() < 0.5) {
    return `${node.t === "all" ? "all of these" : "any one of these"}: ${parts.join("; ")}`;
  }
  const [open, join] = node.t === "all" ? ["both", "and"] : ["either", "or"];
  if (parts.length === 2) return `${open} ${parts[0]} ${join} ${parts[1]}`;
  return `${open} ${parts[0]} ${join} ${open} ${parts[1]} ${join} ${parts[2]}`;
}

const expected = (n) => (n.t === "leaf" ? n.leaf : n.t === "not" ? { not: expected(n.c) } : { [n.t]: n.cs.map(expected) });

// Nested groups of the same kind mean the same thing, so they are flattened before comparing.
function flatten(c) {
  if (c.all) return { all: c.all.flatMap((x) => (x.all ? flatten(x).all : [flatten(x)])) };
  if (c.any) return { any: c.any.flatMap((x) => (x.any ? flatten(x).any : [flatten(x)])) };
  if (c.not) return { not: flatten(c.not) };
  return c;
}

const OUTCOMES = [
  [(c) => `If ${c}, then decline it as an account takeover, freeze the account, and don't check any further rules.`, ["DECLINE", "ACCOUNT_TAKEOVER", true, true]],
  [(c) => `Hold it for the analysts as mule activity when ${c}. Keep checking the rest.`, ["HOLD", "MULE_ACTIVITY", false, false]],
  [(c) => `Decline it as card testing and keep checking the rest if ${c}.`, ["DECLINE", "CARD_TESTING", false, false]],
  [(c) => `When ${c}, approve it with no fraud reason. Don't check any further rules.`, ["APPROVE", "NONE", false, true]],
  [(c) => `Decline it as a social engineering scam. Freeze the account. Keep checking the rest. This applies when ${c}.`, ["DECLINE", "SOCIAL_ENGINEERING_SCAM", true, false]],
  [(c) => `Look for this: ${c}. When you see it, hold it as a dormant reactivation and don't check any further rules.`, ["HOLD", "DORMANT_REACTIVATION", false, true]],
];

for (const seed of [1, 2, 3, 4, 5, 6]) {
  test(`random groups said in words, seed ${seed}`, () => {
    const random = makeRandom(seed);
    for (let i = 0; i < 150; i++) {
      const tree = generate(random, 3);
      if (tree.t === "leaf") continue;
      const [form, outcome] = random.pick(OUTCOMES);
      const text = form(say(tree, true, random.rnd));
      const rule = compileRule({ id: "R", priority: 1, enabled: true, text });
      assert.deepEqual(flatten(rule.when), flatten(expected(tree)), text);
      assert.deepEqual([rule.then.decision, rule.then.reason, rule.then.freeze, rule.stop], outcome, text);
    }
  });
}
