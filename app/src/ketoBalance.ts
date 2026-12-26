/**
 * Balance a keto meal: change ingredient amounts as little as possible to reach a target
 * ketogenic ratio, fat : (protein + carbs) by weight.
 *
 * "As little as possible" is the smallest sum of squared changes in grams (or ml), with each
 * ingredient's current amount as its target. A plain sum of changes would move only the single
 * most effective ingredient, often removing the meal's protein; squaring spreads the change over
 * the ingredients in proportion to how much each one moves the ratio. Strategies:
 *   fewest     change as few ingredients as possible (up to 3), then as little as possible
 *   spread     let every unlocked ingredient change
 * One ingredient can have an aim instead: as much ("most") or as little ("least") of it as the
 * goals allow. That decides the amounts, so it's the only suggestion: the aim first, with every
 * other ingredient at half its amount or more (so that the rest of the meal isn't traded away
 * for it) unless the goals can't be reached that way, then as little change as possible.
 * Or, with the method "proportional", the meal is treated as a recipe: the amounts' proportions
 * to each other are kept as close as possible, at a size that keeps the calories as close as the
 * limits allow (see proportionalAmounts). That's then the only suggestion.
 * Every other suggestion keeps the meal's calories within half of where they started (unless the meal
 * has calorie limits, which replace that range), and each amount between half and double what
 * it was, unless the goals can't be reached that way. When the calories can't be kept within
 * the range, there's no suggestion, and the problem says how many calories the goal needs.
 * Amounts are then rounded to the kitchen scale's step (such as 1 g) by a small integer program
 * that keeps the ratio within a tolerance; an ingredient can have its own step instead, such as
 * one egg or half a tablespoon, for cooking without a scale. When the goals can't be reached,
 * `explain` says why, and explain.ts puts that into words.
 *
 * Balance was first written in Python, and this port follows it function by function, so a few
 * helpers copy Python's behaviour exactly (pySum, firstBest, combinations). The test meals in
 * test_vectors/meals.json hold the Python version's results, which this must give; they also
 * show the input format (MealInput).
 *
 * Load the solver once with `await loadSolver()`; `balance` then runs synchronously, so a
 * browser should call it from a Web Worker (balanceWorker.ts).
 */

import highsLoader, { type Highs, type InitOptions, type ModelData } from "highs";

export const INF = Infinity;
export const DEFAULT_TOLERANCE = 0.05;      // ratio tolerance after rounding to the scale's step
export const MIN_PROTEIN_AND_CARBS = 0.1;   // grams; a meal without any has no ratio
export const CALORIE_RANGE = 0.5;           // suggestions keep calories within this fraction of the meal's
export const AMOUNT_RANGE = 2.0;            // and each amount between 1/2 and 2 times its own, when they can
export const FEWEST_MAX_CHANGES = 3;        // beyond this, "fewest changes" isn't few
/** Aims for one ingredient: as much or as little of it as the goals allow. */
export const AIMS = ["most", "least"] as const;
/** Instead of the usual suggestions. */
export const METHODS = ["proportional"] as const;
export const LIMITS = ["kcal", "fat", "protein", "carbs"] as const;
const FEASIBILITY = 1e-6;
const QP_ITERATIONS = 5000;   // most quadratic problems take under 100; HiGHS can go in circles on one with a single solution
const SAME_COST = 1e-6;   // relative; "fewest changes" keeps the first of costs this close
// Cost per scale step that picks among equally close roundings: far below anything a scale
// shows, but far above HiGHS's 1e-6 tolerance, so that every build of HiGHS picks the same
const TIE_BREAK = 1e-3;
const SAME_FACTOR = 1e-3;       // relative
const SMALLEST_SCALE = 1e-4;    // "proportional" makes at most this fraction's inverse of a recipe
const HEAVIEST_STEP = 100.0;    // most that a step off counts for a small amount, against the largest's
const RESIZE_COST = 0.5;        // of rounding a recipe to another size, against one ingredient off by as much
const COARSE_STEP = 0.1;        // of the amount: a step of more than this can be worth another size

export type LimitName = (typeof LIMITS)[number];
export type Side = "min" | "max";
export type Aim = (typeof AIMS)[number];
export type Method = (typeof METHODS)[number];
export type Strategy = "fewest" | "spread" | Method | Aim;

/** A meal in the JSON format of test_vectors/meals.json; missing or null options take their defaults. */
export interface MealInput {
  ingredients: IngredientInput[];
  goals: {
    ratio: number;
    netCarbs?: boolean | null;   // only false counts total carbs
    limits?: Partial<Record<LimitName, readonly [number | null, number | null]>> | null;
  };
  method?: Method | null;      // null: the usual suggestions (see above)
  step?: number | null;        // kitchen scale step (e.g. 1 g); null leaves amounts unrounded
  tolerance?: number | null;   // ratio tolerance after rounding (default 0.05)
  /** Calories kept within this fraction of the meal's (default 0.5), unless goals.limits has kcal; false: off. */
  calorieRange?: number | false | null;
  /** Each amount kept between 1/amountRange and amountRange times its own when possible (default 2); false: off. */
  amountRange?: number | false | null;
}

export interface IngredientInput {
  name?: string | null;
  /** Per 100 g (or 100 ml, and then the amount is in ml); carbs are total carbohydrate. */
  per100: { fat: number; protein: number; carbs: number; fiber?: number | null; kcal?: number | null };
  amount: number;
  min?: number | null;
  max?: number | null;
  locked?: boolean | null;     // only true locks
  aim?: Aim | null;            // as much or as little of it as possible (one ingredient at most)
  step?: number | null;        // its own step (such as one egg, or half a tablespoon); null: the meal's
}

export interface Suggestion {
  strategy: Strategy;
  amounts: number[];
  exact: number[];
  changed: number[];
  rounded: boolean;
  tolerance: number | null;
  ratio: number | null;
  totals: Record<LimitName, number | null>;
}

/** Why a meal can't be balanced: a code and the numbers to explain it (see explain, below). */
export interface Problem {
  code: string;
  [field: string]: unknown;
}

/** For "limits-conflict": a limit, and the closest the goals could come to it without it. */
export interface Conflict {
  limit: LimitName;
  side: Side;
  value: number;
  closest: number | null;   // null: no bound (infinity)
  /** The calorie range kept by default, not a limit the user set. */
  default?: true;
}

export interface BalanceResult {
  status: "ok" | "balanced" | "unreachable" | "invalid";
  suggestions: Suggestion[];
  problem: Problem | null;
}

/** The meal can't be balanced as given (missing or impossible values). */
export class MealError extends Error {
  readonly code: string;
  readonly detail: string;

  constructor(code: string, detail = "") {
    super(detail ? `${code}: ${detail}` : code);
    this.code = code;
    this.detail = detail;
  }
}

// ----------------------------------------------------------------------------- solver

let highs: Highs | undefined;

/**
 * Load HiGHS (WebAssembly) once; later calls return the same instance. In a browser, pass
 * `locateFile` if the bundler doesn't serve highs.wasm next to the loader.
 */
export async function loadSolver(options?: InitOptions): Promise<Highs> {
  highs ??= await highsLoader(options);
  return highs;
}

function solver(): Highs {
  if (highs === undefined) throw new Error("call loadSolver() before balancing a meal");
  return highs;
}

type Status = "optimal" | "infeasible" | "unbounded" | "error";
type RunStatus = Status | "unbounded or infeasible";
type Row = [lower: number, upper: number, coefficients: number[]];

/** A linear, quadratic (diagonal) or integer model, solved by HiGHS. */
export class Model {
  lower: number[] = [];
  upper: number[] = [];
  cost: number[] = [];
  quad: number[] = [];
  integer: boolean[] = [];
  rows: [number, number, Map<number, number>][] = [];

  /** Add a variable with objective cost * v + quad / 2 * v^2; returns its index. */
  addVar(lower = 0.0, upper = INF, { cost = 0.0, quad = 0.0, integer = false } = {}): number {
    this.lower.push(lower);
    this.upper.push(upper);
    this.cost.push(cost);
    this.quad.push(quad);
    this.integer.push(integer);
    return this.lower.length - 1;
  }

  /** Add the constraint lower <= sum(coefficient * variable) <= upper. */
  addRow(lower: number, upper: number, coefficients: Iterable<readonly [number, number]>): void {
    const kept = new Map<number, number>();
    for (const [v, c] of coefficients) {
      if (c !== 0) kept.set(v, c);
    }
    this.rows.push([lower, upper, kept]);
  }

  /** [status, values, objective]; status is optimal, infeasible, unbounded or error. */
  solve(): [Status, number[] | null, number | null] {
    const [status, values, objective] = this.run(this.cost);
    if (status === "unbounded or infeasible") {   // tell the two apart with a zero objective
      return [this.run(this.cost.map(() => 0.0))[0] === "optimal" ? "unbounded" : "infeasible", values, objective];
    }
    return [status, values, objective];
  }

  private run(cost: number[]): [RunStatus, number[] | null, number | null] {
    const h = solver();
    const bound = (value: number) => (value === INF ? h.infinity : value === -INF ? -h.infinity : value);
    const integer = this.integer.some(Boolean);
    const starts = [0];
    const indices: number[] = [];
    const values: number[] = [];
    for (const [, , coefficients] of this.rows) {
      for (const v of [...coefficients.keys()].sort((a, b) => a - b)) {
        indices.push(v);
        values.push(coefficients.get(v)!);
      }
      starts.push(indices.length);
    }
    let hessian: ModelData["hessian"];
    if (this.quad.some((q) => q !== 0)) {
      const hStarts = [0];
      const hIndices: number[] = [];
      const hValues: number[] = [];
      this.quad.forEach((q, v) => {
        if (q !== 0) {
          hIndices.push(v);
          hValues.push(q);
        }
        hStarts.push(hIndices.length);
      });
      hessian = { format: "triangular", dimension: this.lower.length, starts: hStarts, indices: hIndices, values: hValues };
    }
    const types = h.constants.variableType;
    const data: ModelData = {
      numCols: this.lower.length,
      numRows: this.rows.length,
      colCost: cost,
      colLower: this.lower.map(bound),
      colUpper: this.upper.map(bound),
      rowLower: this.rows.map((row) => bound(row[0])),
      rowUpper: this.rows.map((row) => bound(row[1])),
      matrix: { format: "csr", numRows: this.rows.length, numCols: this.lower.length, starts, indices, values },
      ...(integer ? { integrality: this.integer.map((i) => (i ? types.integer : types.continuous)) } : {}),
      ...(hessian ? { hessian } : {}),
    };
    return h.withModel((model): [RunStatus, number[] | null, number | null] => {
      model.options.set({ output_flag: false });
      if (integer) {   // prove the optimum, so the tie-breaking costs decide ties
        model.options.set({ mip_rel_gap: 0.0, mip_abs_gap: 0.0 });
      }
      if (hessian) model.options.set({ qp_iteration_limit: QP_ITERATIONS });
      model.passModel(data);
      try {
        model.run();
      } catch {
        return ["error", null, null];
      }
      const status = model.getModelStatus();
      const codes = h.constants.modelStatus;
      if (status === codes.optimal) {
        return ["optimal", Array.from(model.getSolution().colValue), model.getObjectiveValue()];
      }
      if (status === codes.infeasible) return ["infeasible", null, null];
      if (status === codes.unbounded) return ["unbounded", null, null];
      if (status === codes.unboundedOrInfeasible) return ["unbounded or infeasible", null, null];
      return ["error", null, null];
    });
  }
}

// ----------------------------------------------------------------------------- the meal

/** A validated meal as per-gram arrays (per ml for ingredients measured in ml). */
export class Meal {
  ratio: number;
  netCarbs: boolean;
  tolerance: number;
  step: number | null;
  method: Method | null;
  limits = new Map<LimitName, [number | null, number | null]>();
  /** Whether limits' kcal is the calorie range kept by default. */
  defaultKcal = false;
  amountRange: number | null;
  names: string[] = [];
  amount: number[] = [];
  lower: number[] = [];
  upper: number[] = [];
  locked: boolean[] = [];
  /** The ingredient to have as much or as little of as possible; null: none. */
  aim: [ingredient: number, aim: Aim] | null = null;
  /** Each ingredient's step: its own, else the meal's; null: not rounded. */
  steps: (number | null)[] = [];
  values: Record<LimitName, number[]> = { kcal: [], fat: [], protein: [], carbs: [] };
  n: number;
  fat: number[];
  den: number[];

  constructor(meal: unknown) {
    const ingredients = get(meal, "ingredients");
    if (!Array.isArray(ingredients) || ingredients.length === 0) {
      throw new MealError("no-ingredients");
    }
    const goals = get(meal, "goals") ?? {};
    this.ratio = number(get(goals, "ratio"), "ratio");
    if (this.ratio <= 0) {
      throw new MealError("bad-value", "ratio must be above 0");
    }
    this.netCarbs = get(goals, "netCarbs") !== false;
    this.tolerance = optional(meal, "tolerance", DEFAULT_TOLERANCE, "tolerance");
    this.step = optional(meal, "step", null, "step");
    const method = get(meal, "method") ?? null;
    if (method !== null && !(METHODS as readonly unknown[]).includes(method)) {
      throw new MealError("bad-value", "unknown method");
    }
    this.method = method as Method | null;
    if (this.tolerance < 0 || (this.step !== null && this.step <= 0)) {
      throw new MealError("bad-value", "step must be above 0 and tolerance not negative");
    }
    for (const [name, bounds] of Object.entries(get(goals, "limits") ?? {})) {
      if (!(LIMITS as readonly string[]).includes(name)) {
        throw new MealError("bad-value", `unknown limit ${name}`);
      }
      if (!Array.isArray(bounds) || bounds.length !== 2) {
        throw new MealError("bad-value", `${name} limits must be [lowest, highest]`);
      }
      const [lower, upper] = bounds.map((b: unknown) => (b === null || b === undefined ? null : number(b, `${name} limit`)));
      if (lower !== null && upper !== null && lower > upper) {
        throw new MealError("bad-value", `${name} limits are reversed`);
      }
      if (lower !== null || upper !== null) {
        this.limits.set(name as LimitName, [lower, upper]);
      }
    }
    const calorieRange = switchable(meal, "calorieRange", CALORIE_RANGE, "calorieRange", 0.0);
    this.amountRange = switchable(meal, "amountRange", AMOUNT_RANGE, "amountRange", 1.0);

    for (const item of ingredients) {
      const given = get(item, "name");
      const name = given === null || given === undefined ? `ingredient ${this.names.length + 1}` : String(given);
      const per100 = get(item, "per100") ?? {};
      const [fat, protein, carbs] = (["fat", "protein", "carbs"] as const).map((n) => number(get(per100, n), `${name} ${n}`));
      const fiber = optional(per100, "fiber", 0.0, `${name} fiber`);
      const kcal = optional(per100, "kcal", 9 * fat + 4 * (protein + carbs), `${name} kcal`);
      const amount = number(get(item, "amount"), `${name} amount`);
      const lower = optional(item, "min", 0.0, `${name} min`);
      const upper = optional(item, "max", INF, `${name} max`);
      if (Math.min(fat, protein, carbs, fiber, kcal, amount, lower) < 0 || upper < lower) {
        throw new MealError("bad-value", `${name} has a negative value or reversed limits`);
      }
      const aim = get(item, "aim") ?? null;
      const locked = get(item, "locked") === true;
      if (aim !== null && !(AIMS as readonly unknown[]).includes(aim)) {
        throw new MealError("bad-value", `${name} aim must be most or least`);
      }
      if (aim !== null && !locked) {   // a locked ingredient keeps its amount, whatever its aim
        if (this.aim !== null) throw new MealError("bad-value", "only one ingredient can have an aim");
        this.aim = [this.names.length, aim as Aim];
      }
      const step = optional(item, "step", this.step, `${name} step`);
      if (step !== null && step <= 0) {
        throw new MealError("bad-value", `${name} step must be above 0`);
      }
      this.names.push(name);
      this.amount.push(amount);
      this.lower.push(lower);
      this.upper.push(upper);
      this.locked.push(locked);
      this.steps.push(step);
      const usedCarbs = this.netCarbs ? Math.max(0.0, carbs - fiber) : carbs;
      for (const [key, value] of [["kcal", kcal], ["fat", fat], ["protein", protein], ["carbs", usedCarbs]] as const) {
        this.values[key].push(value / 100);
      }
    }
    this.n = this.names.length;
    this.fat = this.values.fat;
    this.den = this.values.protein.map((p, i) => p + this.values.carbs[i]);
    // Calories within the range of the meal's own, as a limit, unless the user set calorie limits
    const start = pySum(this.values.kcal.map((v, i) => v * this.amount[i]));
    if (calorieRange !== null && !this.limits.has("kcal") && start > 0) {
      this.limits.set("kcal", [Math.max(0.0, start * (1 - calorieRange)), start * (1 + calorieRange)]);
      this.defaultKcal = true;
    }
  }

  /** A copy with its own limits and steps, which can then be changed. */
  held(): Meal {
    const copy: Meal = Object.assign(Object.create(Meal.prototype), this);
    copy.lower = [...this.lower];
    copy.upper = [...this.upper];
    copy.steps = [...this.steps];
    copy.limits = new Map(this.limits);
    return copy;
  }

  changeable(i: number): boolean {
    return !this.locked[i] && this.lower[i] < this.upper[i];
  }

  /** An ingredient that doesn't move the ratio: without fat, protein or carbs, such as water. */
  neutral(i: number): boolean {
    return this.fat[i] === 0 && this.den[i] === 0;
  }

  /** An unlocked ingredient whose current amount is outside its limits. */
  mustChange(i: number): boolean {
    return !this.locked[i] && !(this.lower[i] <= this.amount[i] && this.amount[i] <= this.upper[i]);
  }

  /**
   * Amount limits for ingredient i: its own limits if free, else its current amount. With
   * `near`, also within the amount range of its current amount (between half and double),
   * where that agrees with its own limits; an ingredient at 0 has no such range.
   */
  bounds(i: number, free: ReadonlySet<number>, near = false): [number, number] {
    if (!free.has(i)) return [this.amount[i], this.amount[i]];
    if (near && this.amountRange !== null && this.amount[i] > 0) {
      const lower = Math.max(this.lower[i], this.amount[i] / this.amountRange);
      const upper = Math.min(this.upper[i], this.amount[i] * this.amountRange);
      if (lower <= upper) return [lower, upper];
    }
    return [this.lower[i], this.upper[i]];
  }

  /** Constraints on the amounts: [lower, upper, coefficient per ingredient]. */
  rows(ratioLow: number, ratioHigh: number, skip: readonly [LimitName, Side] | null = null): Row[] {
    const rows: Row[] = [];
    for (const [ratio, lower, upper] of [[ratioLow, 0.0, INF], [ratioHigh, -INF, 0.0]]) {
      // fat - ratio * (protein + carbs) >= 0 for the low end, <= 0 for the high end
      const coefficients = this.fat.map((f, i) => f - ratio * this.den[i]);
      if (ratioLow === ratioHigh) {
        rows.push([0.0, 0.0, coefficients]);
        break;
      }
      rows.push([lower, upper, coefficients]);
    }
    rows.push([MIN_PROTEIN_AND_CARBS, INF, this.den]);
    for (const [name, [low, high]] of this.limits) {
      const lower = skip !== null && skip[0] === name && skip[1] === "min" ? null : low;
      const upper = skip !== null && skip[0] === name && skip[1] === "max" ? null : high;
      if (lower !== null || upper !== null) {
        rows.push([lower ?? -INF, upper ?? INF, this.values[name]]);
      }
    }
    return rows;
  }

  totals(amounts: readonly number[]): Record<LimitName, number> & { ratio: number | null } {
    const sumOf = (perGram: number[]) => pySum(perGram.map((v, i) => v * amounts[i]));
    const totals = { kcal: sumOf(this.values.kcal), fat: sumOf(this.fat), protein: sumOf(this.values.protein),
                     carbs: sumOf(this.values.carbs) };
    const den = sumOf(this.den);
    return { ...totals, ratio: den > 0 ? totals.fat / den : null };
  }

  meetsGoals(amounts: readonly number[], tolerance: number): boolean {
    const totals = this.totals(amounts);
    if (totals.ratio === null || Math.abs(totals.ratio - this.ratio) > tolerance + FEASIBILITY) {
      return false;
    }
    for (const [name, [lower, upper]] of this.limits) {
      if ((lower !== null && totals[name] < lower - FEASIBILITY) || (upper !== null && totals[name] > upper + FEASIBILITY)) {
        return false;
      }
    }
    return range(this.n).every(
      (i) => this.locked[i] || (this.lower[i] - FEASIBILITY <= amounts[i] && amounts[i] <= this.upper[i] + FEASIBILITY),
    );
  }
}

/** container[key] for a JSON object; undefined for anything else. */
function get(container: unknown, key: string): unknown {
  return typeof container === "object" && container !== null ? (container as Record<string, unknown>)[key] : undefined;
}

function number(value: unknown, what: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new MealError("bad-value", `${what} must be a number`);
  }
  return value;
}

/** An optional number: missing or null (JSON null) means the default. */
function optional<T extends number | null>(container: unknown, key: string, fallback: T, what: string): number | T {
  const value = get(container, key);
  return value === null || value === undefined ? fallback : number(value, what);
}

/** An optional number of at least `lowest` that false turns off (null). */
function switchable(container: unknown, key: string, fallback: number, what: string, lowest: number): number | null {
  if (get(container, key) === false) return null;
  const value = optional(container, key, fallback, what);
  if (value < lowest) throw new MealError("bad-value", `${what} must be at least ${lowest}`);
  return value;
}

/**
 * Python's sum() of floats, which since Python 3.12 compensates for rounding (Neumaier's
 * algorithm); matching it keeps the totals bit for bit the same as the Python version's.
 */
export function pySum(values: Iterable<number>): number {
  let sum = 0.0;
  let compensation = 0.0;
  for (const x of values) {
    const t = sum + x;
    compensation += Math.abs(sum) >= Math.abs(x) ? (sum - t) + x : (x - t) + sum;
    sum = t;
  }
  return compensation !== 0 && Number.isFinite(compensation) ? sum + compensation : sum;
}

/** The ingredients that can change. */
const movable = (meal: Meal): number[] => range(meal.n).filter((i) => meal.changeable(i) || meal.mustChange(i));

function range(n: number): number[] {
  return Array.from({ length: n }, (_, i) => i);
}

/** itertools.combinations: every `size`-element selection of `items`, in the same order. */
export function* combinations<T>(items: readonly T[], size: number): Generator<T[]> {
  const n = items.length;
  if (size > n) return;
  const indices = range(size);
  yield indices.map((i) => items[i]);
  for (;;) {
    let i = size - 1;
    while (i >= 0 && indices[i] === i + n - size) i--;
    if (i < 0) return;
    indices[i]++;
    for (let j = i + 1; j < size; j++) indices[j] = indices[j - 1] + 1;
    yield indices.map((k) => items[k]);
  }
}

/** The item with the highest (or lowest) score, keeping the first of equal scores, as Python's max and min do. */
function firstBest(items: readonly number[], score: (item: number) => number, highest: boolean): number {
  let best = items[0];
  for (const item of items.slice(1)) {
    if (highest ? score(item) > score(best) : score(item) < score(best)) best = item;
  }
  return best;
}

// ----------------------------------------------------------------------------- solving

/**
 * Amounts that reach the ratio exactly and meet the limits, changing only the ingredients
 * in `free` (within their amount ranges, with `near`), with the smallest sum of squared
 * changes; null if impossible.
 */
export function closestAmounts(meal: Meal, free: ReadonlySet<number>, near = false): number[] | null {
  const model = new Model();
  const xs: number[] = [];
  for (let i = 0; i < meal.n; i++) {
    const [lower, upper] = meal.bounds(i, free, near);
    const x = model.addVar(lower, upper);
    if (free.has(i)) {
      const up = model.addVar(0.0, INF, { quad: 2.0 });
      const down = model.addVar(0.0, INF, { quad: 2.0 });
      model.addRow(meal.amount[i], meal.amount[i], [[x, 1.0], [up, -1.0], [down, 1.0]]);
    }
    xs.push(x);
  }
  for (const [lower, upper, coefficients] of meal.rows(meal.ratio, meal.ratio)) {
    model.addRow(lower, upper, coefficients.map((c, i) => [xs[i], c] as const));
  }
  const [status, values] = model.solve();
  return status === "optimal" ? xs.map((x) => values![x]) : null;
}

export function squaredChange(meal: Meal, amounts: readonly number[]): number {
  return pySum(amounts.map((a, i) => (a - meal.amount[i]) ** 2));
}

/** Amounts for the smallest set of ingredients that can reach the goals; null if over the limit. */
export function fewestChanges(meal: Meal, near = false): number[] | null {
  const must = range(meal.n).filter((i) => meal.mustChange(i));
  const optional = range(meal.n).filter((i) => meal.changeable(i) && !meal.mustChange(i));
  for (let size = 0; size <= Math.min(FEWEST_MAX_CHANGES, optional.length); size++) {
    let best: [number, number[]] | null = null;
    for (const subset of combinations(optional, size)) {   // in a fixed order, for ties
      const free = new Set([...must, ...subset]);
      if (free.size === 0) continue;
      const amounts = closestAmounts(meal, free, near);
      if (amounts !== null) {
        const cost = squaredChange(meal, amounts);
        if (best === null || cost < best[0] - SAME_COST * Math.max(1.0, best[0])) {
          best = [cost, amounts];
        }
      }
    }
    if (best !== null) return best[1];
  }
  return null;
}

/**
 * The amounts with the most, or the least, of ingredient i that the goals allow. "unbounded"
 * when there is no most: nothing in the goals limits it (such as water, which has no calories,
 * or any food when the only calorie limit is an "at least").
 */
function furthest(meal: Meal, i: number, aim: Aim): [Status, number[] | null] {
  const model = new Model();
  const free = new Set(movable(meal));
  const cost = aim === "most" ? -1.0 : 1.0;
  const xs = range(meal.n).map((j) => model.addVar(...meal.bounds(j, free), { cost: j === i ? cost : 0.0 }));
  for (const [lower, upper, coefficients] of meal.rows(meal.ratio, meal.ratio)) {
    model.addRow(lower, upper, coefficients.map((c, j) => [xs[j], c] as const));
  }
  const [status, values] = model.solve();
  return [status, status === "optimal" ? xs.map((x) => values![x]) : null];
}

/**
 * For a meal with an aim: the amounts with the most or the least of that ingredient, then with
 * as little change as possible to the others. With `near`, no other ingredient goes below its
 * amount range (half its amount). The aim stops at a whole step if it can, which leaves the
 * others room to be rounded. `held` is the meal with these limits, for rounding the amounts
 * within them.
 */
export function aimedAmounts(meal: Meal, near = false): { status: Status; amounts: number[] | null; held: Meal } {
  const [i, aim] = meal.aim!;
  const held = meal.held();
  if (near) {
    for (let j = 0; j < meal.n; j++) {
      if (j !== i) held.lower[j] = Math.max(meal.lower[j], Math.min(meal.amount[j] / meal.amountRange!, meal.upper[j]));
    }
  }
  const [status, found] = furthest(held, i, aim);
  if (found === null) return { status, amounts: null, held };
  let amounts = found;
  const best = amounts[i];
  const step = meal.steps[i];
  let whole = best;
  if (step !== null) whole = step * (aim === "most" ? Math.floor(best / step + 1e-6) : Math.ceil(best / step - 1e-6));
  for (const target of [whole, best]) {
    if (meal.lower[i] <= target && target <= meal.upper[i]) {
      held.lower[i] = held.upper[i] = target;
      const closest = closestAmounts(held, new Set(movable(held)));
      if (closest !== null) {
        amounts = closest;   // else the very most, which may leave the others no room at all
        break;
      }
    }
  }
  if (step !== null && held.lower[i] !== whole) {
    [held.lower[i], held.upper[i]] = [meal.lower[i], meal.upper[i]];   // so that it can be rounded
  }
  return { status, amounts, held };
}

/**
 * Amounts that reach the goals with the meal's proportions kept as close as possible, as for
 * a recipe; null if impossible. An ingredient's factor is its new amount over its current one.
 * The largest factor over the smallest is made as small as it can be: no two ingredients
 * shift further from each other than the goals take, so the leaner foods keep their
 * proportions to each other, and so do the fattier ones. Within that, the factors are brought
 * as close to each other as they go (the least variance). Ingredients that don't move the
 * ratio, such as water and salt, go with the rest (see followed). Last, the size: the one that
 * keeps the meal's calories closest to what they were, within the limits. So limits that ask for
 * more or less of the meal, or of one ingredient, scale all of it.
 *
 * An ingredient at 0 has no proportion: it stays there, or at the least its limits allow;
 * with `adding`, it can be added to, as little as the goals take. A meal already within the
 * tolerance keeps its own ratio, so that scaling it changes nothing else.
 *
 * As in ratioRange, everything is multiplied by a scale (the Charnes-Cooper transformation),
 * here the one that makes the smallest factor 1; the meal's size is then 1 / scale.
 */
export function proportionalAmounts(meal: Meal, adding = false): number[] | null {
  const kept = new Set(range(meal.n).filter((i) => meal.amount[i] > 0 && (meal.locked[i] || meal.upper[i] > 0)));
  if (kept.size === 0) return null;
  const now = meal.totals(meal.amount);
  let ratio = meal.ratio;
  if (now.ratio !== null && Math.abs(now.ratio - ratio) <= meal.tolerance) ratio = now.ratio;
  const usual = pySum([...kept].map((i) => meal.amount[i])) / kept.size;
  const unit = meal.amount.map((a, i) => (kept.has(i) ? a : usual));   // what a factor of 1 stands for
  const rows = meal.rows(ratio, ratio);

  /** [the largest factor, all factors]: as close together as possible up to `most`, or finding the least it can be. */
  const solve = (most: number | null): [number, number[]] | null => {
    const model = new Model();
    const scale = model.addVar(SMALLEST_SCALE, INF);
    const shared = model.addVar(1.0, INF, { cost: most === null ? 1.0 : 0.0 });   // the largest factor, or their middle
    const factors: number[] = [];
    for (let i = 0; i < meal.n; i++) {
      let factor: number;
      if (!kept.has(i)) {
        factor = model.addVar(0.0, INF, { quad: most === null ? 0.0 : 2.0 });
      } else if (most === null) {
        factor = model.addVar(1.0, INF);
        model.addRow(0.0, INF, [[shared, 1.0], [factor, -1.0]]);
      } else {
        factor = model.addVar(1.0, most);
        const up = model.addVar(0.0, INF, { quad: 2.0 });
        const down = model.addVar(0.0, INF, { quad: 2.0 });
        model.addRow(0.0, 0.0, [[shared, 1.0], [factor, -1.0], [up, 1.0], [down, -1.0]]);
      }
      if (meal.locked[i]) {
        model.addRow(0.0, 0.0, [[scale, -meal.amount[i]], [factor, unit[i]]]);
      } else {
        const lower = meal.lower[i];
        const upper = kept.has(i) || adding ? meal.upper[i] : lower;
        if (lower > 0) model.addRow(0.0, INF, [[scale, -lower], [factor, unit[i]]]);
        if (upper < INF) model.addRow(-INF, 0.0, [[scale, -upper], [factor, unit[i]]]);
      }
      factors.push(factor);
    }
    for (const [lower, upper, coefficients] of rows) {
      const scaled = coefficients.map((c, i) => [factors[i], c * unit[i]] as const);
      if (lower === upper) {   // the ratio's, with both 0
        model.addRow(0.0, 0.0, scaled);
        continue;
      }
      if (lower > -INF) model.addRow(0.0, INF, [[scale, -lower], ...scaled]);
      if (upper < INF) model.addRow(-INF, 0.0, [[scale, -upper], ...scaled]);
    }
    const [status, values] = model.solve();
    return status === "optimal" ? [values![shared], factors.map((f) => values![f])] : null;
  };

  const found = solve(null);
  if (found === null) return null;
  let [, factors] = found;
  const [, closer] = solve(found[0] * (1 + 1e-6)) ?? found;   // stopped by QP_ITERATIONS: there are no others
  if (factors.some((f, i) => !meal.neutral(i) && Math.abs(closer[i] - f) > SAME_FACTOR * Math.max(f, 1.0))) {
    factors = closer;   // else they differ by the little room given to the largest
  }

  /** The [lowest, highest] scale that the limits allow. */
  const scales = (shares: readonly number[]): [number, number] => {
    let lowest = 0.0;
    let highest = INF;
    const bounds: (readonly [number, number, number])[] = range(meal.n).map((i) =>
      meal.locked[i] ? [meal.amount[i], meal.amount[i], shares[i]] : [meal.lower[i], meal.upper[i], shares[i]]);
    for (const [lower, upper, coefficients] of rows) {
      bounds.push([lower, upper, pySum(coefficients.map((c, i) => c * shares[i]))]);
    }
    for (const [lower, upper, share] of bounds) {
      if (lower > 0) highest = Math.min(highest, share / lower);
      if (0 < upper && upper < INF) lowest = Math.max(lowest, share / upper);
    }
    return [lowest, highest];
  };

  let shares = followed(meal, kept, factors).map((f, i) => f * unit[i]);   // the amounts times the scale
  let [lowest, highest] = scales(shares);
  if (lowest > highest * (1 + 1e-6)) {   // the limits don't let them go with the rest
    shares = factors.map((f, i) => f * unit[i]);
    [lowest, highest] = scales(shares);
  }
  const calories = pySum(meal.values.kcal.map((v, i) => v * shares[i]));
  let scale = now.kcal > 0 && calories > 0 ? calories / now.kcal : pySum(shares) / pySum(meal.amount);
  scale = Math.max(Math.min(scale, highest), lowest);
  if (scale <= 0) return null;
  return range(meal.n).map((i) =>
    (meal.locked[i] ? meal.amount[i] : Math.max(meal.lower[i], Math.min(shares[i] / scale, meal.upper[i]))));
}

/**
 * The factors, with the ingredients that don't move the ratio in proportion to as many of the
 * others as possible, the leaner ones if it's a draw: a dough's water goes with its flour.
 */
function followed(meal: Meal, kept: ReadonlySet<number>, factors: number[]): number[] {
  const neutral = (i: number) => kept.has(i) && meal.neutral(i);
  const others = range(meal.n).filter((i) => kept.has(i) && !neutral(i));
  if (others.length === 0) return factors;
  const ratios = new Map(others.map((i) => [i, ownRatio(meal, i)!]));
  others.sort((a, b) => (ratios.get(a) === ratios.get(b) ? 0 : ratios.get(a)! - ratios.get(b)!));   // stable, as Python's
  const alike = (i: number) => others.filter((j) => Math.abs(factors[j] - factors[i]) <= SAME_FACTOR * factors[i]).length;
  const lead = firstBest(others, alike, true);
  return factors.map((f, i) => (neutral(i) ? factors[lead] : f));
}

/** What rounding costs: a step off for each ingredient, and another size for all of them (null: not allowed). */
type StepWeights = readonly [each: number[], resize: number | null];

/**
 * How much rounding costs when it keeps the proportions. A step counts as a part of the
 * ingredient's amount, against the ingredient for which that's least, so the small amounts are
 * rounded as closely as they can be, and the large ones make up for it. With a coarse step, such
 * as whole eggs, making a little more or less of the recipe can come closer than rounding the
 * eggs alone. The size's cost is null, to stay as it is, when only the kitchen scale's steps are
 * used, or when an amount can't follow: it's locked, or isn't rounded.
 */
export function stepWeights(meal: Meal, exact: readonly number[]): StepWeights {
  const parts = meal.steps.map((step, i) => (step === null ? null : step / Math.max(exact[i], 1e-6)));
  const stepped = parts.filter((part) => part !== null);
  const least = stepped.length > 0 ? Math.min(...stepped) : 1.0;
  const coarse = meal.steps.some((step, i) =>
    step !== null && step > (meal.step ?? 0.0) && step > COARSE_STEP * exact[i] && exact[i] > 0);
  const fixed = exact.some((a, i) => a > 0 && (meal.locked[i] || meal.steps[i] === null));
  return [parts.map((part) => (part === null ? 1.0 : Math.min(part / least, HEAVIEST_STEP))),
          coarse && !fixed ? RESIZE_COST / least : null];
}

/**
 * Amounts on the ingredients' steps near `exact` (the smallest total difference, counted in
 * steps, or with stepWeights' `weights`), changing only `changing` (those with a step), with the
 * ratio within the tolerance; null if impossible. An ingredient the exact amounts keep isn't
 * rounded away to 0 (with a step of one egg, 28 g of egg is one egg, not none), unless its
 * limits allow no step.
 */
export function roundToSteps(
  meal: Meal, exact: readonly number[], changing: ReadonlySet<number>, tolerance: number, weights: StepWeights | null = null,
): number[] | null {
  const model = new Model();
  const [each, resize] = weights ?? [exact.map(() => 1.0), null];
  const sizes = resize === null ? []
    : [[model.addVar(0.0, 1.0, { cost: resize }), 1.0], [model.addVar(0.0, 0.5, { cost: resize }), -1.0]] as const;
  const steps = new Map<number, number>();
  for (const i of [...changing].sort((a, b) => a - b)) {
    const step = meal.steps[i];
    if (step === null) continue;
    let lower = Math.ceil(meal.lower[i] / step - 1e-9);
    const upper = meal.upper[i] === INF ? INF : Math.floor(meal.upper[i] / step + 1e-9);
    if (exact[i] > 1e-6) lower = Math.max(lower, Math.min(1, upper));
    if (lower > upper) return null;
    const target = exact[i] / step;
    // k steps; when roundings are equally close, the tie-break cost picks the smaller
    // amounts, and rounds down the later ingredients first
    const k = model.addVar(lower, upper, { cost: TIE_BREAK * (1 + (i + 1) / meal.n), integer: true });
    const e = model.addVar(0.0, INF, { cost: each[i] });
    // e >= k - target and e >= target - k, with the target at the size chosen (up to twice, or half)
    model.addRow(-target, INF, [[e, 1.0], [k, -1.0], ...sizes.map(([size, sign]) => [size, sign * target] as const)]);
    model.addRow(target, INF, [[e, 1.0], [k, 1.0], ...sizes.map(([size, sign]) => [size, -sign * target] as const)]);
    steps.set(i, k);
  }
  if (steps.size === 0) return [...exact];
  for (const [lower, upper, coefficients] of meal.rows(meal.ratio - tolerance, meal.ratio + tolerance)) {
    const fixed = pySum(coefficients.flatMap((c, i) => (steps.has(i) ? [] : [c * exact[i]])));
    model.addRow(lower - fixed, upper - fixed, [...steps].map(([i, k]) => [k, coefficients[i] * meal.steps[i]!] as const));
  }
  const [status, values] = model.solve();
  if (status !== "optimal") return null;
  // the integer solution is within HiGHS's tolerance of whole steps, so rounding is never a tie;
  // + 0 turns Math.round's -0 (for a tiny negative) into 0, as Python's round gives
  return range(meal.n).map((i) => (steps.has(i) ? meal.steps[i]! * Math.round(values![steps.get(i)!]) + 0 : exact[i]));
}

/**
 * [lowest, highest] ratio that amounts within the ingredients' limits and locks can give,
 * ignoring nutrient limits; null if no amounts give the meal any protein or carbs.
 * A linear-fractional program, solved as an LP (the Charnes-Cooper transformation).
 */
export function ratioRange(meal: Meal): [number, number] | null {
  const found: number[] = [];
  for (const sense of [1.0, -1.0]) {    // minimize the ratio, then maximize it
    const model = new Model();
    const scale = model.addVar(0.0, INF);
    const ys: number[] = [];
    for (let i = 0; i < meal.n; i++) {
      const y = model.addVar(0.0, INF, { cost: sense * meal.fat[i] });
      if (meal.locked[i]) {
        model.addRow(0.0, 0.0, [[y, 1.0], [scale, -meal.amount[i]]]);
      } else {
        if (meal.lower[i] > 0) model.addRow(0.0, INF, [[y, 1.0], [scale, -meal.lower[i]]]);
        if (meal.upper[i] < INF) model.addRow(-INF, 0.0, [[y, 1.0], [scale, -meal.upper[i]]]);
      }
      ys.push(y);
    }
    model.addRow(1.0, 1.0, ys.map((y, i) => [y, meal.den[i]] as const));
    const [status, , objective] = model.solve();
    if (status === "infeasible") return null;
    if (status === "error") throw new Error("HiGHS couldn't solve the ratio range");
    found.push(status === "unbounded" ? INF : sense * objective!);
  }
  return [found[0], found[1]];
}

/** The lowest (side "max") or highest (side "min") total of `name` at the target ratio. */
export function bestValue(meal: Meal, name: LimitName, side: Side, skip: readonly [LimitName, Side]): number | null {
  const model = new Model();
  const free = new Set(movable(meal));
  const sense = side === "max" ? 1.0 : -1.0;
  const xs = range(meal.n).map((i) => model.addVar(...meal.bounds(i, free), { cost: sense * meal.values[name][i] }));
  for (const [lower, upper, coefficients] of meal.rows(meal.ratio, meal.ratio, skip)) {
    model.addRow(lower, upper, coefficients.map((c, i) => [xs[i], c] as const));
  }
  const [status, , objective] = model.solve();
  if (status === "optimal") return sense * objective!;
  return status === "unbounded" ? INF : null;
}

export function ownRatio(meal: Meal, i: number): number | null {
  if (meal.den[i] > 0) return meal.fat[i] / meal.den[i];
  return meal.fat[i] > 0 ? INF : null;
}

/**
 * Why no amounts reach the goals, as a code and the numbers to show. For "limits-conflict",
 * `conflicts` lists each limit that the goals could meet without; it is empty when no
 * single limit is to blame (several together, or the locks and ingredient limits). The
 * calorie range kept by default (not set by the user) is marked "default".
 */
export function explain(meal: Meal): Problem {
  const reach = ratioRange(meal);
  if (reach === null) return { code: "no-protein-or-carbs" };
  const [lowest, highest] = reach;
  const rated = range(meal.n).filter((i) => ownRatio(meal, i) !== null);
  const ratioOf = (i: number) => ownRatio(meal, i)!;
  if (meal.ratio > highest + FEASIBILITY) {
    const i = firstBest(rated, ratioOf, true);   // the first of equal ratios
    const top = ratioOf(i);
    return { code: "ratio-too-high", target: meal.ratio, highest, fattiest: meal.names[i], fattiestRatio: top,
             limitsInTheWay: meal.ratio <= top };
  }
  if (meal.ratio < lowest - FEASIBILITY) {
    const i = firstBest(rated, ratioOf, false);
    const bottom = ratioOf(i);
    return { code: "ratio-too-low", target: meal.ratio, lowest, leanest: meal.names[i], leanestRatio: bottom,
             limitsInTheWay: meal.ratio >= bottom };
  }
  const conflicts: Conflict[] = [];
  for (const [name, [lower, upper]] of meal.limits) {
    for (const [side, value] of [["min", lower], ["max", upper]] as const) {
      if (value === null) continue;
      const best = bestValue(meal, name, side, [name, side]);
      if (best !== null) {
        conflicts.push({ limit: name, side, value, closest: best, ...(name === "kcal" && meal.defaultKcal ? { default: true } : {}) });
      }
    }
  }
  return { code: "limits-conflict", conflicts };
}

// ----------------------------------------------------------------------------- results

/**
 * Round away solver noise; infinity becomes null (JSON has no infinity). Like Python's
 * round() except on exact decimal ties, which rounding a solver's result essentially never meets.
 */
export function clean(value: number | null, digits = 6): number | null {
  if (value === null || value === INF || value === -INF) return null;
  const rounded = Number(value.toFixed(digits));
  return rounded === 0 ? 0.0 : rounded;
}

function suggestion(meal: Meal, strategy: Strategy, exact: number[], weights: StepWeights | null = null): Suggestion {
  let changed = range(meal.n).filter((i) => Math.abs(exact[i] - meal.amount[i]) > 1e-6);
  let amounts: number[] | null = exact;
  let tolerance: number | null = null;
  const stepped = meal.steps.some((step) => step !== null);
  if (stepped) {
    amounts = null;
    const resized = weights !== null && weights[1] !== null;   // which changes every amount
    search: for (tolerance of [meal.tolerance, 2 * meal.tolerance, 4 * meal.tolerance]) {
      for (const changing of resized ? [movable(meal)] : [changed, movable(meal)]) {
        amounts = roundToSteps(meal, exact, new Set(changing), tolerance, weights);
        if (amounts !== null) break search;
      }
    }
    if (amounts === null) {
      amounts = exact;
      tolerance = null;
    }
    const final = amounts;
    changed = range(meal.n).filter((i) => Math.abs(final[i] - meal.amount[i]) > 1e-6);
  }
  const totals = meal.totals(amounts);
  return {
    strategy,
    amounts: amounts.map((a) => clean(a)!),   // amounts are always finite
    exact: exact.map((a) => clean(a)!),
    changed,
    rounded: stepped && tolerance !== null,
    tolerance: clean(tolerance),
    ratio: clean(totals.ratio),
    totals: { kcal: clean(totals.kcal, 4), fat: clean(totals.fat, 4), protein: clean(totals.protein, 4),
              carbs: clean(totals.carbs, 4) },
  };
}

/**
 * Suggest amounts that reach the meal's goals. Returns:
 *   status       "ok", "balanced" (already within the tolerance), "unreachable" or "invalid"
 *   suggestions  for "ok": one per strategy, duplicates removed; just the aim's if there is one,
 *                else the method's
 *   problem      for "unreachable" and "invalid": a code and the numbers to explain it
 */
export function balance(mealData: MealInput): BalanceResult {
  let meal: Meal;
  try {
    meal = new Meal(mealData);
  } catch (error) {
    if (error instanceof MealError) {
      return { status: "invalid", suggestions: [], problem: { code: error.code, detail: error.detail } };
    }
    throw error;
  }
  if (meal.aim !== null) return balanceAimed(meal, meal.aim);
  if (meal.meetsGoals(meal.amount, meal.tolerance)) {
    return { status: "balanced", suggestions: [], problem: null };
  }
  if (meal.method === "proportional") return balanceProportional(meal);

  /** Amounts within their ranges if the goals can be reached that way, else without them. */
  const nearest = (solve: (near: boolean) => number[] | null): number[] | null => {
    for (const near of meal.amountRange !== null ? [true, false] : [false]) {
      const amounts = solve(near);
      if (amounts !== null) return amounts;
    }
    return null;
  };

  const everything = new Set(movable(meal));
  const candidates: [Strategy, number[] | null][] = [
    ["fewest", nearest((near) => fewestChanges(meal, near))],
    ["spread", nearest((near) => closestAmounts(meal, everything, near))],
  ];

  const suggestions: Suggestion[] = [];
  for (const [strategy, exact] of candidates) {
    if (exact === null) continue;
    const found = suggestion(meal, strategy, exact);
    // the same as one before if every amount is within half a step of it
    if (!suggestions.some((other) => found.amounts.every((a, i) => Math.abs(a - other.amounts[i]) < (meal.steps[i] ?? 1.0) / 2))) {
      suggestions.push(found);
    }
  }
  if (suggestions.length === 0) {
    return { status: "unreachable", suggestions: [], problem: cleanProblem(explain(meal)) as Problem };
  }
  return { status: "ok", suggestions, problem: null };
}

/** `balance` for a meal with an aim, which is "balanced" when the aim leaves every amount as it is. */
function balanceAimed(meal: Meal, [i, aim]: [number, Aim]): BalanceResult {
  for (const near of meal.amountRange !== null ? [true, false] : [false]) {
    const { status, amounts, held } = aimedAmounts(meal, near);
    if (status === "unbounded") {
      return { status: "unreachable", suggestions: [], problem: { code: "no-most", name: meal.names[i] } };
    }
    if (amounts !== null) {
      const found = suggestion(held, aim, amounts);
      return found.changed.length === 0 ? { status: "balanced", suggestions: [], problem: null }
        : { status: "ok", suggestions: [found], problem: null };
    }
  }
  return { status: "unreachable", suggestions: [], problem: cleanProblem(explain(meal)) as Problem };
}

/**
 * `balance` for the method "proportional". A limit of the user's that rules out an ingredient's
 * current amount asks for another size of the recipe, so the calorie range kept by default
 * doesn't hold it back then. Amounts under 10 steps (10 g) are rounded to a tenth of a step,
 * as a whole one would change their proportions too much. When the goals can't be reached
 * without leaving an ingredient out, the changes are spread out instead.
 */
function balanceProportional(given: Meal): BalanceResult {
  const meal = given.held();
  if (meal.defaultKcal && range(meal.n).some((i) => meal.amount[i] > 0 && meal.mustChange(i))) {
    meal.limits.delete("kcal");
    meal.defaultKcal = false;
  }
  let exact = proportionalAmounts(meal);
  if (exact === null && meal.amount.includes(0)) exact = proportionalAmounts(meal, true);
  if (exact !== null) {
    const amounts = exact;
    meal.steps = meal.steps.map((step, i) => (step !== null && step === meal.step && amounts[i] < 9.95 * step ? step / 10 : step));
    return { status: "ok", suggestions: [suggestion(meal, "proportional", exact, stepWeights(meal, exact))], problem: null };
  }
  exact = closestAmounts(meal, new Set(movable(meal)));
  if (exact !== null) return { status: "ok", suggestions: [suggestion(meal, "spread", exact)], problem: null };
  return { status: "unreachable", suggestions: [], problem: cleanProblem(explain(meal)) as Problem };
}

function cleanProblem(problem: Record<string, unknown>): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(problem)) {
    if (typeof value === "number") cleaned[key] = clean(value);
    else if (Array.isArray(value)) cleaned[key] = value.map((item) => cleanProblem(item));
    else cleaned[key] = value;
  }
  return cleaned;
}
