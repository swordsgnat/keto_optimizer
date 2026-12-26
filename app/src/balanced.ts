/**
 * The balanced side of the screen: the amounts Balance found, kept with the meal they were found
 * for. It stays when the meal is changed, marked out of date until Balance runs again (or the
 * meal is changed back), and is saved with the meal.
 */

import type { BalanceResult } from "./ketoBalance";
import { isAim, summarize, toMealInput, type BalancedMeal, type Ingredient, type MealState, type MealSummary } from "./meal";
import type { Settings } from "./settings";

type Found = Pick<Settings, "method" | "kitchenMeasures">;
type Food = Pick<MealState, "ingredients" | "goals">;

/** The ingredient to have the most or the least of, which then decides how the meal changes; undefined if there's none. */
export function aimedItem(meal: Food): Ingredient | undefined {
  return meal.ingredients.find((item) => isAim(item.option));
}

/** All that Balance's answer depends on, as text to compare: the meal, and the settings that count for it. */
export function balanceKey(meal: Food, settings: Found): string {
  const method = aimedItem(meal) === undefined ? settings.method : null;
  return JSON.stringify([toMealInput(meal, settings), method]);
}

/**
 * Balance's answer as the balanced side, or null when the meal can't be balanced. Balance may
 * answer with several methods; the one chosen is taken, or another when that one isn't there
 * (reaching the goal takes more than a few changes, or can't be done in proportion, or two give
 * the same amounts).
 */
export function balancedFrom(meal: Food, settings: Found, result: BalanceResult): BalancedMeal | null {
  const { ingredients, goals } = meal;
  const { method, kitchenMeasures } = settings;
  if (result.status === "balanced") {
    return { ingredients, goals, amounts: ingredients.map((item) => item.amount), strategy: null, rounded: true, tolerance: null,
             method, kitchenMeasures };
  }
  const suggestion = result.suggestions.find((each) => each.strategy === method) ?? result.suggestions[0];
  if (result.status !== "ok" || suggestion === undefined) return null;
  const { amounts, strategy, rounded, tolerance } = suggestion;
  return { ingredients, goals, amounts, strategy, rounded, tolerance, method, kitchenMeasures };
}

/** Whether the amounts are still what Balance would find: the meal (and, if given, the settings) as it was then. */
export function isCurrent(balanced: BalancedMeal, meal: Food, settings: Found = balanced): boolean {
  return balanceKey(balanced, balanced) === balanceKey(meal, settings);
}

/** The meal with its balanced amounts. */
export function balancedMeal(balanced: BalancedMeal): Food {
  return {
    ingredients: balanced.ingredients.map((item, i) => ({ ...item, amount: balanced.amounts[i] })),
    goals: balanced.goals,
  };
}

/**
 * The balanced amounts' totals and status. Where rounding moved the ratio further from the goal
 * than usual, they're "close" to the goal rather than above or below it.
 */
export function summarizeBalanced(balanced: BalancedMeal): MealSummary {
  const summary = summarize(balancedMeal(balanced));
  return summary.status === "above" || summary.status === "below" ? { ...summary, status: "close" } : summary;
}

/** The meal as it would be cooked: with its balanced amounts if they're up to date, else as it was typed. */
export function mealToCook(meal: MealState): { meal: Food; summary: MealSummary } {
  return meal.balanced !== undefined && isCurrent(meal.balanced, meal)
    ? { meal: balancedMeal(meal.balanced), summary: summarizeBalanced(meal.balanced) }
    : { meal, summary: summarize(meal) };
}
