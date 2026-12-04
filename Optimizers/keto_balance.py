"""
Balance a keto meal: change ingredient amounts as little as possible to reach a target
ketogenic ratio, fat : (protein + carbs) by weight.

This is the reference implementation of the web app's Balance feature; the app's
TypeScript port must give the same results on the shared test meals in
test_vectors/meals.json (written by make_meal_vectors.py). It builds on the 2.1
optimizer's target_grams idea: each ingredient's current amount is its target.

How "as little as possible" is measured: the sum of squared changes in grams (or ml).
Unlike a plain sum of changes, which moves only the single most effective ingredient
(often removing the meal's protein entirely), squaring spreads the change over the
ingredients in proportion to how much each one moves the ratio. Strategies:
  fewest     change as few ingredients as possible (up to 3), then as little as possible
  spread     let every unlocked ingredient change
  favorites  like spread, but liked ingredients are cheaper to increase and dearer to
             reduce (disliked ones the opposite); offered only when something is liked
             or disliked
Every suggestion keeps the meal's calories within half of where they started (unless the
user set calorie limits, which replace that range), and keeps each amount between half and
double what it was, unless the goals can't be reached that way. When the calories can't be
kept within the range, there is no suggestion, and the explanation says how many calories
the goal needs.
Amounts are then rounded to the kitchen scale's step (e.g. 1 g) with the ratio kept
within a tolerance, by a small integer program. An ingredient can have its own step instead,
such as one egg or half a tablespoon, for cooking without a scale.

Meals are plain dicts (the JSON format of test_vectors/meals.json):
  {"ingredients": [{"name": "Butter",
                    "per100": {"fat": 81.1, "protein": 0.85, "carbs": 0.06, "fiber": 0, "kcal": 717},
                    "amount": 10, "min": 0, "max": None, "locked": False, "like": 0, "step": 7.1}, ...],
   "goals": {"ratio": 3, "netCarbs": True, "limits": {"kcal": [None, 800]}},
   "step": 1, "tolerance": 0.05, "calorieRange": 0.5, "amountRange": 2}
Values are per 100 g (or 100 ml; amounts are then in ml). Only "goals.ratio" and each
ingredient's "amount" and "per100" fat, protein and carbs are required; anything else
that is missing or null takes its default. "carbs" is total carbohydrate, as on US labels.
"calorieRange" and "amountRange" can be turned off with false.

Requires highspy (pip install highspy): HiGHS, the solver the web app runs as WebAssembly.
"""

from __future__ import annotations

import itertools
import math

import highspy

INF = math.inf
DEFAULT_TOLERANCE = 0.05       # ratio tolerance after rounding to the scale's step
MIN_PROTEIN_AND_CARBS = 0.1    # grams; a meal without any has no ratio
CALORIE_RANGE = 0.5            # suggestions keep calories within this fraction of the meal's
AMOUNT_RANGE = 2.0             # and each amount between 1/2 and 2 times its own, when they can
FEWEST_MAX_CHANGES = 3         # beyond this, "fewest changes" isn't few
LIKE_WEIGHTS = {1: (0.25, 4.0), 0: (1.0, 1.0), -1: (4.0, 0.25)}   # cost of adding, of removing
LIMITS = ("kcal", "fat", "protein", "carbs")
FEASIBILITY = 1e-6
SAME_COST = 1e-6               # relative; "fewest changes" keeps the first of costs this close
# Cost per scale step that picks among equally close roundings: far below anything a scale
# shows, but far above HiGHS's 1e-6 tolerance, so that every build of HiGHS picks the same
TIE_BREAK = 1e-3


class MealError(ValueError):
    """The meal can't be balanced as given (missing or impossible values)."""

    def __init__(self, code, detail=""):
        super().__init__(f"{code}: {detail}" if detail else code)
        self.code, self.detail = code, detail


# ----------------------------------------------------------------------------- solver

class Model:
    """A linear, quadratic (diagonal) or integer model, solved by HiGHS."""

    def __init__(self):
        self.lower, self.upper, self.cost, self.quad, self.integer = [], [], [], [], []
        self.rows = []

    def add_var(self, lower=0.0, upper=INF, cost=0.0, quad=0.0, integer=False):
        """Add a variable with objective cost * v + quad / 2 * v^2; returns its index."""
        for values, value in ((self.lower, lower), (self.upper, upper), (self.cost, cost),
                              (self.quad, quad), (self.integer, integer)):
            values.append(value)
        return len(self.lower) - 1

    def add_row(self, lower, upper, coefficients):
        """Add the constraint lower <= sum(coefficient * variable) <= upper."""
        self.rows.append((lower, upper, {v: c for v, c in coefficients.items() if c}))

    def solve(self):
        """(status, values, objective); status is optimal, infeasible, unbounded or error."""
        status, values, objective = self._run(self.cost)
        if status == "unbounded or infeasible":   # tell the two apart with a zero objective
            status = "unbounded" if self._run([0.0] * len(self.cost))[0] == "optimal" else "infeasible"
        return status, values, objective

    def _run(self, cost):
        h = highspy.Highs()
        h.setOptionValue("output_flag", False)
        if any(self.integer):   # prove the optimum, so the tie-breaking costs decide ties
            h.setOptionValue("mip_rel_gap", 0.0)
            h.setOptionValue("mip_abs_gap", 0.0)
        lp = highspy.HighsLp()
        lp.num_col_, lp.num_row_ = len(self.lower), len(self.rows)
        lp.col_cost_, lp.col_lower_, lp.col_upper_ = cost, self.lower, self.upper
        lp.row_lower_ = [row[0] for row in self.rows]
        lp.row_upper_ = [row[1] for row in self.rows]
        matrix = lp.a_matrix_
        matrix.format_ = highspy.MatrixFormat.kRowwise
        matrix.num_col_, matrix.num_row_ = lp.num_col_, lp.num_row_
        start, index, value = [0], [], []
        for _, _, coefficients in self.rows:
            for var in sorted(coefficients):
                index.append(var)
                value.append(coefficients[var])
            start.append(len(index))
        matrix.start_, matrix.index_, matrix.value_ = start, index, value
        if any(self.integer):
            lp.integrality_ = [highspy.HighsVarType.kInteger if i else highspy.HighsVarType.kContinuous
                               for i in self.integer]
        model = highspy.HighsModel()
        model.lp_ = lp
        if any(self.quad):
            hessian = model.hessian_
            hessian.dim_ = lp.num_col_
            hessian.format_ = highspy.HessianFormat.kTriangular
            start, index, value = [0], [], []
            for var, q in enumerate(self.quad):
                if q:
                    index.append(var)
                    value.append(q)
                start.append(len(index))
            hessian.start_, hessian.index_, hessian.value_ = start, index, value
        h.passModel(model)
        h.run()
        status = h.getModelStatus()
        if status == highspy.HighsModelStatus.kOptimal:
            return "optimal", list(h.getSolution().col_value), h.getInfo().objective_function_value
        if status == highspy.HighsModelStatus.kInfeasible:
            return "infeasible", None, None
        if status == highspy.HighsModelStatus.kUnbounded:
            return "unbounded", None, None
        if status == highspy.HighsModelStatus.kUnboundedOrInfeasible:
            return "unbounded or infeasible", None, None
        return "error", None, None


# ----------------------------------------------------------------------------- the meal

class Meal:
    """A validated meal as per-gram arrays (per ml for ingredients measured in ml)."""

    def __init__(self, meal):
        ingredients = meal.get("ingredients") or []
        if not ingredients:
            raise MealError("no-ingredients")
        goals = meal.get("goals") or {}
        self.ratio = _number(goals.get("ratio"), "ratio")
        if self.ratio <= 0:
            raise MealError("bad-value", "ratio must be above 0")
        self.net_carbs = goals.get("netCarbs") is not False
        self.tolerance = _optional(meal, "tolerance", DEFAULT_TOLERANCE, "tolerance")
        self.step = _optional(meal, "step", None, "step")
        if self.tolerance < 0 or (self.step is not None and self.step <= 0):
            raise MealError("bad-value", "step must be above 0 and tolerance not negative")
        self.limits = {}
        for name, bounds in (goals.get("limits") or {}).items():
            if name not in LIMITS:
                raise MealError("bad-value", f"unknown limit {name}")
            if not isinstance(bounds, (list, tuple)) or len(bounds) != 2:
                raise MealError("bad-value", f"{name} limits must be [lowest, highest]")
            lower, upper = (None if b is None else _number(b, f"{name} limit") for b in bounds)
            if lower is not None and upper is not None and lower > upper:
                raise MealError("bad-value", f"{name} limits are reversed")
            if lower is not None or upper is not None:
                self.limits[name] = (lower, upper)
        calorie_range = _switchable(meal, "calorieRange", CALORIE_RANGE, "calorieRange", 0.0)
        self.amount_range = _switchable(meal, "amountRange", AMOUNT_RANGE, "amountRange", 1.0)

        self.names, self.amount, self.lower, self.upper, self.locked, self.like = [], [], [], [], [], []
        self.steps = []   # each ingredient's step: its own, else the meal's; None: not rounded
        self.values = {name: [] for name in LIMITS}
        for item in ingredients:
            name = item.get("name")
            name = f"ingredient {len(self.names) + 1}" if name is None else str(name)
            per100 = item.get("per100") or {}
            fat, protein, carbs = (_number(per100.get(n), f"{name} {n}") for n in ("fat", "protein", "carbs"))
            fiber = _optional(per100, "fiber", 0.0, f"{name} fiber")
            kcal = _optional(per100, "kcal", 9 * fat + 4 * (protein + carbs), f"{name} kcal")
            amount = _number(item.get("amount"), f"{name} amount")
            lower = _optional(item, "min", 0.0, f"{name} min")
            upper = _optional(item, "max", INF, f"{name} max")
            if min(fat, protein, carbs, fiber, kcal, amount, lower) < 0 or upper < lower:
                raise MealError("bad-value", f"{name} has a negative value or reversed limits")
            like = _optional(item, "like", 0.0, f"{name} like")
            if like not in LIKE_WEIGHTS:
                raise MealError("bad-value", f"{name} like must be -1, 0 or 1")
            step = _optional(item, "step", self.step, f"{name} step")
            if step is not None and step <= 0:
                raise MealError("bad-value", f"{name} step must be above 0")
            self.names.append(name)
            self.amount.append(amount)
            self.lower.append(lower)
            self.upper.append(upper)
            self.locked.append(item.get("locked") is True)
            self.like.append(like)
            self.steps.append(step)
            used_carbs = max(0.0, carbs - fiber) if self.net_carbs else carbs
            for key, value in (("kcal", kcal), ("fat", fat), ("protein", protein), ("carbs", used_carbs)):
                self.values[key].append(value / 100)
        self.n = len(self.names)
        self.fat = self.values["fat"]
        self.den = [p + c for p, c in zip(self.values["protein"], self.values["carbs"])]
        # Calories within the range of the meal's own, as a limit, unless the user set calorie limits
        self.default_kcal = False
        start = sum(v * a for v, a in zip(self.values["kcal"], self.amount))
        if calorie_range is not None and "kcal" not in self.limits and start > 0:
            self.limits["kcal"] = (max(0.0, start * (1 - calorie_range)), start * (1 + calorie_range))
            self.default_kcal = True

    def changeable(self, i):
        return not self.locked[i] and self.lower[i] < self.upper[i]

    def must_change(self, i):
        """An unlocked ingredient whose current amount is outside its limits."""
        return not self.locked[i] and not self.lower[i] <= self.amount[i] <= self.upper[i]

    def bounds(self, i, free, near=False):
        """
        Amount limits for ingredient i: its own limits if free, else its current amount. With
        `near`, also within the amount range of its current amount (between half and double),
        where that agrees with its own limits; an ingredient at 0 has no such range.
        """
        if i not in free:
            return self.amount[i], self.amount[i]
        if near and self.amount_range is not None and self.amount[i] > 0:
            lower = max(self.lower[i], self.amount[i] / self.amount_range)
            upper = min(self.upper[i], self.amount[i] * self.amount_range)
            if lower <= upper:
                return lower, upper
        return self.lower[i], self.upper[i]

    def rows(self, ratio_low, ratio_high, skip=None):
        """Constraints on the amounts: (lower, upper, coefficient per ingredient)."""
        rows = []
        for ratio, lower, upper in ((ratio_low, 0.0, INF), (ratio_high, -INF, 0.0)):
            # fat - ratio * (protein + carbs) >= 0 for the low end, <= 0 for the high end
            coefficients = [f - ratio * d for f, d in zip(self.fat, self.den)]
            if ratio_low == ratio_high:
                rows.append((0.0, 0.0, coefficients))
                break
            rows.append((lower, upper, coefficients))
        rows.append((MIN_PROTEIN_AND_CARBS, INF, self.den))
        for name, (lower, upper) in self.limits.items():
            lower = None if skip == (name, "min") else lower
            upper = None if skip == (name, "max") else upper
            if lower is not None or upper is not None:
                rows.append((-INF if lower is None else lower, INF if upper is None else upper, self.values[name]))
        return rows

    def totals(self, amounts):
        totals = {name: sum(v * a for v, a in zip(self.values[name], amounts)) for name in LIMITS}
        den = sum(d * a for d, a in zip(self.den, amounts))
        totals["ratio"] = totals["fat"] / den if den > 0 else None
        return totals

    def meets_goals(self, amounts, tolerance):
        totals = self.totals(amounts)
        if totals["ratio"] is None or abs(totals["ratio"] - self.ratio) > tolerance + FEASIBILITY:
            return False
        for name, (lower, upper) in self.limits.items():
            if (lower is not None and totals[name] < lower - FEASIBILITY) or \
                    (upper is not None and totals[name] > upper + FEASIBILITY):
                return False
        return all(self.locked[i] or self.lower[i] - FEASIBILITY <= amounts[i] <= self.upper[i] + FEASIBILITY
                   for i in range(self.n))


def _number(value, what):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise MealError("bad-value", f"{what} must be a number")
    return float(value)


def _optional(container, key, default, what):
    """An optional number: missing or None (JSON null) means the default."""
    value = container.get(key)
    return default if value is None else _number(value, what)


def _switchable(container, key, default, what, lowest):
    """An optional number of at least `lowest` that False turns off (None)."""
    if container.get(key) is False:
        return None
    value = _optional(container, key, default, what)
    if value < lowest:
        raise MealError("bad-value", f"{what} must be at least {lowest:g}")
    return value


# ----------------------------------------------------------------------------- solving

def closest_amounts(meal, free, weights, near=False):
    """
    Amounts that reach the ratio exactly and meet the limits, changing only the ingredients
    in `free` (within their amount ranges, with `near`), with the smallest weighted sum of
    squared changes; None if impossible. weights[i] is (cost of adding, cost of removing)
    per gram squared.
    """
    model = Model()
    xs = []
    for i in range(meal.n):
        lower, upper = meal.bounds(i, free, near)
        x = model.add_var(lower, upper)
        if i in free:
            add, remove = weights[i]
            up = model.add_var(0.0, INF, quad=2 * add)
            down = model.add_var(0.0, INF, quad=2 * remove)
            model.add_row(meal.amount[i], meal.amount[i], {x: 1.0, up: -1.0, down: 1.0})
        xs.append(x)
    for lower, upper, coefficients in meal.rows(meal.ratio, meal.ratio):
        model.add_row(lower, upper, {xs[i]: c for i, c in enumerate(coefficients)})
    status, values, _ = model.solve()
    return [values[x] for x in xs] if status == "optimal" else None


def squared_change(meal, amounts):
    return sum((a - t) ** 2 for a, t in zip(amounts, meal.amount))


def fewest_changes(meal, near=False):
    """Amounts for the smallest set of ingredients that can reach the goals; None if over the limit."""
    must = [i for i in range(meal.n) if meal.must_change(i)]
    optional = [i for i in range(meal.n) if meal.changeable(i) and not meal.must_change(i)]
    neutral = [LIKE_WEIGHTS[0]] * meal.n
    for size in range(0, min(FEWEST_MAX_CHANGES, len(optional)) + 1):
        best = None
        for subset in itertools.combinations(optional, size):   # in a fixed order, for ties
            free = set(must) | set(subset)
            if not free:
                continue
            amounts = closest_amounts(meal, free, neutral, near)
            if amounts is not None:
                cost = squared_change(meal, amounts)
                if best is None or cost < best[0] - SAME_COST * max(1.0, best[0]):
                    best = (cost, amounts)
        if best is not None:
            return best[1]
    return None


def round_to_steps(meal, exact, movable, tolerance):
    """
    Amounts on the ingredients' steps near `exact` (the smallest total difference, counted in
    steps), changing only `movable` (those with a step), with the ratio within the tolerance;
    None if impossible. An ingredient the exact amounts keep isn't rounded away to 0 (with a
    step of one egg, 28 g of egg is one egg, not none), unless its limits allow no step.
    """
    model = Model()
    steps = {}
    for i in sorted(movable):
        step = meal.steps[i]
        if step is None:
            continue
        lower = math.ceil(meal.lower[i] / step - 1e-9)
        upper = INF if meal.upper[i] == INF else math.floor(meal.upper[i] / step + 1e-9)
        if exact[i] > 1e-6:
            lower = max(lower, min(1, upper))
        if lower > upper:
            return None
        target = exact[i] / step
        # k steps; when roundings are equally close, the tie-break cost picks the smaller
        # amounts, and rounds down the later ingredients first
        k = model.add_var(lower, upper, cost=TIE_BREAK * (1 + (i + 1) / meal.n), integer=True)
        e = model.add_var(0.0, INF, cost=1.0)
        model.add_row(-target, INF, {e: 1.0, k: -1.0})    # e >= k - target
        model.add_row(target, INF, {e: 1.0, k: 1.0})      # e >= target - k
        steps[i] = k
    if not steps:
        return list(exact)
    for lower, upper, coefficients in meal.rows(meal.ratio - tolerance, meal.ratio + tolerance):
        fixed = sum(c * exact[i] for i, c in enumerate(coefficients) if i not in steps)
        model.add_row(lower - fixed, upper - fixed, {steps[i]: coefficients[i] * meal.steps[i] for i in steps})
    status, values, _ = model.solve()
    if status != "optimal":
        return None
    return [meal.steps[i] * round(values[steps[i]]) if i in steps else exact[i] for i in range(meal.n)]


def ratio_range(meal):
    """
    (lowest, highest) ratio that amounts within the ingredients' limits and locks can give,
    ignoring nutrient limits; None if no amounts give the meal any protein or carbs.
    A linear-fractional program, solved as an LP (the Charnes-Cooper transformation).
    """
    found = []
    for sense in (1.0, -1.0):    # minimize the ratio, then maximize it
        model = Model()
        scale = model.add_var(0.0, INF)
        ys = []
        for i in range(meal.n):
            y = model.add_var(0.0, INF, cost=sense * meal.fat[i])
            if meal.locked[i]:
                model.add_row(0.0, 0.0, {y: 1.0, scale: -meal.amount[i]})
            else:
                if meal.lower[i] > 0:
                    model.add_row(0.0, INF, {y: 1.0, scale: -meal.lower[i]})
                if meal.upper[i] < INF:
                    model.add_row(-INF, 0.0, {y: 1.0, scale: -meal.upper[i]})
            ys.append(y)
        model.add_row(1.0, 1.0, {y: meal.den[i] for i, y in enumerate(ys)})
        status, _, objective = model.solve()
        if status == "infeasible":
            return None
        found.append(INF if status == "unbounded" else sense * objective)
    return found[0], found[1]


def best_value(meal, name, side, skip):
    """The lowest (side "max") or highest (side "min") total of `name` at the target ratio."""
    model = Model()
    free = {i for i in range(meal.n) if meal.changeable(i) or meal.must_change(i)}
    sense = 1.0 if side == "max" else -1.0
    xs = [model.add_var(*meal.bounds(i, free), cost=sense * meal.values[name][i]) for i in range(meal.n)]
    for lower, upper, coefficients in meal.rows(meal.ratio, meal.ratio, skip):
        model.add_row(lower, upper, {xs[i]: c for i, c in enumerate(coefficients)})
    status, _, objective = model.solve()
    if status == "optimal":
        return sense * objective
    return INF if status == "unbounded" else None


def own_ratio(meal, i):
    if meal.den[i] > 0:
        return meal.fat[i] / meal.den[i]
    return INF if meal.fat[i] > 0 else None


def explain(meal):
    """
    Why no amounts reach the goals, as a code and the numbers to show. For "limits-conflict",
    `conflicts` lists each limit that the goals could meet without; it is empty when no
    single limit is to blame (several together, or the locks and ingredient limits). The
    calorie range kept by default (not set by the user) is marked "default".
    """
    reach = ratio_range(meal)
    if reach is None:
        return {"code": "no-protein-or-carbs"}
    lowest, highest = reach
    rated = [i for i in range(meal.n) if own_ratio(meal, i) is not None]
    if meal.ratio > highest + FEASIBILITY:
        i = max(rated, key=lambda i: own_ratio(meal, i))   # the first of equal ratios
        top = own_ratio(meal, i)
        return {"code": "ratio-too-high", "target": meal.ratio, "highest": highest,
                "fattiest": meal.names[i], "fattiestRatio": top,
                "limitsInTheWay": meal.ratio <= top}
    if meal.ratio < lowest - FEASIBILITY:
        i = min(rated, key=lambda i: own_ratio(meal, i))
        bottom = own_ratio(meal, i)
        return {"code": "ratio-too-low", "target": meal.ratio, "lowest": lowest,
                "leanest": meal.names[i], "leanestRatio": bottom,
                "limitsInTheWay": meal.ratio >= bottom}
    conflicts = []
    for name, (lower, upper) in meal.limits.items():
        for side, value in (("min", lower), ("max", upper)):
            if value is None:
                continue
            best = best_value(meal, name, side, skip=(name, side))
            if best is not None:
                conflict = {"limit": name, "side": side, "value": value, "closest": best}
                if name == "kcal" and meal.default_kcal:
                    conflict["default"] = True
                conflicts.append(conflict)
    return {"code": "limits-conflict", "conflicts": conflicts}


# ----------------------------------------------------------------------------- results

def _clean(value, digits=6):
    """Round away solver noise; infinity becomes None (JSON has no infinity)."""
    if value is None or math.isinf(value):
        return None
    value = round(value, digits)
    return 0.0 if value == 0 else value


def suggestion(meal, strategy, exact):
    changed = [i for i in range(meal.n) if abs(exact[i] - meal.amount[i]) > 1e-6]
    amounts, tolerance = exact, None
    stepped = any(step is not None for step in meal.steps)
    if stepped:
        amounts = None
        everything = [i for i in range(meal.n) if meal.changeable(i) or meal.must_change(i)]
        for tolerance in (meal.tolerance, 2 * meal.tolerance, 4 * meal.tolerance):
            for movable in (changed, everything):
                amounts = round_to_steps(meal, exact, set(movable), tolerance)
                if amounts is not None:
                    break
            if amounts is not None:
                break
        if amounts is None:
            amounts, tolerance = exact, None
        changed = [i for i in range(meal.n) if abs(amounts[i] - meal.amount[i]) > 1e-6]
    totals = meal.totals(amounts)
    return {
        "strategy": strategy,
        "amounts": [_clean(a) for a in amounts],
        "exact": [_clean(a) for a in exact],
        "changed": changed,
        "rounded": stepped and tolerance is not None,
        "tolerance": _clean(tolerance),
        "ratio": _clean(totals["ratio"]),
        "totals": {name: _clean(totals[name], 4) for name in LIMITS},
    }


def balance(meal_data):
    """
    Suggest amounts that reach the meal's goals. Returns a dict:
      status       "ok", "balanced" (already within the tolerance), "unreachable" or "invalid"
      suggestions  for "ok": one per strategy, duplicates removed
      problem      for "unreachable" and "invalid": a code and the numbers to explain it
    """
    try:
        meal = Meal(meal_data)
    except MealError as error:
        return {"status": "invalid", "suggestions": [], "problem": {"code": error.code, "detail": error.detail}}
    if meal.meets_goals(meal.amount, meal.tolerance):
        return {"status": "balanced", "suggestions": [], "problem": None}

    def nearest(solve):
        """Amounts within their ranges if the goals can be reached that way, else without them."""
        for near in ((True, False) if meal.amount_range is not None else (False,)):
            amounts = solve(near)
            if amounts is not None:
                return amounts
        return None

    everything = {i for i in range(meal.n) if meal.changeable(i) or meal.must_change(i)}
    neutral = [LIKE_WEIGHTS[0]] * meal.n
    candidates = [("fewest", nearest(lambda near: fewest_changes(meal, near))),
                  ("spread", nearest(lambda near: closest_amounts(meal, everything, neutral, near)))]
    if any(meal.like):
        weights = [LIKE_WEIGHTS[like] for like in meal.like]
        candidates.append(("favorites", nearest(lambda near: closest_amounts(meal, everything, weights, near))))

    suggestions = []
    for strategy, exact in candidates:
        if exact is None:
            continue
        found = suggestion(meal, strategy, exact)
        # the same as one before if every amount is within half a step of it
        if not any(all(abs(a - b) < (step or 1.0) / 2 for a, b, step in zip(found["amounts"], other["amounts"], meal.steps))
                   for other in suggestions):
            suggestions.append(found)
    if not suggestions:
        return {"status": "unreachable", "suggestions": [], "problem": _clean_problem(explain(meal))}
    return {"status": "ok", "suggestions": suggestions, "problem": None}


def _clean_problem(problem):
    cleaned = {}
    for key, value in problem.items():
        if isinstance(value, float):
            cleaned[key] = _clean(value)
        elif isinstance(value, list):
            cleaned[key] = [_clean_problem(item) for item in value]
        else:
            cleaned[key] = value
    return cleaned
