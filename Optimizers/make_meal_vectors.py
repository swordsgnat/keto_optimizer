"""
Write test_vectors/meals.json: test meals with the results keto_balance.py gives for them.
The web app's TypeScript port of Balance must give the same results.

After changing keto_balance.py, run this from the repository root and review the diff:
    .venv/Scripts/python Optimizers/make_meal_vectors.py
"""

import json
from pathlib import Path

import keto_balance as kb

OUT = Path(__file__).resolve().parent.parent / "test_vectors" / "meals.json"

# Values per 100 g from USDA SR Legacy (fdcId)
EGGS = {"fat": 9.51, "protein": 12.6, "carbs": 0.72, "fiber": 0, "kcal": 143}        # 171287
BACON = {"fat": 35.1, "protein": 33.9, "carbs": 1.7, "fiber": 0, "kcal": 468}        # 168322, pan-fried
BUTTER = {"fat": 81.1, "protein": 0.85, "carbs": 0.06, "fiber": 0, "kcal": 717}      # 173410
CREAM = {"fat": 36.1, "protein": 2.84, "carbs": 2.84, "fiber": 0, "kcal": 340}       # 170859, heavy whipping
CHICKEN = {"fat": 3.57, "protein": 31, "carbs": 0, "fiber": 0, "kcal": 165}          # 171477, roasted breast
BROCCOLI = {"fat": 0.37, "protein": 2.82, "carbs": 6.64, "fiber": 2.6, "kcal": 34}   # 170379
OLIVE_OIL = {"fat": 100, "protein": 0, "carbs": 0, "fiber": 0, "kcal": 884}          # 171413
SALMON = {"fat": 13.4, "protein": 20.4, "carbs": 0, "fiber": 0, "kcal": 208}         # 175167, farmed, raw
ASPARAGUS = {"fat": 0.12, "protein": 2.2, "carbs": 3.88, "fiber": 2.1, "kcal": 20}   # 168389
AVOCADO = {"fat": 14.7, "protein": 2, "carbs": 8.53, "fiber": 6.7, "kcal": 160}      # 171705
SPINACH = {"fat": 0.39, "protein": 2.86, "carbs": 3.63, "fiber": 2.2, "kcal": 23}    # 168462
CHEDDAR = {"fat": 33.3, "protein": 22.9, "carbs": 3.37, "fiber": 0, "kcal": 403}     # 173414
# From USDA branded labels (fdcId): per 100 ml for the cream, per 100 g for the sour cream
LABEL_CREAM = {"fat": 33.3, "protein": 2.84, "carbs": 6.67, "fiber": 0, "kcal": 333}      # 2621971
LABEL_SOUR_CREAM = {"fat": 16.7, "protein": 3.33, "carbs": 6.67, "fiber": 0, "kcal": 200}  # 2553778


def item(name, per100, amount, **options):
    return {"name": name, "per100": per100, "amount": amount, **options}


def chicken_dinner(**chicken):
    return [item("Chicken", CHICKEN, 100, **chicken), item("Broccoli", BROCCOLI, 100), item("Butter", BUTTER, 10)]


CASES = [
    ("breakfast to 2:1", "Eggs, bacon and butter below the target: the usual case. Every amount stays "
     "between half and double, which takes changing all three.",
     {"ingredients": [item("Eggs", EGGS, 100), item("Bacon", BACON, 30), item("Butter", BUTTER, 10)],
      "goals": {"ratio": 2}, "step": 1}),
    ("breakfast to 2:1, any amounts", "Without the amount and calorie ranges: fewest changes adds butter "
     "alone (3.5 times as much), spread shares the change.",
     {"ingredients": [item("Eggs", EGGS, 100), item("Bacon", BACON, 30), item("Butter", BUTTER, 10)],
      "goals": {"ratio": 2}, "step": 1, "calorieRange": False, "amountRange": False}),
    ("breakfast in kitchen measures", "For cooking without a scale: whole eggs (50 g), strips of bacon (8 g) "
     "and half tablespoons of butter (7.1 g), each its own step.",
     {"ingredients": [item("Eggs", EGGS, 100, step=50), item("Bacon", BACON, 32, step=8),
                      item("Butter", BUTTER, 14.2, step=7.1)],
      "goals": {"ratio": 2}, "step": 1}),
    ("breakfast with whole eggs", "Only the eggs have their own step; the rest is rounded to the gram.",
     {"ingredients": [item("Eggs", EGGS, 100, step=50), item("Bacon", BACON, 30), item("Butter", BUTTER, 10)],
      "goals": {"ratio": 2}, "step": 1}),
    ("eggs and cream far from 2:1, in kitchen measures", "Half tablespoons of cream (in ml) and sour cream, "
     "whole eggs and quarter cups of spinach. At 1:1, fewest changes cuts the eggs to 28 g; rounding keeps "
     "one egg rather than none, and moves everything to stay within 0.05 of the target.",
     {"ingredients": [item("Heavy cream", LABEL_CREAM, 15, step=7.3934),
                      item("Sour cream", LABEL_SOUR_CREAM, 30, step=7.5), item("Eggs", EGGS, 100, step=50),
                      item("Spinach", SPINACH, 60, step=7.5)],
      "goals": {"ratio": 2}, "step": 1}),
    ("dinner to 3:1", "Far below the target. Calories may rise by half at most, so the chicken is cut; "
     "amounts can't all stay between half and double.",
     {"ingredients": chicken_dinner(), "goals": {"ratio": 3}, "step": 1}),
    ("dinner to 3:1, calories free", "Without the calorie range, fewest changes adds a lot of butter "
     "(over four times the calories).",
     {"ingredients": chicken_dinner(), "goals": {"ratio": 3}, "step": 1, "calorieRange": False}),
    ("dinner to 3:1, chicken liked", "A liked food is cheaper to add and dearer to cut, so more chicken stays.",
     {"ingredients": chicken_dinner(like=1), "goals": {"ratio": 3}, "step": 1}),
    ("dinner to 3:1, chicken locked", "A locked food never changes, and with the chicken locked, 3:1 "
     "needs more calories than the meal's range allows.",
     {"ingredients": chicken_dinner(locked=True), "goals": {"ratio": 3}, "step": 1}),
    ("dinner to 3:1, exact amounts", "Without a scale step, amounts are exact and the ratio is met exactly.",
     {"ingredients": chicken_dinner(), "goals": {"ratio": 3}}),
    ("salmon to 2.5:1 with a kcal range", "Salmon locked, olive oil to add, calories kept in a range.",
     {"ingredients": [item("Salmon", SALMON, 150, locked=True), item("Asparagus", ASPARAGUS, 100),
                      item("Olive oil", OLIVE_OIL, 0)],
      "goals": {"ratio": 2.5, "limits": {"kcal": [500, 900]}}, "step": 1}),
    ("avocado salad, total carbs", "Carbs counted in total, fiber included.",
     {"ingredients": [item("Avocado", AVOCADO, 100), item("Spinach", SPINACH, 60), item("Cheddar", CHEDDAR, 28)],
      "goals": {"ratio": 1.5, "netCarbs": False}, "step": 1}),
    ("avocado salad, net carbs", "The same salad with net carbs (total minus fiber), the default.",
     {"ingredients": [item("Avocado", AVOCADO, 100), item("Spinach", SPINACH, 60), item("Cheddar", CHEDDAR, 28)],
      "goals": {"ratio": 1.5}, "step": 1}),
    ("the same food twice", "Two brands with the same values: cutting either costs the same, and fewest "
     "changes keeps the first (amounts may go below half).",
     {"ingredients": [item("Eggs", EGGS, 75), item("Eggs, another brand", EGGS, 75),
                      item("Butter", BUTTER, 10, locked=True)],
      "goals": {"ratio": 1.5}, "step": 1, "amountRange": False}),
    ("eggs with butter to add", "Butter starts at 0 g, so it has no amount range; the calorie range "
     "keeps fewest changes from adding butter alone.",
     {"ingredients": [item("Eggs", EGGS, 100), item("Butter", BUTTER, 0)], "goals": {"ratio": 2}, "step": 1}),
    ("butter over its limit", "Butter's current amount is above the most allowed, so it must change.",
     {"ingredients": [item("Eggs", EGGS, 100), item("Butter", BUTTER, 30, max=20), item("Cream", CREAM, 30)],
      "goals": {"ratio": 1.5}, "step": 1}),
    ("already balanced", "Within the tolerance already: nothing to suggest.",
     {"ingredients": [item("Eggs", EGGS, 100), item("Butter", BUTTER, 13.1)], "goals": {"ratio": 1.5}, "step": 1}),
    ("no fat source", "No ingredient is fatty enough for 3:1.",
     {"ingredients": [item("Chicken", CHICKEN, 100), item("Broccoli", BROCCOLI, 100)],
      "goals": {"ratio": 3}, "step": 1}),
    ("too fatty", "Even the leanest ingredient is above 2:1.",
     {"ingredients": [item("Butter", BUTTER, 20), item("Cream", CREAM, 50), item("Olive oil", OLIVE_OIL, 5)],
      "goals": {"ratio": 2}, "step": 1}),
    ("calorie cap too low", "3:1 with the chicken locked needs more calories than allowed.",
     {"ingredients": [item("Chicken", CHICKEN, 100, locked=True), item("Butter", BUTTER, 10)],
      "goals": {"ratio": 3, "limits": {"kcal": [None, 500]}}, "step": 1}),
    ("negative amount", "Invalid input is reported, not solved.",
     {"ingredients": [item("Butter", BUTTER, -5)], "goals": {"ratio": 3}}),
]


def build():
    return {
        "about": ("Test meals for the Balance feature, with the results of Optimizers/keto_balance.py "
                  "(regenerate with Optimizers/make_meal_vectors.py). Rounded amounts must match exactly; "
                  "exact amounts, ratios and totals to within 1e-4."),
        "cases": [{"name": name, "about": about, "meal": meal, "expected": kb.balance(meal)}
                  for name, about, meal in CASES],
    }


def main():
    OUT.write_text(json.dumps(build(), indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {len(CASES)} meals to {OUT}")


if __name__ == "__main__":
    main()
