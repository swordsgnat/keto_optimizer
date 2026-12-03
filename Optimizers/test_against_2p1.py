"""
Checks keto_balance.py against the 2.1 optimizer (keto_calculator_2p1.py), which was written
separately and solves with CVXOPT instead of HiGHS. Skipped when CVXOPT isn't installed; it has
no release for Python 3.15 yet (see requirements.txt). Run from the repository root:
    .venv/Scripts/python -m unittest discover -s Optimizers

The two measure change differently (2.1: the total change in grams; keto_balance: the sum of
squared changes), so they're compared where that doesn't matter: the amount when only one
ingredient can change, and which meals can reach their ratio at all. 2.1's own objectives are
checked against the same problems solved with HiGHS.
"""

import contextlib
import io
import json
import unittest

import keto_balance as kb
import make_meal_vectors as vectors

try:
    import keto_calculator_2p1 as old
except ImportError:   # no CVXOPT
    old = None

GRAMS = 1e-3      # CVXOPT's answers are accurate to about this
RATIO = 1e-4
NEEDS_CVXOPT = "needs CVXOPT, which has no release for Python 3.15 yet (see requirements.txt)"


def old_food(item, net_carbs):
    """A 2.1 Food_Type (values per gram) from a meal's raw ingredient, independently of keto_balance."""
    per100 = item["per100"]
    carbs = max(0.0, per100["carbs"] - (per100.get("fiber") or 0.0)) if net_carbs else per100["carbs"]
    kcal = per100.get("kcal")
    if kcal is None:
        kcal = 9 * per100["fat"] + 4 * (per100["protein"] + per100["carbs"])
    # protein and carbs together as "protein"; see old_meal
    return old.Food_Type(str(item.get("name")), per100["fat"] / 100, (per100["protein"] + carbs) / 100, 0.0,
                         kcal / 100, 1.0)


def old_meal(data, meal, free, objective="grams", ratio=None):
    """
    The 2.1 optimizer's version of a meal (`data`, also read by keto_balance as `meal`), and its
    ingredients: those in `free` between their limits, the others fixed at their current amounts,
    the ratio between ratio[0] and ratio[1] (by default exactly the target), and the calorie and
    fat limits. The objective (2.1's type 1) is the total grams of the free ingredients ("grams"),
    their total change from the current amounts ("change"), or nothing (None).

    2.1 has no fiber, so carbs are given as keto_balance counts them, added to the protein: a
    0.1 g protein minimum then stands for keto_balance's MIN_PROTEIN_AND_CARBS. (Without it, 2.1
    accepts the empty meal, since 0 g of everything meets any ratio.)
    """
    model = old.Opti_Meal(meal_name="check")
    ingredients = []
    net_carbs = data["goals"].get("netCarbs") is not False
    for i, item in enumerate(data["ingredients"]):
        lower, upper = meal.bounds(i, free)
        food = old_food(item, net_carbs)
        ingredient = old.Opti_Ingredient(food, grams_minimum=lower, grams_maximum=min(upper, 1e8),
                                         included_in_objective_function=objective is not None and i in free,
                                         target_grams=meal.amount[i] if objective == "change" else 0.0,
                                         name=f"{i + 1}. {meal.names[i]}")
        model.add_opti_ingredient(ingredient)
        ingredients.append(ingredient)
    low, high = ratio or (meal.ratio, meal.ratio)
    model.set_ratio_minimum(low)
    model.set_ratio_maximum(high)
    model.set_protein_grams_minimum(kb.MIN_PROTEIN_AND_CARBS)
    for name, (lower, upper) in meal.limits.items():
        setter = {"kcal": "calories", "fat": "fat_grams"}[name]   # protein and carbs aren't separate here
        if lower is not None:
            getattr(model, f"set_{setter}_minimum")(lower)
        if upper is not None:
            getattr(model, f"set_{setter}_maximum")(upper)
    model.set_objective_function_type(0 if objective is None else 1)
    return model, ingredients


def solve_old(model, ingredients):
    """The 2.1 optimizer's amounts, or None if it finds none."""
    with contextlib.redirect_stdout(io.StringIO()):   # it prints its errors
        found = model.optimize()
    return [ingredient.get_grams() for ingredient in ingredients] if found else None


def meets(meal, free, amounts, ratio=None):
    """Whether amounts meet the meal's goals, to CVXOPT's accuracy."""
    low, high = ratio or (meal.ratio, meal.ratio)
    totals = meal.totals(amounts)
    if sum(d * a for d, a in zip(meal.den, amounts)) < kb.MIN_PROTEIN_AND_CARBS - GRAMS or \
            not low - RATIO <= totals["ratio"] <= high + RATIO:
        return False
    for name, (lower, upper) in meal.limits.items():
        if (lower is not None and totals[name] < lower - GRAMS) or \
                (upper is not None and totals[name] > upper + GRAMS):
            return False
    return all(lower - GRAMS <= amount <= upper + GRAMS
               for amount, (lower, upper) in zip(amounts, (meal.bounds(i, free) for i in range(meal.n))))


def least_total_change(meal, free):
    """2.1's objective solved with HiGHS: the smallest total change in grams that reaches the goals."""
    model = kb.Model()
    xs = []
    for i in range(meal.n):
        x = model.add_var(*meal.bounds(i, free))
        if i in free:
            up, down = model.add_var(cost=1.0), model.add_var(cost=1.0)
            model.add_row(meal.amount[i], meal.amount[i], {x: 1.0, up: -1.0, down: 1.0})
        xs.append(x)
    for lower, upper, coefficients in meal.rows(meal.ratio, meal.ratio):
        model.add_row(lower, upper, {x: c for x, c in zip(xs, coefficients)})
    status, _, change = model.solve()
    return change if status == "optimal" else None


@unittest.skipIf(old is None, NEEDS_CVXOPT)
class SharedMealTests(unittest.TestCase):
    def setUp(self):
        cases = json.loads(vectors.OUT.read_text(encoding="utf-8"))["cases"]
        self.cases = [(case["name"], case["meal"], kb.Meal(case["meal"]), case["expected"]) for case in cases
                      if case["expected"]["status"] != "invalid"]

    def old_amounts(self, data, meal, free, **options):
        amounts = solve_old(*old_meal(data, meal, free, **options))
        if amounts is not None:
            self.assertTrue(meets(meal, free, amounts), f"2.1's answer misses the goals: {amounts}")
        return amounts

    def movable(self, meal):
        return {i for i in range(meal.n) if meal.changeable(i) or meal.must_change(i)}

    def test_one_free_ingredient(self):
        """With only one ingredient free, the ratio alone decides its amount: both must find it."""
        for name, data, meal, _ in self.cases:
            for i in sorted(self.movable(meal)):
                with self.subTest(meal=name, free=meal.names[i]):
                    new = kb.closest_amounts(meal, {i}, [kb.LIKE_WEIGHTS[0]] * meal.n)
                    old_amounts = self.old_amounts(data, meal, {i})
                    self.assertEqual(old_amounts is None, new is None)
                    if new is not None:
                        self.assertAlmostEqual(old_amounts[i], new[i], delta=GRAMS)

    def test_the_same_meals_reach_their_ratio(self):
        """2.1 finds amounts at the target ratio exactly when keto_balance does (not "unreachable")."""
        for name, data, meal, expected in self.cases:
            if expected["status"] == "balanced":   # within the tolerance, which says nothing here
                continue
            with self.subTest(meal=name):
                found = self.old_amounts(data, meal, self.movable(meal)) is not None
                self.assertEqual(found, expected["status"] == "ok")

    def test_least_total_change_is_the_same_in_highs(self):
        """2.1's objective, the total change from the current amounts, has the same optimum in HiGHS."""
        for name, data, meal, expected in self.cases:
            if expected["status"] != "ok":
                continue
            with self.subTest(meal=name):
                amounts = self.old_amounts(data, meal, self.movable(meal), objective="change")
                change = sum(abs(a - t) for a, t in zip(amounts, meal.amount))
                self.assertAlmostEqual(change, least_total_change(meal, self.movable(meal)),
                                       delta=GRAMS * max(1.0, change))


@unittest.skipIf(old is None, NEEDS_CVXOPT)
class ModeTests(unittest.TestCase):
    """2.1's maximize and max-min objectives, against the same problems solved with HiGHS."""

    RATIO_RANGE = (1.0, 2.0)

    def setUp(self):
        foods = [("Eggs", vectors.EGGS, 150), ("Bacon", vectors.BACON, 60), ("Butter", vectors.BUTTER, 40)]
        self.data = {"ingredients": [vectors.item(name, food, 0, max=most) for name, food, most in foods],
                     "goals": {"ratio": 1.5, "limits": {"kcal": [None, 400]}}}
        self.meal = kb.Meal(self.data)

    def old_totals(self, objective_type, *totals):
        everything = set(range(self.meal.n))
        model, ingredients = old_meal(self.data, self.meal, everything, objective=None, ratio=self.RATIO_RANGE)
        model.set_objective_function_type(objective_type)
        for name in totals:
            getattr(model, f"set_use_total_{name}_in_objective_function")(True)
        amounts = solve_old(model, ingredients)
        self.assertIsNotNone(amounts)
        self.assertTrue(meets(self.meal, everything, amounts, self.RATIO_RANGE))
        totals = self.meal.totals(amounts)
        totals["protein and carbs"] = sum(d * a for d, a in zip(self.meal.den, amounts))
        return totals

    def highs(self, model, xs):
        for lower, upper, coefficients in self.meal.rows(*self.RATIO_RANGE):
            model.add_row(lower, upper, {x: c for x, c in zip(xs, coefficients)})
        status, _, objective = model.solve()
        self.assertEqual(status, "optimal")
        return -objective

    def test_maximize(self):
        """Type 2: the most fat between 1:1 and 2:1, in at most 400 kcal."""
        model = kb.Model()
        xs = [model.add_var(0.0, most, cost=-fat) for most, fat in zip(self.meal.upper, self.meal.fat)]
        self.assertAlmostEqual(self.old_totals(2, "fat")["fat"], self.highs(model, xs), delta=GRAMS)

    def test_max_min(self):
        """Type 4: the largest smaller of total fat and total protein and carbs (2.1's "protein" here)."""
        model = kb.Model()
        xs = [model.add_var(0.0, most) for most in self.meal.upper]
        smallest = model.add_var(-kb.INF, kb.INF, cost=-1.0)
        for per_gram in (self.meal.fat, self.meal.den):
            model.add_row(-kb.INF, 0.0, {smallest: 1.0, **{x: -v for x, v in zip(xs, per_gram)}})
        totals = self.old_totals(4, "fat", "protein")
        self.assertAlmostEqual(min(totals["fat"], totals["protein and carbs"]), self.highs(model, xs), delta=GRAMS)


if __name__ == "__main__":
    unittest.main()
