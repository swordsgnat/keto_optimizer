# Keto Optimizer

Tools for planning ketogenic meals:

- **A meal optimizer** that works out how many grams of each ingredient a meal needs to reach a target ketogenic ratio (grams of fat to grams of protein plus carbohydrates), while also meeting any limits you set on calories, protein, carbohydrates and volume.
- **A food-data pipeline** that turns USDA FoodData Central downloads into small SQLite databases of protein, carbohydrates, fat and calories per gram of food.

The goal is to grow these into a free app that runs in any web browser, on phones and computers: scan the barcodes on food packages to build a meal, then let the optimizer adjust the amounts as little as possible to reach your target ratio.

> **Not medical advice.** This project is for general information only. Talk to a doctor or registered dietitian before starting a ketogenic diet, especially for a medical condition.

## Authors

Written and owned by Tanner Lindsay and Nathaniel Cope.

## What's in this repository

| Path | Purpose |
|---|---|
| `Optimizers/keto_calculator_2p1.py` | The current optimizer (version 2.1). Describes foods, ingredients and meals, and solves for ingredient amounts with [CVXOPT](https://cvxopt.org/). Run it directly to optimize an example meal. |
| `Optimizers/keto_calculator.py`, `Optimizers/keto_calculator_2p0.py` | Version 2.0, the first version based on optimization. |
| `Optimizers/keto_calculator_python.py` | Version 1.1, an earlier version that solved the meal as a system of equations. |
| `Food_Data/FoodDataManipulator.py` | Converts a FoodData Central JSON download into a SQLite database. |
| `Food_Data/FoodDataManipulatorCharlieFoundation.py` | Does the same for a CSV food table from the Charlie Foundation. |

## Requirements

- Python 3
- CVXOPT, for the optimizer: `pip install cvxopt`

The food-data scripts use only Python's standard library.

## Building the food databases

The raw data isn't stored here because it's several gigabytes. Download the JSON version of each dataset from [FoodData Central](https://fdc.nal.usda.gov/) and put it in the matching folder:

| Dataset | Folder | `database_name` |
|---|---|---|
| Foundation Foods | `Food_Data/Foundation_Foods/` | `FoundationFoods` |
| SR Legacy | `Food_Data/SR_Legacy/` | `SRLegacyFoods` |
| FNDDS (survey foods) | `Food_Data/FNDDS/` | `SurveyFoods` |
| Branded Foods | `Food_Data/Branded/` | `BrandedFoods` |

Then, at the bottom of `Food_Data/FoodDataManipulator.py`, set `filepath` to the downloaded file, `database_name` to the value in the table above (it must match the top-level key in the JSON file, and also becomes the table name), and `sql_file_name` to the name of the database to create. Run:

```
python Food_Data/FoodDataManipulator.py
```

The database is written to `Food_Data/SQL/`, with one row per food: its description and publication date, grams of protein, carbohydrates and fat per gram of food, and kilocalories per gram.

The Branded Foods download is over 3 GB, and the script reads it into memory all at once, so it needs a lot of RAM.

The Charlie Foundation script expects `Food_Data/Charlie Foundation/table_cf.csv`, with one header row and then columns for food name, protein, fat, carbohydrates, fiber and calories, all per 100 g. That table isn't included in this repository.

## Known limitations

- Some Branded Foods products (about 12% in a sample) are measured in millilitres, and FoodData Central gives their nutrients per 100 ml rather than per 100 g. The pipeline currently treats every value as per 100 g, so for these products (mostly drinks, creams, oils and dressings) the stored values are really per millilitre.

## Plans

The next version will be a web app that works on phones and computers:

- Build a meal by scanning product barcodes, searching for foods, or typing in values from a nutrition label.
- Balance the meal: change the amounts as little as possible to reach the target ratio, choosing from a few suggested adjustments.
- Optional goals for calories, protein and carbohydrates (net or total), kept out of the way until needed.
- Works offline, with meals saved only on your own device.

## Data sources

- U.S. Department of Agriculture, Agricultural Research Service. FoodData Central. <https://fdc.nal.usda.gov/> (public domain)
- The Charlie Foundation's food table (not included)

## License

The code is released under the [MIT License](LICENSE).
