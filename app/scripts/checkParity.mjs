// Check the TypeScript port of Balance against the Python reference on random meals:
//   .venv/Scripts/python Optimizers/make_random_meals.py 5000 | node app/scripts/checkParity.mjs
// Reads the meals and the reference's results from standard input, in the format of
// test_vectors/meals.json, and compares them with the same rules as the shared test meals:
// rounded amounts exactly, other numbers to within 1e-4. Exits with 1 if any meal differs.
import { text } from "node:stream/consumers";

const balancer = await import(new URL("../src/ketoBalance.ts", import.meta.url).href);
await balancer.loadSolver();
const { cases } = JSON.parse(await text(process.stdin));

function differences(actual, expected, where, exact = false, found = []) {
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual) || actual.length !== expected.length) {
      found.push(`${where}: ${JSON.stringify(actual)} instead of ${JSON.stringify(expected)}`);
    } else {
      expected.forEach((e, i) => differences(actual[i], e, `${where}[${i}]`, exact, found));
    }
  } else if (typeof expected === "object" && expected !== null) {
    if (typeof actual !== "object" || actual === null) {
      found.push(`${where}: ${JSON.stringify(actual)} instead of ${JSON.stringify(expected)}`);
      return found;
    }
    const keys = (o) => Object.keys(o).sort().join(", ");
    if (keys(actual) !== keys(expected)) found.push(`${where}: fields ${keys(actual)} instead of ${keys(expected)}`);
    for (const [key, value] of Object.entries(expected)) {
      differences(actual[key], value, `${where}.${key}`, key === "amounts" && expected.rounded === true, found);
    }
  } else if (typeof expected === "number" && !exact) {
    if (typeof actual !== "number" || Math.abs(actual - expected) > 1e-4) {
      found.push(`${where}: ${actual} instead of ${expected}`);
    }
  } else if (actual !== expected) {
    found.push(`${where}: ${JSON.stringify(actual)} instead of ${JSON.stringify(expected)}`);
  }
  return found;
}

let failed = 0;
const start = performance.now();
for (const c of cases) {
  const found = differences(balancer.balance(c.meal), c.expected, c.name);
  if (found.length > 0) {
    failed += 1;
    if (failed <= 5) console.log(`${found.slice(0, 5).join("\n")}\n  meal: ${JSON.stringify(c.meal)}\n`);
  }
}
const seconds = ((performance.now() - start) / 1000).toFixed(1);
console.log(`${cases.length - failed} of ${cases.length} meals give the reference's results (${seconds} s)`);
process.exitCode = failed > 0 ? 1 : 0;
