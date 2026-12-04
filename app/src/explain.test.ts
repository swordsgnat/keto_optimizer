/** Tests for explain.ts: every problem in the test meals (test_vectors/meals.json) in plain words. */

import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { explainProblem, roundingNote } from "./explain";
import type { Problem, Suggestion } from "./ketoBalance";

const cases: { name: string; meal: { goals: { ratio: number } }; expected: { problem: Problem | null } }[] = JSON.parse(
  readFileSync(new URL("../../test_vectors/meals.json", import.meta.url), "utf8"),
).cases;

describe("every problem in the shared meals is explained", () => {
  const problems = cases.filter((c) => c.expected.problem !== null);
  test.each(problems.map((c) => [c.name, c] as const))("%s", (_, c) => {
    const explanation = explainProblem(c.expected.problem!, c.meal.goals.ratio);
    expect(explanation.headline).not.toBe("This meal can't be balanced.");
    expect(`${explanation.headline} ${explanation.advice} ${explanation.details.join(" ")}`).not.toMatch(/undefined|null|NaN/);
  });
});

test("the wording names the foods and numbers", () => {
  const byName = (name: string) => {
    const found = cases.find((c) => c.name === name)!;
    return explainProblem(found.expected.problem!, found.meal.goals.ratio);
  };
  expect(byName("no fat source")).toMatchObject({
    headline: "This meal can't reach 3:1.",
    advice: expect.stringContaining("the fattiest here is Chicken at 0.12:1"),
  });
  expect(byName("too fatty").advice).toContain("the leanest here is Cream at 6.36:1");
  expect(byName("calorie cap too low")).toMatchObject({
    advice: "Loosen this limit:",
    details: ["Calories of at most 500 kcal: the closest this meal can come at 3:1 is 983 kcal."],
  });
  expect(byName("dinner to 3:1, chicken locked")).toEqual({
    headline: "Reaching 3:1 would take this meal to at least 983 kcal.",
    advice: "Balance keeps calories within 50% of what the meal has now, so at most 406 kcal here. Let more amounts "
      + "change or loosen their limits, choose a goal closer to the meal's ratio, or set your own calorie limits in Goals.",
    details: [],
  });
  expect(explainProblem({ code: "limits-conflict", conflicts: [
    { limit: "protein", side: "min", value: 30, closest: 12 },
    { limit: "kcal", side: "min", value: 230, closest: 120, default: true },
  ] }, 1.5).details).toEqual([
    "Protein of at least 30 g: the closest this meal can come at 1.5:1 is 12 g.",
    "Calories within 50% of what the meal has now, so at least 230 kcal (or set your own limits in Goals): the "
      + "closest this meal can come at 1.5:1 is 120 kcal.",
  ]);
  expect(explainProblem({ code: "ratio-too-high", target: 3, highest: 2.4, fattiest: "Butter", fattiestRatio: 80,
                          limitsInTheWay: true }).advice).toBe(
    "The highest it can reach is 2.4:1. Let more amounts change or loosen their limits, or lower your goal.");
  expect(explainProblem({ code: "something-new" }).headline).toBe("This meal can't be balanced.");
});

test("a carbs limit is called as Goals counts carbs", () => {
  const problem: Problem = { code: "limits-conflict", conflicts: [{ limit: "carbs", side: "max", value: 20, closest: 26 }] };
  expect(explainProblem(problem, 2, true).details).toEqual(["Net carbs of at most 20 g: the closest this meal can come at 2:1 is 26 g."]);
  expect(explainProblem(problem, 2).details).toEqual(["Carbs of at most 20 g: the closest this meal can come at 2:1 is 26 g."]);
});

test("rounding notes", () => {
  const base: Suggestion = { strategy: "fewest", amounts: [1], exact: [1], changed: [0], rounded: true, tolerance: 0.05,
                             ratio: 2.01, totals: { kcal: 1, fat: 1, protein: 1, carbs: 1 } };
  expect(roundingNote(base)).toBeNull();
  expect(roundingNote({ ...base, tolerance: 0.1, ratio: 2.08 })).toBe("Rounding to whole grams moves the ratio a little, to 2.08:1.");
  expect(roundingNote({ ...base, rounded: false, tolerance: null })).toContain("keep a decimal");
  expect(roundingNote({ ...base, tolerance: 0.2, ratio: 1.84 }, true)).toBe("Rounding to kitchen measures moves the ratio a little, to 1.84:1.");
  expect(roundingNote({ ...base, rounded: false, tolerance: null }, true)).toContain("can't be rounded to kitchen measures");
});
