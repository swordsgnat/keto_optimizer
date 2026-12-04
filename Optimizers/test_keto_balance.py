"""
Tests for keto_balance.py. Run from the repository root (needs highspy, see README.md):
    .venv/Scripts/python -m unittest discover -s Optimizers
"""

import json
import math
import unittest

import keto_balance as kb
import make_meal_vectors

PROTEIN = {"fat": 0, "protein": 100, "carbs": 0}   # pure protein, so the arithmetic is easy
FAT = {"fat": 100, "protein": 0, "carbs": 0}       # pure fat


def two_foods(protein=10, fat=5, ratio=2, step=None, protein_options=None, fat_options=None, limits=None,
              calories=False, amounts=False):
    """Pure protein and pure fat; without the calorie and amount ranges unless asked (None: the defaults)."""
    return {"ingredients": [{"name": "P", "per100": PROTEIN, "amount": protein, **(protein_options or {})},
                            {"name": "F", "per100": FAT, "amount": fat, **(fat_options or {})}],
            "goals": {"ratio": ratio, **({"limits": limits} if limits else {})}, "step": step,
            "calorieRange": calories, "amountRange": amounts}


def by_strategy(result):
    return {s["strategy"]: s for s in result["suggestions"]}


class BalanceTests(unittest.TestCase):
    def assertAmounts(self, actual, expected):
        self.assertEqual(len(actual), len(expected))
        for a, e in zip(actual, expected):
            self.assertAlmostEqual(a, e, places=4)

    def test_spread_moves_every_food_in_proportion_to_its_effect(self):
        # fat - 2 * protein = 0: the closest point to (10, 5) is (4, 8), changes -6 and +3
        result = kb.balance(two_foods())
        self.assertEqual(result["status"], "ok")
        self.assertAmounts(by_strategy(result)["spread"]["exact"], [4, 8])
        self.assertAlmostEqual(by_strategy(result)["spread"]["ratio"], 2)

    def test_fewest_changes_one_food_when_it_can(self):
        # cutting protein to 2.5 (change 7.5) beats adding 15 g fat
        fewest = by_strategy(kb.balance(two_foods()))["fewest"]
        self.assertAmounts(fewest["exact"], [2.5, 5])
        self.assertEqual(fewest["changed"], [0])

    def test_rounding_to_steps_keeps_the_ratio_and_breaks_ties_toward_less(self):
        # 2.5 g can't be rounded alone without breaking the ratio; (2, 4) and (3, 6) tie
        fewest = by_strategy(kb.balance(two_foods(step=1)))["fewest"]
        self.assertEqual(fewest["amounts"], [2, 4])
        self.assertEqual(fewest["changed"], [0, 1])
        self.assertTrue(fewest["rounded"])
        self.assertEqual(by_strategy(kb.balance(two_foods(step=1)))["spread"]["amounts"], [4, 8])

    def test_ties_go_the_same_way_every_time(self):
        # two pure proteins at 10 g and pure fat locked at 5 g: 5:13 needs 13 g of protein in all
        meal = {"ingredients": [{"name": "P1", "per100": PROTEIN, "amount": 10},
                                {"name": "P2", "per100": PROTEIN, "amount": 10},
                                {"name": "F", "per100": FAT, "amount": 5, "locked": True}],
                "goals": {"ratio": 5 / 13}, "step": 1, "tolerance": 0.01, "amountRange": False}
        result = by_strategy(kb.balance(meal))
        # cutting either protein alone costs the same: the first is kept
        self.assertEqual(result["fewest"]["amounts"], [3, 10, 5])
        # 6.5 g each; the tolerance rules out 6 + 6 and 7 + 7, and of 6 + 7 and 7 + 6,
        # the later ingredient is rounded down
        self.assertAmounts(result["spread"]["exact"], [6.5, 6.5, 5])
        self.assertEqual(result["spread"]["amounts"], [7, 6, 5])

    def test_null_means_the_default(self):
        food = {"fat": 10, "protein": 5, "carbs": 10, "fiber": None, "kcal": None}
        meal = kb.Meal({"ingredients": [{"name": None, "per100": food, "amount": 1, "min": None, "max": None,
                                         "locked": None, "like": None}],
                        "goals": {"ratio": 1, "netCarbs": None, "limits": None}, "step": None, "tolerance": None})
        self.assertEqual((meal.names, meal.lower, meal.upper, meal.locked, meal.like),
                         (["ingredient 1"], [0.0], [math.inf], [False], [0.0]))
        self.assertEqual((meal.net_carbs, meal.step, meal.tolerance), (True, None, kb.DEFAULT_TOLERANCE))

    def test_locked_food_never_changes(self):
        result = kb.balance(two_foods(protein_options={"locked": True}))
        for suggestion in result["suggestions"]:
            self.assertAmounts(suggestion["exact"], [10, 20])
        self.assertEqual(len(result["suggestions"]), 1)   # fewest and spread agree, shown once

    def test_food_outside_its_limits_must_change(self):
        # already at 0.5:1, but protein is above its maximum of 8
        result = kb.balance(two_foods(ratio=0.5, protein_options={"max": 8}))
        fewest = by_strategy(result)["fewest"]
        self.assertAmounts(fewest["exact"], [8, 4])
        self.assertEqual(fewest["changed"], [0, 1])

    def test_already_balanced(self):
        self.assertEqual(kb.balance(two_foods(protein=5, fat=10))["status"], "balanced")

    def test_favorites_only_when_something_is_liked(self):
        self.assertNotIn("favorites", by_strategy(kb.balance(two_foods())))
        liked = by_strategy(kb.balance(two_foods(protein_options={"like": 1})))
        # cutting the liked protein now costs 4 times as much, so more of it stays
        self.assertGreater(liked["favorites"]["exact"][0], liked["spread"]["exact"][0])

    def test_ratio_out_of_reach(self):
        result = kb.balance(two_foods(fat_options={"max": 15}, protein_options={"locked": True}))
        self.assertEqual(result["status"], "unreachable")
        problem = result["problem"]
        self.assertEqual((problem["code"], problem["highest"], problem["limitsInTheWay"]),
                         ("ratio-too-high", 1.5, True))
        self.assertEqual(problem["fattiest"], "F")
        self.assertIsNone(problem["fattiestRatio"])   # pure fat: no protein or carbs at all

    def test_limit_conflict_names_the_limit_and_the_closest_value(self):
        # protein locked at 10 g needs 20 g fat at 2:1: 40 + 180 = 220 kcal at least
        meal = two_foods(protein_options={"locked": True}, limits={"kcal": [None, 200]})
        problem = kb.balance(meal)["problem"]
        self.assertEqual(problem["code"], "limits-conflict")
        self.assertEqual(len(problem["conflicts"]), 1)
        conflict = problem["conflicts"][0]
        self.assertEqual((conflict["limit"], conflict["side"], conflict["value"]), ("kcal", "max", 200))
        self.assertAlmostEqual(conflict["closest"], 220)

    def test_amounts_stay_between_half_and_double_when_they_can(self):
        # fat = 3 * protein from (10, 10): alone, protein would go to 3.3 or fat to 30; within
        # [5, 20] both change, to the closest point (5, 15), so both strategies agree
        result = kb.balance(two_foods(10, 10, ratio=3, amounts=None))
        self.assertEqual([s["strategy"] for s in result["suggestions"]], ["fewest"])
        self.assertAmounts(result["suggestions"][0]["exact"], [5, 15])
        loose = by_strategy(kb.balance(two_foods(10, 10, ratio=3)))
        self.assertAmounts(loose["fewest"]["exact"], [10 / 3, 10])
        self.assertAmounts(loose["spread"]["exact"], [4, 12])

    def test_amounts_leave_the_range_when_the_goal_needs_it(self):
        # 10:1 needs fat at 10 times protein: impossible within [5, 20] each
        spread = by_strategy(kb.balance(two_foods(10, 10, ratio=10, amounts=None)))["spread"]
        self.assertAmounts(spread["exact"], [220 / 202, 2200 / 202])

    def test_an_ingredient_at_zero_has_no_amount_range(self):
        # fat from 0 to 20 alone; spread keeps protein at least 5 (from 10), so fat is 10
        result = by_strategy(kb.balance(two_foods(10, 0, amounts=None)))
        self.assertAmounts(result["fewest"]["exact"], [10, 20])
        self.assertAmounts(result["spread"]["exact"], [5, 10])

    def test_calories_stay_within_half_of_the_meals(self):
        # (10, 1) is 49 kcal, so 24.5 to 73.5: fewest changes can't cut protein alone (to 1/3 g,
        # 10 kcal) or add fat alone (to 30 g, 310 kcal), so it changes both, as spread does
        result = kb.balance(two_foods(10, 1, ratio=3, calories=None))
        self.assertEqual([s["strategy"] for s in result["suggestions"]], ["fewest"])
        self.assertAmounts(result["suggestions"][0]["exact"], [1.3, 3.9])
        self.assertEqual(kb.Meal(two_foods(10, 1, calories=None)).limits, {"kcal": (24.5, 73.5)})

    def test_calories_out_of_range_explained(self):
        # with protein locked at 10 g, 3:1 needs 30 g fat: 310 kcal, over the range's 73.5
        result = kb.balance(two_foods(10, 1, ratio=3, protein_options={"locked": True}, calories=None))
        self.assertEqual(result["status"], "unreachable")
        self.assertEqual(result["problem"], {"code": "limits-conflict", "conflicts": [
            {"limit": "kcal", "side": "max", "value": 73.5, "closest": 310.0, "default": True}]})
        # the user's own calorie limits replace the range; so does turning it off
        for meal in (two_foods(10, 1, ratio=3, protein_options={"locked": True}, limits={"kcal": [None, 400]},
                               calories=None),
                     two_foods(10, 1, ratio=3, protein_options={"locked": True})):
            result = kb.balance(meal)
            self.assertEqual(result["status"], "ok")
            self.assertAmounts(result["suggestions"][0]["exact"], [10, 30])

    def test_range_options(self):
        self.assertEqual((kb.Meal(two_foods(calories=None)).limits["kcal"], kb.Meal(two_foods(amounts=None)).amount_range),
                         ((42.5, 127.5), 2.0))
        self.assertEqual(kb.Meal(two_foods(calories=0.2, amounts=3)).amount_range, 3.0)
        self.assertEqual(kb.Meal(two_foods(10, 0, calories=0.2)).limits["kcal"], (32.0, 48.0))
        self.assertEqual(kb.Meal(two_foods(0, 0, calories=None)).limits, {})   # nothing to keep near
        for meal in (two_foods(calories=-0.1), two_foods(amounts=0.5), two_foods(calories=True)):
            self.assertEqual(kb.balance(meal)["status"], "invalid", meal)

    def test_each_ingredient_can_have_its_own_step(self):
        # protein by 3 g, fat by 4 g: 2:1 needs fat = 2 * protein, and the closest such amounts on
        # both steps are 6 and 12 (3 and 8 would be 2.67:1, outside even 4 times the tolerance);
        # both strategies come to them, so they're suggested once
        result = kb.balance(two_foods(step=1, protein_options={"step": 3}, fat_options={"step": 4}))
        self.assertEqual([(s["amounts"], s["rounded"]) for s in result["suggestions"]], [([6, 12], True)])
        # without the meal's step, only ingredients with their own are rounded: spread's exact
        # (4, 8) becomes (4, 9), 2.25:1, within the meal's tolerance of 0.3
        meal = {**two_foods(fat_options={"step": 3}), "tolerance": 0.3}
        self.assertEqual(kb.Meal(meal).steps, [None, 3])
        self.assertEqual(by_strategy(kb.balance(meal))["spread"]["amounts"], [4, 9])
        for bad in ({"step": 0}, {"step": -1}, {"step": True}):
            self.assertEqual(kb.balance(two_foods(protein_options=bad))["status"], "invalid")

    def test_rounding_keeps_what_the_exact_amounts_keep(self):
        # 5 g of egg is a tenth of an egg: rounded to whole eggs, it's one egg, not none, and
        # the protein and fat move to keep 2:1
        egg = {"fat": 10, "protein": 13, "carbs": 0, "fiber": 0, "kcal": 142}
        data = two_foods(protein=30, fat=60.8, step=1)
        data["ingredients"].append({"name": "Egg", "per100": egg, "amount": 5, "step": 50})
        meal = kb.Meal(data)
        everything = {0, 1, 2}
        self.assertEqual(kb.round_to_steps(meal, [30, 60.8, 5], everything, meal.tolerance)[2], 50)
        # none when the exact amounts have none, or when its limits allow less than one egg
        self.assertEqual(kb.round_to_steps(meal, [30, 61.3, 0], everything, meal.tolerance)[2], 0)
        data["ingredients"][2]["max"] = 30
        self.assertEqual(kb.round_to_steps(kb.Meal(data), [30, 60.8, 5], everything, meal.tolerance)[2], 0)

    def test_ratio_range(self):
        meal = kb.Meal(two_foods())
        self.assertEqual(kb.ratio_range(meal), (0.0, math.inf))
        meal = kb.Meal(two_foods(protein_options={"locked": True}, fat_options={"min": 5, "max": 30}))
        lowest, highest = kb.ratio_range(meal)
        self.assertAlmostEqual(lowest, 0.5)
        self.assertAlmostEqual(highest, 3.0)

    def test_net_and_total_carbs(self):
        food = {"fat": 10, "protein": 5, "carbs": 10, "fiber": 4}
        net = kb.Meal({"ingredients": [{"per100": food, "amount": 1}], "goals": {"ratio": 1}})
        total = kb.Meal({"ingredients": [{"per100": food, "amount": 1}], "goals": {"ratio": 1, "netCarbs": False}})
        self.assertAlmostEqual(net.den[0], 0.11)
        self.assertAlmostEqual(total.den[0], 0.15)
        self.assertAlmostEqual(net.values["kcal"][0], 1.5)   # 9-4-4 estimate when kcal is missing

    def test_invalid_meals(self):
        cases = {
            "no-ingredients": {"ingredients": [], "goals": {"ratio": 3}},
            "bad-value": two_foods(protein=-1),
        }
        for code, meal in cases.items():
            result = kb.balance(meal)
            self.assertEqual((result["status"], result["problem"]["code"]), ("invalid", code))
        for meal in (two_foods(ratio=0), two_foods(protein_options={"max": 5, "min": 6}),
                     two_foods(protein_options={"like": 2}), two_foods(protein_options={"like": True}),
                     two_foods(limits={"kcal": [300, 200]}),
                     two_foods(limits={"sugar": [0, 5]}), two_foods(step=0)):
            self.assertEqual(kb.balance(meal)["status"], "invalid", meal)

    def test_suggestions_meet_goals(self):
        for case in json.loads(make_meal_vectors.OUT.read_text(encoding="utf-8"))["cases"]:
            if case["expected"]["status"] == "invalid":
                continue
            meal = kb.Meal(case["meal"])
            for suggestion in case["expected"]["suggestions"]:
                tolerance = suggestion["tolerance"] if suggestion["rounded"] else 1e-6
                self.assertTrue(meal.meets_goals(suggestion["amounts"], tolerance), case["name"])
                for i, amount in enumerate(suggestion["amounts"]):
                    if meal.locked[i]:
                        self.assertEqual(amount, meal.amount[i])
                    if suggestion["rounded"] and i in suggestion["changed"]:
                        self.assertAlmostEqual(amount / meal.steps[i], round(amount / meal.steps[i]))


class VectorTests(unittest.TestCase):
    def test_shared_meals_are_up_to_date(self):
        """test_vectors/meals.json matches keto_balance; if not, rerun make_meal_vectors.py."""
        saved = json.loads(make_meal_vectors.OUT.read_text(encoding="utf-8"))
        self.assertEqual(len(saved["cases"]), len(make_meal_vectors.CASES))
        for case in saved["cases"]:
            self.assertClose(kb.balance(case["meal"]), case["expected"], case["name"])

    def assertClose(self, actual, expected, where):
        if isinstance(expected, dict):
            self.assertEqual(sorted(actual), sorted(expected), where)
            for key in expected:
                self.assertClose(actual[key], expected[key], f"{where}.{key}")
        elif isinstance(expected, list):
            self.assertEqual(len(actual), len(expected), where)
            for i, (a, e) in enumerate(zip(actual, expected)):
                self.assertClose(a, e, f"{where}[{i}]")
        elif isinstance(expected, float) and not isinstance(actual, bool):
            self.assertAlmostEqual(actual, expected, places=4, msg=where)
        else:
            self.assertEqual(actual, expected, where)


if __name__ == "__main__":
    unittest.main()
