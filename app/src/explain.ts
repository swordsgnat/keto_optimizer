/**
 * Balance's results in plain language: why a meal can't reach its goals (see
 * keto_balance.explain for the codes and their numbers), and what each suggestion does.
 */

import { CALORIE_RANGE, DEFAULT_TOLERANCE, type Conflict, type LimitName, type Problem, type Strategy, type Suggestion } from "./ketoBalance";
import { formatGrams, formatKcal, formatRatio } from "./format";

export interface Explanation {
  headline: string;
  advice: string;
  details: string[];
}

export const STRATEGIES: Record<Strategy, { title: string; description: string }> = {
  fewest: { title: "Fewest changes", description: "Changes as few ingredients as it can." },
  spread: { title: "Spread it out", description: "Small changes to everything that isn't kept as is." },
  favorites: { title: "Favor what I like", description: "More of what you like and less of what you don't." },
};

const LIMIT_NAMES: Record<LimitName, string> = { kcal: "Calories", fat: "Fat", protein: "Protein", carbs: "Carbs" };

function limitAmount(name: LimitName, value: number): string {
  return name === "kcal" ? `${formatKcal(value)} kcal` : `${formatGrams(value)} g`;
}

/** The calorie range Balance keeps unless the user sets calorie limits (see keto_balance's CALORIE_RANGE). */
export const KEPT_CALORIES = `within ${CALORIE_RANGE * 100}% of what the meal has now`;

function conflictText(conflict: Conflict, target: number | null, netCarbs: boolean): string {
  const bound = `${conflict.side === "min" ? "at least" : "at most"} ${limitAmount(conflict.limit, conflict.value)}`;
  const name = conflict.limit === "carbs" && netCarbs ? "Net carbs" : LIMIT_NAMES[conflict.limit];
  const limit = conflict.default
    ? `Calories ${KEPT_CALORIES}, so ${bound} (or set your own limits in Goals)`
    : `${name} of ${bound}`;
  const at = target === null ? "" : ` at ${formatRatio(target)}`;
  if (conflict.closest === null) return `${limit}: without it, the meal could reach the goal.`;
  return `${limit}: the closest this meal can come${at} is ${limitAmount(conflict.limit, conflict.closest)}.`;
}

/**
 * Why a meal can't be balanced, from the problem in Balance's result and the meal's goals: its
 * ratio, and whether carbs count as net carbs (a carbs limit is then called "Net carbs", as in Goals).
 */
export function explainProblem(problem: Problem, goalRatio: number | null = null, netCarbs = false): Explanation {
  const value = (key: string): number | null => (typeof problem[key] === "number" ? (problem[key] as number) : null);
  const text = (key: string): string => String(problem[key] ?? "");
  const ratio = (key: string): string => formatRatio(value(key));
  const targetValue = value("target") ?? goalRatio;
  const target = formatRatio(targetValue);
  switch (problem.code) {
    case "no-ingredients":
      return { headline: "Add an ingredient first.", advice: "Add the foods in your meal, then balance it.", details: [] };
    case "bad-value":
      return {
        headline: "Something in the meal isn't a valid number.",
        advice: "Check the amounts, limits and goal.",
        details: problem.detail ? [text("detail")] : [],
      };
    case "no-protein-or-carbs":
      return {
        headline: "This meal has no ratio yet.",
        advice: "The ratio compares fat with protein and carbs, and these ingredients can't supply any protein "
          + "or carbs. Add a food that has some, or stop keeping one at zero.",
        details: [],
      };
    case "ratio-too-high":
      if (problem.limitsInTheWay) {
        return {
          headline: `This meal can't reach ${target} with the amounts you're keeping and their limits.`,
          advice: `The highest it can reach is ${ratio("highest")}. Let more amounts change or loosen their limits, `
            + "or lower your goal.",
          details: [],
        };
      }
      return {
        headline: `This meal can't reach ${target}.`,
        advice: `A meal's ratio can't be higher than its fattiest ingredient's, and the fattiest here is `
          + `${text("fattiest")} at ${ratio("fattiestRatio")}. Add a fattier food, such as butter or oil, or `
          + "lower your goal.",
        details: [],
      };
    case "ratio-too-low":
      if (problem.limitsInTheWay) {
        return {
          headline: `This meal can't get down to ${target} with the amounts you're keeping and their limits.`,
          advice: `The lowest it can reach is ${ratio("lowest")}. Let more amounts change or loosen their limits, `
            + "or raise your goal.",
          details: [],
        };
      }
      return {
        headline: `This meal can't get down to ${target}.`,
        advice: `A meal's ratio can't be lower than its leanest ingredient's, and the leanest here is `
          + `${text("leanest")} at ${ratio("leanestRatio")}. Add a leaner food, such as lean meat, eggs or `
          + "vegetables, or raise your goal.",
        details: [],
      };
    case "limits-conflict": {
      const conflicts = (problem.conflicts ?? []) as Conflict[];
      if (conflicts.length === 0) {
        return {
          headline: "These goals can't all be met together.",
          advice: "The amounts you're keeping and the limits rule each other out. Let more amounts change, or "
            + "loosen a limit.",
          details: [],
        };
      }
      if (conflicts.length === 1 && conflicts[0].default) {
        // the calorie range kept by default: only the meal's kept amounts and their limits can be in its way
        const [{ side, value, closest }] = conflicts;
        const reached = closest === null ? null : limitAmount("kcal", closest);
        return {
          headline: reached === null ? `Reaching ${target} would change this meal's calories too much.`
            : side === "max" ? `Reaching ${target} would take this meal to at least ${reached}.`
            : `Reaching ${target} would take this meal down to ${reached} or less.`,
          advice: `Balance keeps calories ${KEPT_CALORIES}, so ${side === "max" ? "at most" : "at least"} `
            + `${limitAmount("kcal", value)} here. Let more amounts change or loosen their limits, choose a goal `
            + "closer to the meal's ratio, or set your own calorie limits in Goals.",
          details: [],
        };
      }
      return {
        headline: "The ratio can be reached, but not within every limit.",
        advice: conflicts.length === 1 ? "Loosen this limit:" : "Loosen one of these limits:",
        details: conflicts.map((conflict) => conflictText(conflict, targetValue, netCarbs)),
      };
    }
    default:
      return { headline: "This meal can't be balanced.", advice: `(Reason: ${problem.code}.)`, details: [] };
  }
}

/** A note about rounding to whole grams, or to kitchen measures; null when there's nothing to say. */
export function roundingNote(suggestion: Suggestion, kitchenMeasures = false): string | null {
  const to = kitchenMeasures ? "kitchen measures" : "whole grams";
  if (!suggestion.rounded) {
    return `These amounts can't be rounded to ${to} without moving the ratio, so they keep a decimal.`;
  }
  if (suggestion.tolerance !== null && suggestion.tolerance > DEFAULT_TOLERANCE + 1e-9) {
    return `Rounding to ${to} moves the ratio a little, to ${formatRatio(suggestion.ratio)}.`;
  }
  return null;
}
