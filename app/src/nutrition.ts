/**
 * Checking a food's nutrition values: the cleaning rules of Food_Data/food_data.py
 * (check_values, clean_fiber, energy_mismatch), ported for values that reach the app
 * without going through the data build, such as Open Food Facts products and values typed
 * from a label. Values are per 100 g, or per 100 ml when the basis is "ml".
 */

export const NUTRIENTS = ["kcal", "fat", "protein", "carbs", "fiber"] as const;
export type Nutrient = (typeof NUTRIENTS)[number];
export type Values = Record<Nutrient, number | null>;
export type Basis = "g" | "ml";

/**
 * How a label counts carbohydrate. "total" includes fiber: US and Canadian labels list fiber
 * under total carbohydrate. "available" leaves it out: labels in Europe, Australia, New Zealand
 * and many other places list fiber apart. The app's carbs are always total carbs, as US labels
 * count them, so fiber listed apart is added to them (as food_data.add_back_nz_fiber does).
 */
export type LabelCarbs = "total" | "available";

/** Energy estimated from the macros with the general 9-4-4 factors (missing values count as 0). */
export function atwaterKcal(values: Values): number {
  return 9 * (values.fat ?? 0) + 4 * ((values.protein ?? 0) + (values.carbs ?? 0));
}

/**
 * Check a food's values, filling in gaps only where the answer is certain enough.
 *
 * Returns [problem, repairs]: problem is null when the food is usable, and repairs lists
 * what was filled in. Changes `values` in place.
 *   - Small negative amounts (down to -1 g) come from computing carbs "by difference" and
 *     are set to 0.
 *   - A missing fat, protein or carbs value is set to 0 only when the reported energy is
 *     already accounted for by the other macros (e.g. an oil listing only its fat).
 *   - Missing energy, or energy above what pure fat could have (label rounding on a tiny
 *     serving), is replaced by the 9-4-4 estimate.
 */
export function checkValues(values: Values, basis: Basis = "g"): [string | null, string[]] {
  const repairs: string[] = [];
  for (const name of NUTRIENTS) {
    const value = values[name];
    if (value !== null && -1.0 <= value && value < 0) {
      values[name] = 0.0;
      repairs.push("small negative value set to 0");
    }
  }
  if (NUTRIENTS.some((name) => values[name] !== null && values[name]! < 0)) {
    return ["negative value", repairs];
  }

  const missing = (["fat", "protein", "carbs"] as const).filter((name) => values[name] === null);
  if (missing.length > 0) {
    if (values.kcal === null) return [`missing kcal and ${missing.join(" and ")}`, repairs];
    if (Math.abs(values.kcal - atwaterKcal(values)) > Math.max(10.0, 0.1 * values.kcal)) {
      return [`missing ${missing.join(" and ")}`, repairs];
    }
    for (const name of missing) values[name] = 0.0;
    repairs.push("missing macro set to 0 (energy accounted for)");
  }

  // 100 g of food can't hold more than 100 g of nutrients (allowing for rounding);
  // 100 ml of a liquid such as syrup can weigh much more than 100 g.
  if (values.fat! + values.protein! + values.carbs! > (basis === "g" ? 105 : 160)) {
    return ["fat + protein + carbs too high", repairs];
  }
  if (values.kcal === null) {
    values.kcal = atwaterKcal(values);
    repairs.push("missing energy estimated from macros");
  } else if (values.kcal > (basis === "g" ? 950 : 1000)) {
    values.kcal = atwaterKcal(values);
    repairs.push("impossible energy replaced by estimate");
  }
  return [null, repairs];
}

/** Fiber is part of total carbs; if it's larger, one value is wrong, so drop fiber. True if dropped. */
export function cleanFiber(values: Values): boolean {
  if (values.fiber !== null && values.carbs !== null && values.fiber > values.carbs + 0.5) {
    values.fiber = null;
    return true;
  }
  return false;
}

/**
 * True when the energy is far from the 4-4-9 estimate, beyond what label rounding explains.
 * The data build only counts these, but for values from elsewhere (an Open Food Facts entry
 * whose per-100 g fields hold per-serving numbers, say) it's the sign to ask the user to
 * check the label.
 */
export function energyMismatch(values: Values): boolean {
  const estimate = 9 * values.fat! + 4 * (values.protein! + values.carbs!);
  return Math.abs(values.kcal! - estimate) > Math.max(40.0, 0.25 * Math.max(values.kcal!, estimate));
}

/** Total carbs minus fiber, never below zero (and never -0). */
export function netCarbs(carbs: number, fiber: number | null): number {
  return Math.max(0.0, carbs - (fiber ?? 0)) + 0;
}
