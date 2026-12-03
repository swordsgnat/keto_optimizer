/** Tests for nutrition.ts, the same cases as Food_Data/test_food_data.py's for the rules it ports. */

import { describe, expect, test } from "vitest";
import { checkValues, cleanFiber, energyMismatch, netCarbs, type Basis, type Values } from "./nutrition";

const GOOD: Values = { kcal: 100, fat: 5, protein: 5, carbs: 5, fiber: 1 };

function check(basis: Basis = "g", changes: Partial<Values> = {}): [string | null, string[], Values] {
  const values = { ...GOOD, ...changes };
  const [problem, repairs] = checkValues(values, basis);
  return [problem, repairs, values];
}

describe("checkValues", () => {
  test("plausible values pass unchanged", () => {
    expect(check()).toEqual([null, [], GOOD]);
  });

  test("a small negative becomes 0, but a large one is rejected", () => {
    const [problem, , values] = check("g", { carbs: -0.4 });
    expect(problem).toBeNull();
    expect(values.carbs).toBe(0);
    expect(check("g", { fat: -3 })[0]).toBe("negative value");
  });

  test("a missing macro is filled only when the energy accounts for it", () => {
    const [problem, , values] = check("g", { kcal: 884, fat: 100, protein: null, carbs: null });   // an oil
    expect(problem).toBeNull();
    expect([values.protein, values.carbs]).toEqual([0, 0]);
    expect(check("g", { kcal: 500, fat: 35, protein: null, carbs: 5 })[0]).toBe("missing protein");
    expect(check("g", { kcal: null, carbs: null })[0]).toBe("missing kcal and carbs");
  });

  test("energy is estimated when missing or impossible", () => {
    const [, repairs, values] = check("g", { kcal: null });
    expect(values.kcal).toBe(9 * 5 + 4 * 10);
    expect(repairs).toEqual(["missing energy estimated from macros"]);
    expect(check("g", { kcal: 1000, fat: 100, protein: 0, carbs: 0 })[2].kcal).toBe(900);
  });

  test("the macro total limit depends on the basis", () => {
    const syrup = { fat: 0, protein: 0, carbs: 120, kcal: 480 };
    expect(check("g", syrup)[0]).toBe("fat + protein + carbs too high");
    expect(check("ml", syrup)[0]).toBeNull();
  });
});

test("fiber larger than carbs is dropped", () => {
  const values: Values = { kcal: 50, fat: 0, protein: 0, carbs: 5, fiber: 9 };
  expect(cleanFiber(values)).toBe(true);
  expect(values.fiber).toBeNull();
});

test("energy mismatch", () => {
  expect(energyMismatch({ kcal: 100, fat: 10, protein: 1, carbs: 1, fiber: null })).toBe(false);
  expect(energyMismatch({ kcal: 500, fat: 10, protein: 1, carbs: 1, fiber: null })).toBe(true);
  // the Open Food Facts entry for a skyr whose per-100 g fields held its per-serving numbers
  expect(energyMismatch({ kcal: 100, fat: 7, protein: 18, carbs: 8, fiber: 0 })).toBe(true);
});

test("net carbs are never negative or -0", () => {
  expect(netCarbs(5, 2)).toBe(3);
  expect(netCarbs(2, 5)).toBe(0);
  expect(Object.is(netCarbs(0, 0), 0)).toBe(true);
  expect(netCarbs(4, null)).toBe(4);
});
