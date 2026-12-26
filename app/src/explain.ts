/**
 * Balance in plain language: what each option and method does, why a meal can't reach its goals
 * (the codes and their numbers come from ketoBalance's explain), and notes about its answer.
 */

import { aimedItem, summarizeBalanced } from "./balanced";
import { formatGrams, formatKcal, formatRatio } from "./format";
import { CALORIE_RANGE, DEFAULT_TOLERANCE, FEWEST_MAX_CHANGES, type Conflict, type LimitName, type Problem } from "./ketoBalance";
import { limitsSet, summarize, type BalancedMeal, type Ingredient, type MealState, type Option } from "./meal";
import type { Method, Settings } from "./settings";

export interface Explanation {
  headline: string;
  advice: string;
  details: string[];
}

/** Each ingredient option: its name, its name on the ingredient's row, and what it does. */
export const OPTION_TEXT: Record<Option, { title: string; chip: string; description: string }> = {
  free: { title: "Free to change", chip: "", description: "Balance may add to it or cut it." },
  fixed: { title: "Fix", chip: "Fixed", description: "Balance keeps this amount exactly." },
  up: { title: "Only increase", chip: "Only increase", description: "Balance may add to it, but never cuts it." },
  down: { title: "Only decrease", chip: "Only decrease", description: "Balance may cut it, but never adds to it." },
  most: { title: "Maximize", chip: "Maximize", description: "As much of it as your goal allows. One ingredient at a time." },
  least: { title: "Minimize", chip: "Minimize", description: "As little of it as your goal allows. One ingredient at a time." },
};

export const METHOD_TEXT: Record<Method, { title: string; description: string }> = {
  fewest: { title: "Fewest changes", description: "Adjusts as few ingredients as it can." },
  spread: { title: "Spread it out", description: "Adjusts everything a little." },
  proportional: { title: "Keep proportions", description: "Adjusts everything as closely in proportion as it can. Good for baking." },
};

/** What Balance will do, under its button: "Fewest changes, whole grams". */
export function balanceSummary(meal: Pick<MealState, "ingredients" | "goals">, settings: Settings): string {
  const aimed = aimedItem(meal);
  const how = aimed === undefined ? METHOD_TEXT[settings.method].title : `${OPTION_TEXT[aimed.option].title} ${aimed.name}`;
  return `${how}, ${settings.kitchenMeasures ? "kitchen measures" : "whole grams"}`;
}

const LIMIT_NAMES: Record<LimitName, string> = { kcal: "Calories", fat: "Fat", protein: "Protein", carbs: "Carbs" };

function limitAmount(name: LimitName, value: number): string {
  return name === "kcal" ? `${formatKcal(value)} kcal` : `${formatGrams(value)} g`;
}

/** The calorie range Balance keeps unless the user sets calorie limits (ketoBalance's CALORIE_RANGE). */
export const KEPT_CALORIES = `within ${CALORIE_RANGE * 100}% of what the meal has now`;

function conflictText(conflict: Conflict, target: number | null, netCarbs: boolean): string {
  const bound = `${conflict.side === "min" ? "at least" : "at most"} ${limitAmount(conflict.limit, conflict.value)}`;
  const name = conflict.limit === "carbs" && netCarbs ? "Net carbs" : LIMIT_NAMES[conflict.limit];
  const limit = conflict.default
    ? `Calories ${KEPT_CALORIES}, so ${bound} (or set your own limits in Balance's options)`
    : `${name} of ${bound}`;
  const at = target === null ? "" : ` at ${formatRatio(target)}`;
  if (conflict.closest === null) return `${limit}: without it, the meal could reach the goal.`;
  return `${limit}: the closest this meal can come${at} is ${limitAmount(conflict.limit, conflict.closest)}.`;
}

/**
 * Why a meal can't be balanced, from the problem in Balance's result and the meal's goals: its
 * ratio, and whether carbs count as net carbs (a carbs limit is then called "Net carbs", as in Balance's options).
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
    case "no-most":
      return {
        headline: `Nothing limits how much ${text("name")} this meal can have.`,
        advice: "It doesn't move the ratio or the calories enough to reach a limit. Set an \"at most\" for it in its options, "
          + "or for the meal's calories in Balance's options.",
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
            + "closer to the meal's ratio, or set your own calorie limits in Balance's options.",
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

/** How many of the amounts Balance changed (counted as they're shown, to a decimal). */
export function changeCount(balanced: BalancedMeal): number {
  return balanced.ingredients.filter((item, i) => Math.abs(balanced.amounts[i] - item.amount) >= 0.05).length;
}

/**
 * What maximizing or minimizing came to: "much Spinach as your goal allows", and the calories it
 * was kept to, as they're often what stops it (the most can even be less than the meal had).
 */
function aimReached(aimed: Ingredient, { goals }: BalancedMeal): string {
  const much = `${aimed.option === "most" ? "much" : "little"} ${aimed.name} as your goal`;
  return limitsSet(goals.limits).some(([name]) => name === "kcal") ? `${much} and limits allow`
    : `${much} allows, keeping the calories within ${CALORIE_RANGE * 100}% of your meal's`;
}

/**
 * The percentage of the meal (by its calories) that the balanced amounts make, when that's only
 * because whole eggs and the like come out better that way; null when it's within 10%, or when
 * limits or kept amounts may be the reason.
 */
function resizedTo(balanced: BalancedMeal): number | null {
  const { ingredients, goals, kitchenMeasures } = balanced;
  const held = ingredients.some((item) => item.option !== "free" || item.min !== null || item.max !== null);
  if (!kitchenMeasures || held || limitsSet(goals.limits).length > 0) return null;
  const share = Math.round((summarizeBalanced(balanced).kcal / summarize(balanced).kcal) * 100);
  return Math.abs(share - 100) >= 10 ? share : null;
}

/** What there is to say about Balance's amounts, under them: nothing more in the usual case. */
export function balancedNotes(balanced: BalancedMeal): string[] {
  const notes: string[] = [];
  const aimed = aimedItem(balanced);
  if (balanced.strategy === null) {
    notes.push(aimed === undefined ? "Already balanced: the ratio is within 0.05 of your goal."
      : `Already balanced: this is as ${aimReached(aimed, balanced)}.`);
  } else if (aimed !== undefined) {
    notes.push(`As ${aimReached(aimed, balanced)}.`);
  } else if (balanced.method === "fewest" && changeCount(balanced) > FEWEST_MAX_CHANGES) {
    notes.push(`Your goal takes changes to more than ${FEWEST_MAX_CHANGES} ingredients, so they're spread out.`);
  } else if (balanced.method === "proportional" && balanced.strategy !== "proportional") {
    notes.push("Your goal can't be reached in proportion, so the changes are spread out.");
  } else if (balanced.strategy === "proportional") {
    const share = resizedTo(balanced);
    if (share !== null) notes.push(`This makes about ${share}% of your meal, so that its measures come out in proportion.`);
  }
  const to = balanced.kitchenMeasures ? "kitchen measures" : "whole grams";
  if (!balanced.rounded) {
    notes.push(`These amounts can't be rounded to ${to} without moving the ratio, so they keep a decimal.`);
  } else if (balanced.tolerance !== null && balanced.tolerance > DEFAULT_TOLERANCE + 1e-9) {
    notes.push(`Rounding to ${to} moves the ratio a little, to ${formatRatio(summarizeBalanced(balanced).ratio)}.`);
  }
  return notes;
}
