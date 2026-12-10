// Shows what a spoken rule compiles to: node scripts/compile.js "If the amount is ..."
const { compileRule } = require("../src/compile");

const text = process.argv.slice(2).join(" ");
if (!text) {
  console.log('usage: node scripts/compile.js "<rule text>"');
  process.exit(1);
}
const rule = compileRule({ id: "RULE", priority: 1, enabled: true, text });
console.log(JSON.stringify({ when: rule.when, then: rule.then, stop: rule.stop }, null, 2));

const unknown = [];
(function walk(c) {
  if (c.all) c.all.forEach(walk);
  else if (c.any) c.any.forEach(walk);
  else if (c.not) walk(c.not);
  else if (c.fact.startsWith("unknown.")) unknown.push(c.fact.slice(8));
})(rule.when);
if (unknown.length) {
  console.log("\nNot in the keyword table, read as a missing fact:");
  for (const u of unknown) console.log(`  - ${u}`);
}
