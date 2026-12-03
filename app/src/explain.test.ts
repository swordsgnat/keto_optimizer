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
  expect(explainProblem({ code: "ratio-too-high", target: 3, highest: 2.4, fattiest: "Butter", fattiestRatio: 80,
                          limitsInTheWay: true }).advice).toBe(
    "The highest it can reach is 2.4:1. Let more amounts change or loosen their limits, or lower your goal.");
  expect(explainProblem({ code: "something-new" }).headline).toBe("This meal can't be balanced.");
});

test("rounding notes", () => {
  const base: Suggestion = { strategy: "fewest", amounts: [1], exact: [1], changed: [0], rounded: true, tolerance: 0.05,
                             ratio: 2.01, totals: { kcal: 1, fat: 1, protein: 1, carbs: 1 } };
  expect(roundingNote(base)).toBeNull();
  expect(roundingNote({ ...base, tolerance: 0.1, ratio: 2.08 })).toBe("Rounding to whole grams moves the ratio a little, to 2.08:1.");
  expect(roundingNote({ ...base, rounded: false, tolerance: null })).toContain("keep a decimal");
});
