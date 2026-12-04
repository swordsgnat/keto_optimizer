# Keto Optimizer

Tools for planning ketogenic meals:

- **A meal optimizer** that works out how many grams of each ingredient a meal needs to reach a target ketogenic ratio (grams of fat to grams of protein plus carbohydrates), while also meeting any limits you set on calories, protein, carbohydrates and volume.
- **A food-data pipeline** that turns USDA FoodData Central downloads into compact files for the web app: about 415,000 branded products you can look up by barcode, and about 13,600 everyday foods without barcodes.

The goal is to grow these into a free app that runs in any web browser, on phones and computers: scan the barcodes on food packages to build a meal, then let the optimizer adjust the amounts as little as possible to reach your target ratio.

> **Not medical advice.** This project is for general information only. Talk to a doctor or registered dietitian before starting a ketogenic diet, especially for a medical condition.

## Authors

Written and owned by Tanner Lindsay and Nathaniel Cope.

## What's in this repository

| Path | Purpose |
|---|---|
| `Food_Data/food_data.py` | Builds the web app's food data from the USDA downloads. |
| `Food_Data/lookup_barcode.py` | Looks up barcodes in the built data the way the app will, to check products against their packages. |
| `Food_Data/scan_barcodes.py`, `Food_Data/scan_barcodes.html` | The same check with a phone's camera (or the computer's webcam) instead of typed digits, recording whether each product matches its package. |
| `Food_Data/test_food_data.py`, `Food_Data/test_scan_barcodes.py` | Tests for the scripts above. |
| `test_vectors/barcodes.json` | Barcode cases that the data pipeline and the web app must both handle identically. |
| `Optimizers/keto_balance.py` | The web app's Balance feature in Python, the reference for the app's TypeScript version: changes a meal's amounts as little as possible to reach a target ratio, solved with [HiGHS](https://highs.dev/). |
| `Optimizers/make_meal_vectors.py`, `test_vectors/meals.json` | Test meals and the results the web app must reproduce. |
| `Optimizers/test_keto_balance.py` | Tests for `keto_balance.py`. |
| `Optimizers/test_against_2p1.py` | Checks `keto_balance.py` against the 2.1 optimizer, where the two should agree (skipped without CVXOPT). |
| `app/` | The web app (in progress), in TypeScript. |
| `app/src/ketoBalance.ts`, `app/src/ketoBalance.test.ts` | The Balance feature in TypeScript, solved with HiGHS compiled to WebAssembly, and its tests, which include the shared test meals. |
| `Optimizers/make_random_meals.py`, `app/scripts/checkParity.mjs` | Check the TypeScript Balance against the Python reference on thousands of random meals. |
| `app/src/ui/` | The meal builder's screen, in React: ingredients, ratio gauge, Balance and its suggestions, goals, and adding ingredients. |
| `app/src/meal.ts`, `sources.ts`, `explain.ts`, `labelEntry.ts`, `myProducts.ts`, `savedMeals.ts`, `compare.ts`, `preciseMatch.ts`, `household.ts`, `settings.ts`, `format.ts` | The meal builder's logic, kept apart from the screen: the meal and its changes, ingredients from each source, Balance's results in plain language, values typed from a label, products corrected to match a package, saved meals, USDA's values next to Open Food Facts', lab values for zeros on a label, amounts in household measures (and the kitchen measures Balance can round to), and settings kept for the device. |
| `app/src/barcodes.ts`, `foodData.ts`, `openFoodFacts.ts`, `nutrition.ts` | Barcode handling and food-data lookup, as in the Python scripts, and the Open Food Facts fallback. |
| `app/src/balanceWorker.ts`, `balanceClient.ts` | Run Balance in a Web Worker, so solving never freezes the screen. |
| `app/src/scanner.ts` | Camera scanning: the browser's own barcode reader where it has one, or zxing-cpp in WebAssembly, bundled with the app. |
| `app/sw/sw.js`, `app/scripts/serviceWorkerPlugin.ts`, `app/src/serviceWorker.ts`, `app/src/offlineProducts.ts` | The service worker, which keeps the app and its food data on the device so that it can be installed and works offline; the build step that lists the app's files in it; the page's side, which starts it and offers new versions; and downloading every product for offline use. |
| `app/scripts/browserCheck.mjs`, `app/scripts/cdp.mjs` | An end-to-end check of the meal builder in headless Edge, with a screenshot of each step, an accessibility check of each main screen (axe-core), and checks of keyboard use. |
| `app/scripts/offlineCheck.mjs` | Checks in headless Edge that the browser can install the built app, that it switches to new versions, that it opens and works with the network off, and that downloading all products makes any barcode work offline. |
| `Optimizers/keto_calculator_2p1.py` | The previous optimizer (version 2.1). Describes foods, ingredients and meals, and solves for ingredient amounts with [CVXOPT](https://cvxopt.org/). Run it directly to optimize an example meal. |
| `Optimizers/keto_calculator.py`, `Optimizers/keto_calculator_2p0.py` | Version 2.0, the first version based on optimization. |
| `Optimizers/keto_calculator_python.py` | Version 1.1, an earlier version that solved the meal as a system of equations. |
| `Food_Data/FoodDataManipulator.py` | Older export of a FoodData Central download to a SQLite database. |
| `Food_Data/FoodDataManipulatorCharlieFoundation.py` | Older export of a Charlie Foundation food table (CSV) to SQLite. |

## Requirements

- Python 3
- highspy, for `keto_balance.py`, and CVXOPT, for the 2.1 optimizer: `pip install -r requirements.txt`, ideally in a virtual environment. CVXOPT has no release for Python 3.15 yet, so use Python 3.14 or earlier to run the 2.1 optimizer (on Windows: `py install 3.14`, then `py -V:3.14 -m venv .venv`).

The food-data scripts use only Python's standard library. `scan_barcodes.py` also uses openssl, which comes with Git for Windows, to make a certificate for phones.

The web app needs [Node.js](https://nodejs.org/) (the current LTS release); run `npm install` in `app/` once.

## Balancing a meal

`keto_balance.balance(meal)` takes a meal (ingredients with their values per 100 g, current amounts and optional limits, plus the target ratio) and suggests new amounts, measuring "as little change as possible" as the smallest sum of squared changes in grams. That spreads the change over the ingredients according to how much each one moves the ratio; a plain sum of changes would instead remove whichever single ingredient works best, often all of the meal's protein. It offers up to three suggestions:

- **Fewest changes:** as few ingredients as possible change (up to three).
- **Spread it out:** every unlocked ingredient may change.
- **Favor what I like:** liked ingredients are cheaper to add and dearer to cut; disliked ones the opposite.

Every suggestion keeps the meal's calories within 50% of what they were (unless the meal has its own calorie limits, which replace that range), so that no suggestion turns a 270 kcal dinner into 1,200 kcal of butter. It also keeps each amount between half and double what it was, when the goal can be reached that way; an ingredient at 0 g isn't held to that. When the calories can't be kept within the range, there's no suggestion, and the explanation says how many calories the goal needs. Both rules can be turned off (`"calorieRange": false`, `"amountRange": false`).

If the meal gives the kitchen scale's step (the app uses 1 g), amounts are then rounded to it while keeping the ratio within ±0.05 (or ±0.1, then ±0.2, when that's impossible). An ingredient can have its own step instead, such as one egg (50 g) or half a tablespoon, for cooking without a scale; rounding never takes an ingredient to 0 when the exact amounts keep some of it (28 g of egg becomes one egg, not none). When no amounts work, it says why: no ingredient is fatty (or lean) enough, a lock or limit is in the way, or a calorie or nutrient limit (or the calorie range) conflicts with the ratio, with the closest value possible. The docstring at the top of the file describes the meal format, and `test_vectors/meals.json` has examples.

Its tests include a check against the 2.1 optimizer, which was written separately and uses a different solver: the two must find the same amount when only one ingredient can change, and agree on which meals can reach their ratio at all. To run the tests and rebuild the shared test meals:

```
.venv/Scripts/python -m unittest discover -s Optimizers
.venv/Scripts/python Optimizers/make_meal_vectors.py
```

The web app's version, `app/src/ketoBalance.ts`, follows the Python one function by function and must give the same results. It is tested on the shared test meals, and can be checked on any number of random meals made from real foods (this needs the food data built; see below):

```
cd app
npm test
cd ..
.venv/Scripts/python Optimizers/make_random_meals.py 5000 | node app/scripts/checkParity.mjs
```

## Running the web app

The meal builder works in a browser: add ingredients by scanning barcodes with the camera or typing their digits, by searching foods without a barcode, or by typing the values from a label; watch the meal's ratio against the goal (amounts also show a household measure, such as "≈ 3 tbsp" or "≈ 2 large", where the food's data gives a plain one); and press Balance for up to three suggested sets of amounts, or a plain explanation of why the goal can't be reached. Each ingredient can be kept as it is, preferred more or less, or limited, and the whole meal can have limits for calories, protein, carbs and fat, which Balance meets as well. For cooking without a scale, Goals can set Balance to round to kitchen measures instead of whole grams: ¼ tsp, ½ tbsp or ¼ cup (by the amount), and whole eggs, slices or other pieces (halves of big ones, such as a steak); foods without such measures are still rounded to the gram. This setting belongs to the device, so opening a saved meal doesn't change it. When a product's label data doesn't match the package, "Edit to match my package" saves the user's values on the device, and the barcode finds them next time. Labels from outside the US and Canada mostly list fiber apart from carbohydrate; the app counts carbs as US labels do, with the fiber in them, so it adds the fiber for Open Food Facts products whose barcodes are from elsewhere, and for labels typed in that way (the label form asks how the label lists fiber). Barcodes that USDA doesn't have are looked up on Open Food Facts at once (the privacy note says so); products USDA does have can be compared with Open Food Facts' entry, which points out values that would print differently on a label, and either set of values used. When a product is used well beyond its serving and its label shows zeros, which can hide real amounts, the user can pick the same kind of food from USDA's lab-measured foods to fill them in. The meal is kept on the device between visits, and meals can be saved by name and opened again. Saved meals can be put together in a day plan, which shows each meal's ratio and whether it's on its goal, and the whole day's totals. Balance still works on one meal at a time: the day's fat, protein and carbs are the meals' added up, so meals at 2:1 make a day at 2:1.

Build the food data first (see below), then, in `app/`:

```
npm install                       # once
npm run dev                       # while developing: http://localhost:5173
npm run dev:phone                 # the same over https on the local network, for a phone's camera
npm run build && npm run preview  # the built app: http://localhost:4173
```

With the built app being served, `node app/scripts/browserCheck.mjs http://localhost:4173/ <output folder>` runs through the main uses in headless Edge and saves a screenshot of each step (it answers Open Food Facts requests itself, so nothing is sent; add `--off` to include a real Open Food Facts lookup). It also checks each main screen with [axe-core](https://github.com/dequelabs/axe-core) against WCAG 2.2 levels A and AA and axe's best practices, in light and dark colors (what axe found goes to `accessibility.json` in the output folder), and checks with the keyboard that the focus goes on to the next step when what had it closes or goes away. Automated checks find only some accessibility problems; testing with screen readers and with people is still to come.

The built app can be installed from the browser ("Install app", or "Add to Home Screen" on a phone) and works offline. The first visit keeps the app and the foods without barcodes on the device (about 7 MB). Branded products are split into 1,000 files of about 55 KB each, and each file is kept once a barcode in it has been looked up, so products looked up before are found offline. Looking up a new barcode, or anything on Open Food Facts, needs a connection; offline, the app says so and offers to enter the product from its label. For shopping without signal, Goals has "Offline use": "Download all products" keeps every barcode file on the device (55 MB; only when asked), with a way to stop, update to newer data, or remove them again. Only the built app has the service worker that does this, not `npm run dev`. `node app/scripts/offlineCheck.mjs <output folder>` checks that the browser can install it, that it switches to new versions, that it works with the network off, and that after downloading all products a barcode never looked up is found offline (it serves `app/dist` itself).

New versions: the app looks for one when it opens and whenever it's shown again. If the page in use is older than the new version (an installed app can stay open for days), it says "A new version of Keto Balance is ready" with a Reload button; the meal is kept. If the page already is the new version, which is usual when it was opened online after an update, it switches without asking.

## Building the app's food data

The USDA data isn't stored here because it's several gigabytes. From [FoodData Central](https://fdc.nal.usda.gov/), download the **JSON** version of each dataset (a `.zip`; there's no need to unzip it) into its folder:

| Dataset | Folder | Release used so far |
|---|---|---|
| Branded Foods | `Food_Data/Branded/` | October 2026 |
| Foundation Foods | `Food_Data/Foundation_Foods/` | October 2026 |
| SR Legacy | `Food_Data/SR_Legacy/` | April 2018 (its final release) |
| FNDDS (survey foods) | `Food_Data/FNDDS/` | October 2024 |

Then run:

```
python Food_Data/food_data.py
```

It takes about half a minute, uses the newest download in each folder, writes about 57 MB to `app/public/data/`, and prints a report of what it kept, repaired and skipped:

- `meta.json`: the dataset releases, field lists and counts, and the barcode files' total size.
- `generic.json`: foods without barcodes (SR Legacy, Foundation Foods and FNDDS), with household portions such as "1 cup".
- `barcodes/000.json` to `barcodes/999.json`: branded products keyed by their 14-digit barcode, split by three of its digits so the app downloads only one small file per scan.

Values are per 100 g, except branded products measured in millilitres, which USDA gives per 100 ml; each product records which. Products with invalid barcodes, missing values that can't be worked out, or impossible values (such as more than 100 g of nutrients in 100 g of food) are left out. A missing macro is filled in as 0 only when the calories already account for everything else, such as an oil that lists only its fat. New Zealand products (about 1,100) give carbohydrate without fiber, as New Zealand labels do, so the build adds their fiber back: carbs then mean total carbs, as on US labels. Each of them records that its label lists fiber apart, so that the app shows the label's own carbohydrate when the product is edited.

To check a product against its package:

```
python Food_Data/lookup_barcode.py 036000291452
```

Or scan the products with a phone:

```
python Food_Data/scan_barcodes.py
```

It prints two addresses. On a phone on the same Wi-Fi, open the `https://` one. Phones allow the camera only on secure pages, so the first run makes a certificate for the computer; the phone hasn't seen it before and warns about it, so continue to the page anyway. If Windows asks whether Python may accept connections, allow it. On the computer itself, `http://localhost:8000` uses its webcam. Scan a product, compare the page with the package's label, and tap whether it matches; each lookup and answer is saved in `Food_Data/scans/scans.jsonl` (not committed). Android phones read barcodes with Chrome's built-in reader; other browsers, including on iPhones, load [zxing-cpp](https://github.com/zxing-cpp/zxing-cpp) through the [barcode-detector](https://github.com/Sec-ant/barcode-detector) package from jsDelivr.

To run the tests:

```
python -m unittest discover -s Food_Data
```

### Older SQLite export

`Food_Data/FoodDataManipulator.py` saves one dataset to a SQLite database in `Food_Data/SQL/`. At the bottom of the script, set `filepath` to an unzipped JSON download, `database_name` to the file's top-level key (`BrandedFoods`, `FoundationFoods`, `SRLegacyFoods` or `SurveyFoods`; it also becomes the table name) and `sql_file_name`, then run `python Food_Data/FoodDataManipulator.py`. It reads the whole file into memory, so Branded Foods needs a lot of RAM. The Charlie Foundation script expects `Food_Data/Charlie Foundation/table_cf.csv`, with one header row and then columns for food name, protein, fat, carbohydrates, fiber and calories, all per 100 g; that table isn't included in this repository.

## Known limitations

- About 5% of branded products are left out because of invalid barcodes or missing or impossible values; the build report lists the reasons.
- Branded data comes from manufacturers' labels, so per-serving values can differ slightly from the package where the label rounds.
- Labels change, and USDA's copy can be years old or simply wrong; each product records the year its data was last updated. In a check of 25 kitchen products against their packages, USDA had 19, and 3 of those didn't match: two old labels, and a 2026 record whose values were for a larger serving than the one it lists.
- Labels show anything under 0.5 g per serving as 0 g, so a product with a tiny serving (such as lemon juice by the teaspoon) can list zeros for amounts that add up in larger portions. For about 3,800 products of common foods (heavy cream, eggs, bacon, butter, mayonnaise, lemon and lime juice, mustard and cooking spray), the build replaces those zeros with USDA's lab-measured values for the same food, as long as they agree with the label; each such product records where the values came from. Other products keep their label zeros, and the app offers to fill them in from a lab-measured food the user picks, under the same rule.
- New Zealand products that don't list fiber (757) keep the label's carbohydrate, which leaves fiber out: their net carbs are right, but their total carbs are low.
- The older SQLite export treats every value as per 100 g, so for products measured in millilitres (about 13% of branded foods) its values are really per millilitre.

## Plans

The web app runs in a browser, scans barcodes with the camera, saves meals and plans a day with them, and can be installed and used offline (see "Running the web app"). Still to come:

- Polish, testing with screen readers and with users, and a public release.

## Data sources

- U.S. Department of Agriculture, Agricultural Research Service. FoodData Central. <https://fdc.nal.usda.gov/> (public domain)
- Open Food Facts, <https://world.openfoodfacts.org/>, for products USDA doesn't have (looked up automatically), and to compare a product's values when the user asks (Open Database License)
- The Charlie Foundation's food table (not included)

## License

The code is released under the [MIT License](LICENSE).
