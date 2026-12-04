"""
Random meals made from real foods, with keto_balance.py's results, for checking the web
app's TypeScript port (app/src/ketoBalance.ts) far beyond the shared test meals.

Run from the repository root (needs the food data built by Food_Data/food_data.py):
    .venv/Scripts/python Optimizers/make_random_meals.py 5000 | node app/scripts/checkParity.mjs

Arguments: how many meals (default 2000) and a random seed (default 1). The meals, as JSON
in the format of test_vectors/meals.json, go to standard output; a summary goes to stderr.
"""

import json
import random
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import keto_balance as kb  # noqa: E402

GENERIC = Path(__file__).resolve().parent.parent / "app" / "public" / "data" / "generic.json"


def random_meals(count, seed):
    rng = random.Random(seed)
    # generic.json rows: [id, name, source, kcal, fat, protein, carbs, fiber, portions]
    foods = [f for f in json.loads(GENERIC.read_text(encoding="utf-8"))["foods"] if None not in f[3:7]]
    fatty = [f for f in foods if f[4] >= 30]   # butter, oils, cream, nuts...

    def ingredient(food):
        item = {"name": food[1][:40],
                "per100": {"fat": food[4], "protein": food[5], "carbs": food[6], "fiber": food[7], "kcal": food[3]},
                "amount": rng.choice([rng.randint(1, 300), round(rng.uniform(1, 300), 1)])}
        roll = rng.random()
        if roll < 0.12:
            item["locked"] = True
        elif roll < 0.25:
            item["like"] = rng.choice([-1, 1])
        if rng.random() < 0.1:
            item["max"] = rng.randint(10, 250)
        if rng.random() < 0.08:
            item["min"] = rng.randint(0, 40)
        if rng.random() < 0.15:   # a kitchen measure: a spoon, a cup, a whole egg...
            item["step"] = rng.choice([1.23, 2.5, 7.39, 14.79, 59.15, 50, round(rng.uniform(0.2, 120), 2)])
        return item

    for number in range(count):
        chosen = [rng.choice(foods) for _ in range(rng.randint(1, 6))]
        if rng.random() < 0.7:   # most keto meals have a fat source
            chosen[rng.randrange(len(chosen))] = rng.choice(fatty)
        meal = {"ingredients": [ingredient(food) for food in chosen],
                "goals": {"ratio": rng.choice([0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, round(rng.uniform(0.3, 5), 3)])},
                "step": rng.choice([1, 1, 1, 1, 0.5, 5, None])}
        if rng.random() < 0.3:
            meal["goals"]["netCarbs"] = False
        if rng.random() < 0.25:
            low = rng.choice([None, rng.randint(0, 50)])
            meal["goals"]["limits"] = {rng.choice(kb.LIMITS): [low, rng.choice([None, (low or 0) + rng.randint(5, 900)])]}
        if rng.random() < 0.15:
            meal["tolerance"] = rng.choice([0.01, 0.1, 0.2])
        if rng.random() < 0.2:
            meal["calorieRange"] = rng.choice([False, 0.1, 0.25, 1, round(rng.uniform(0, 2), 2)])
        if rng.random() < 0.2:
            meal["amountRange"] = rng.choice([False, 1, 1.5, 3, round(rng.uniform(1, 5), 2)])
        yield {"name": f"random meal {number} (seed {seed})", "meal": meal, "expected": kb.balance(meal)}


def main(argv=None):
    args = sys.argv[1:] if argv is None else argv
    count, seed = (int(args[0]) if args else 2000), (int(args[1]) if len(args) > 1 else 1)
    start = time.time()
    cases = list(random_meals(count, seed))
    statuses = {}
    for case in cases:
        statuses[case["expected"]["status"]] = statuses.get(case["expected"]["status"], 0) + 1
    json.dump({"cases": cases}, sys.stdout)
    print(f"{count} random meals balanced in {time.time() - start:.1f} s: {statuses}", file=sys.stderr)


if __name__ == "__main__":
    main()
