# Developing Keto Balance

This page is for programmers. To use the app, see the [README](README.md) and the [user guide](USER_GUIDE.md).

Keto Balance is a web app in TypeScript, with React, built with Vite. It runs entirely in the browser: there's no server and no account, and meals stay on the device. It's published as static files on GitHub Pages. Its food data is built from USDA FoodData Central by a Python script; barcodes USDA doesn't have are looked up on Open Food Facts from the browser.

- [What's in this repository](#whats-in-this-repository)
- [Getting started](#getting-started)
- [Building the food data](#building-the-food-data)
- [Running the app](#running-the-app)
- [Tests and checks](#tests-and-checks)
- [How the app works](#how-the-app-works)
- [Publishing](#publishing)
- [Findings about the food data](#findings-about-the-food-data)
- [Known limitations](#known-limitations)
- [Authors, license and data sources](#authors-license-and-data-sources)

## What's in this repository

| Path | What it is |
|---|---|
| `app/` | The web app. |
| `app/src/*.ts` | The app's logic, apart from the screen (no React), each module with its tests beside it in `*.test.ts`. See [The app's modules](#the-apps-modules). |
| `app/src/ui/` | The screen, in React. |
| `app/sw/sw.js` | The service worker, which keeps the app on the device so that it can be installed and used offline. |
| `app/scripts/serviceWorkerPlugin.ts` | The build step that fills the service worker in with the app's files and version. |
| `app/scripts/licensesPlugin.ts` | The build step that makes the app's "Open-source licenses" page, `licenses.html`. |
| `app/scripts/makeRaisingKeto.mjs` | Makes `app/src/raisingKeto.json`, the [meals that come with the app](#the-meals-that-come-with-the-app). |
| `app/vite.config.ts` | The build's settings: those two steps, and the script that sets the page's colors before it's drawn (`theme.ts`). |
| `app/licenses/` | Licenses of code compiled into the app's WebAssembly files, which their packages don't include, for that page. |
| `app/scripts/browserCheck.mjs`, `offlineCheck.mjs`, `cdp.mjs` | End-to-end checks of the built app in headless Edge. |
| `app/public/` | The icons and the web app manifest. The food data is built into `app/public/data/`, which isn't committed. |
| `Food_Data/food_data.py` | Builds the app's food data from USDA's downloads. |
| `Food_Data/test_food_data.py` | Its tests. |
| `test_vectors/barcodes.json` | Barcode cases that the data build and the app must handle the same way. |
| `test_vectors/meals.json` | Test meals, with the results Balance must give. |
| `.github/workflows/publish.yml` | Builds the app and publishes it on GitHub Pages. |
| `docs/images/` | Screenshots for the README and the user guide. |

## Getting started

You need:

- [Node.js](https://nodejs.org/), the current LTS release, for the app.
- [Python](https://www.python.org/) 3.14 or later, to build the food data (only its standard library). On macOS and Linux, type `python3` where this page says `python`.
- Microsoft Edge or Google Chrome, for the end-to-end checks.

Then:

1. Get the code: `git clone https://github.com/swordsgnat/keto_optimizer.git`
2. Build the food data (next section).
3. In `app/`, run `npm install`, then `npm run dev`, and open http://localhost:5173.

## Building the food data

The app's food data is built from USDA's [FoodData Central](https://fdc.nal.usda.gov/) downloads, which are too big to keep in git (the branded foods are about 200 MB zipped). From the [download page](https://fdc.nal.usda.gov/download-datasets), download the **JSON** version of each dataset (a `.zip`; there's no need to unzip it) into its folder:

| Dataset | Folder | Release used |
|---|---|---|
| Branded Foods | `Food_Data/Branded/` | October 2026 |
| Foundation Foods | `Food_Data/Foundation_Foods/` | October 2026 |
| SR Legacy | `Food_Data/SR_Legacy/` | April 2018 (its final release) |
| FNDDS (survey foods) | `Food_Data/FNDDS/` | October 2024 |

The exact file names are in [publish.yml](.github/workflows/publish.yml); each one can also be downloaded from `https://fdc.nal.usda.gov/fdc-datasets/<file name>`. Then run:

```
python Food_Data/food_data.py
```

It takes about half a minute, uses the newest download in each folder, writes about 57 MB to `app/public/data/`, and prints a report of what it kept, repaired and left out.

### How the values are cleaned

The rules are in `food_data.check_values`; `nutrition.ts` applies the same ones to values that reach the app without going through the build (Open Food Facts products, labels typed in).

- Values are per 100 g, except for branded products measured in millilitres, which USDA gives per 100 ml; each product records which (its `basis`). The app measures those in ml too, as the data has no densities.
- Products are left out when their barcode is invalid, a value is missing and can't be worked out, or the values are impossible (such as more than 100 g of nutrients in 100 g of food).
- A missing fat, protein or carbs value is filled in as 0 only when the calories already account for everything else, such as an oil that lists only its fat. Calories are estimated from the macros (9-4-4) when they're missing or impossible, and fiber larger than the carbs is dropped.
- Carbs are always total carbohydrate, fiber included, as US and Canadian labels print them. New Zealand's labels give carbohydrate without the fiber, so the build adds their fiber back (`add_back_nz_fiber`, whose comment has the evidence), and records that the label lists it apart (`labelCarbs`), so that the app shows the label's own number when the product is edited.
- Labels show anything under 0.5 g per serving as 0 g, so a product with a tiny serving (lemon juice by the teaspoon) can list zeros for amounts that add up in a bigger portion. For about 3,800 products of common foods (heavy cream, eggs, bacon, butter, mayonnaise, lemon and lime juice, mustard, cooking spray), the build replaces those zeros with USDA's lab-measured values for the same food, when they agree with the label (`fill_label_zeros`). For other products, the app offers the same, with a lab-measured food the user picks (`preciseMatch.ts`).

### The food data's format

`food_data.py` writes it and `foodData.ts` reads it; `meta.json`'s `formatVersion` changes if it ever changes in a way older versions of the app can't read.

- `meta.json`: `formatVersion`; `built`, the day it was built; `sources`, the release of each dataset; the field lists and counts of the other files; and `barcodes.bytes`, the barcode files' total size. The app reads it first.
- `generic.json`: the 13,598 foods without barcodes (from SR Legacy, Foundation Foods and FNDDS), as `{"foods": [[id, name, source, kcal, fat, protein, carbs, fiber, portions], ...]}`, values per 100 g, sorted by name. `source` is `sr`, `foundation` or `fndds`; `portions` is `[[label, grams], ...]`, such as `["1 cup", 240]`.
- `barcodes/000.json` to `barcodes/999.json`: about 415,000 branded products, as `{"items": {key: [name, brand, basis, kcal, fat, protein, carbs, fiber, serving, servingUnit, household, fdcId, updatedYear, precise, labelCarbs]}}`. The key is the barcode as 14 digits (a GTIN-14), and the file is named by its digits 11 to 13, so that a lookup downloads one file of about 55 KB. A record leaves out trailing nulls (a missing field is null). `basis` is `g` or `ml`; `updatedYear` is when the brand owner last updated the record (labels change, so the app shows it); `precise` is null, or `[srLegacyId, [names]]` when the label's zeros for those nutrients were replaced by lab values; `labelCarbs` is `"available"` when the label lists fiber apart from carbohydrate, else null. A missing file has no products.

Barcodes become keys through `food_data.barcode_keys` and `barcodes.barcodeKeys`, which must agree: `test_vectors/barcodes.json` holds the cases both are tested on. An 8-digit code can be an EAN-8 or a UPC-E, so it has two keys, tried in order.

## Running the app

Build the food data first, then, in `app/`:

```
npm install         # once
npm run dev         # while developing: http://localhost:5173
npm run dev:phone   # the same over https on the local network, for a phone's camera
npm run build       # the app, with its food data, in app/dist
npm run preview     # serves the built app: http://localhost:4173
```

Browsers allow the camera only on secure pages (https, or http://localhost). To try scanning with a phone, run `npm run dev:phone` and open the `https://` address it prints on a phone on the same Wi-Fi. Its certificate is made up on the computer, so the phone warns about it: continue to the page anyway. If Windows asks whether Node.js may accept connections, allow it on private networks.

Only the built app has the service worker, so installing it and using it offline need `npm run build` and `npm run preview`, not `npm run dev`.

## Tests and checks

| Command | What it checks |
|---|---|
| `npm test` (in `app/`) | The logic, with [Vitest](https://vitest.dev/). |
| `npm run typecheck` (in `app/`) | The types, with TypeScript. |
| `python -m unittest discover -s Food_Data` | The food data build. |
| `node app/scripts/browserCheck.mjs http://localhost:4173/ <folder>` | The built app, from start to end, while `npm run preview` serves it. |
| `node app/scripts/offlineCheck.mjs <folder>` | Installing, new versions and offline use, of the built app. |

The publishing workflow runs the first three each time it publishes the app.

The last two drive headless Microsoft Edge, where Windows installs it, through its DevTools protocol (`cdp.mjs`, which needs no extra packages). On other systems, or to use Chrome, add `--browser <path to the browser>`. They need the food data and the built app, print PASS or FAIL for each step, and save screenshots in the folder given.

- **browserCheck.mjs** goes through the main uses: barcodes from a fake camera, typed, and with digits missing; Open Food Facts for barcodes USDA doesn't have, and to compare; food search; label entry; Balance, its options and its explanations; what Balance may do with each ingredient; balanced amounts that are out of date; saved meals, the meals that come with the app, and the day plan; keeping the meal on the device; the computer's screen, with both sides, after the phone's; and the colors. It answers Open Food Facts requests itself, so nothing is sent (`--off` adds one real lookup). Each main screen is checked with [axe-core](https://github.com/dequelabs/axe-core) against WCAG 2.2 A and AA and axe's best practices, in dark colors and then light ones (what axe found goes to `accessibility.json`), and at the end it presses keys to check where the focus goes when what had it closes or goes away, then opens the open-source licenses page. It uses products from the [kitchen check](#findings-about-the-food-data), which must be in the built data.
- **offlineCheck.mjs** serves `app/dist` itself, on port 4180. It checks that the browser can install the app, uses it once, then serves two new versions of the service worker to check that the app switches to them. Then it turns the network off and checks that the app still opens and works. Last, it downloads all products, and checks that a barcode never looked up is found offline, and that the open-source licenses page opens offline.

Automated checks find only some accessibility problems: testing with screen readers (NVDA, VoiceOver) and with people is still to do.

## How the app works

### The app's modules

Each file starts with a comment that says what it's for. The logic is in plain TypeScript modules in `app/src/`, each with its tests; React is only in `app/src/ui/`.

| Module | What it does |
|---|---|
| `ketoBalance.ts` | [Balance](#balance): changes a meal's amounts as little as possible to reach its goals. |
| `balanceWorker.ts`, `balanceClient.ts` | Run Balance in a Web Worker, so that solving never freezes the screen. |
| `balanced.ts` | The balanced side: Balance's answer, kept with the meal it was found for, and whether it's out of date. |
| `explain.ts` | Balance's options and results in plain language. |
| `meal.ts` | The meal being built, and every change the screen can make to it (as a reducer); turns it into Balance's input, and keeps it on the device. |
| `sources.ts` | Ingredients from each source of food values: a barcode lookup, Open Food Facts, a food without a barcode, a label typed in. |
| `barcodes.ts` | Barcode keys (as in the data build), and the likely full barcode when digits are left out. |
| `foodData.ts` | Reads the food data. |
| `openFoodFacts.ts` | Looks up barcodes on Open Food Facts. |
| `nutrition.ts` | Checks nutrition values with the data build's rules. |
| `labelEntry.ts` | Values typed from a nutrition label. |
| `myProducts.ts` | Products the user typed in or corrected to match their package. |
| `compare.ts` | A product's USDA values next to Open Food Facts'. |
| `preciseMatch.ts` | Lab-measured values for zeros on a label. |
| `household.ts` | Household measures ("≈ 3 tbsp", "≈ 2 large"), and the kitchen measures Balance can round to. |
| `savedMeals.ts`, `dayPlan.ts` | Saved meals, and the day plan. |
| `mealBank.ts` | The meals that come with the app. |
| `settings.ts` | Settings for the device rather than for one meal. |
| `theme.ts` | The page's colors: dark, light, or the device's. |
| `offlineProducts.ts` | Downloads every product, for looking barcodes up offline. |
| `serviceWorker.ts` | Starts the service worker, and offers new versions of the app. |
| `scanner.ts` | Reads barcodes with the camera. |
| `format.ts` | Numbers, names and dates as the app shows them. |

### The screen

In `app/src/ui/`, `main.tsx` starts the app and `App.tsx` is the main screen, which goes from left to right:

- **Your meal** (`MealSide.tsx`): the ingredients as typed, which can be edited, each in an `IngredientRow.tsx`.
- **Balance** (`BalanceControl.tsx`): the goal, the button, and its "⋯" button with `BalanceOptions.tsx`.
- **Balanced** (`BalancedSide.tsx`): the amounts Balance found, which can't be edited, or why there are none.

Each side's totals are in `MealStats.tsx`. The balanced side keeps a copy of the meal it was found for (`MealState.balanced`), so it stays as it was when the meal is changed, marked "Out of date", until Balance runs again or the meal is changed back (`balanced.isCurrent`). It's saved with the meal.

On a wide screen, both sides are in one CSS grid and share its rows (subgrid), so each ingredient lines up with its balanced amount, and the middle stays in view beside a long meal. Below 56rem (`useNarrow`), one side shows at a time, and the bar at the top switches between them; running Balance shows the balanced side.

What opens over the screen is in `dialogs.tsx`: sheets (`AddIngredient.tsx`, `MealsPanel.tsx` with `MealBank.tsx` and `DayPlan.tsx`, and `SettingsPanel.tsx` with `OfflineProducts.tsx`), and the popups of the "⋯" buttons (`BalanceOptions.tsx`, and `IngredientOptions.tsx` with `PreciseMatch.tsx`), which open beside their button on a wide screen and from the bottom of a narrow one. The smaller shared parts are `Choices.tsx`, `NumberField.tsx`, `Undo.tsx` and `icons.tsx`; `hooks.ts` has the shared hooks, including the one that runs Balance.

The app is dark unless another choice is made in Settings. `data-theme` on the page's `html` element picks the colors in `styles.css`; a short script in the page's head sets it before anything is drawn.

### The meals that come with the app

The Meals sheet has a folder of 35 meals, "Raising Keto Meals, by Laura Trueman", from the recipes on her site, [Raising Keto](https://www.raisingketo.com/). The app has only each recipe's name, ingredients, amounts and ratio, and links to its page: the instructions, text and photos are Laura Trueman's, and aren't copied. The meals aren't covered by the app's MIT license. An opened meal keeps its credit and link (`MealState.credit`), also when it's changed or saved.

They're listed in `app/scripts/makeRaisingKeto.mjs`, which writes `app/src/raisingKeto.json` with each food's values. To change them, or to use newer food data, build the food data, run `node scripts/makeRaisingKeto.mjs` in `app/`, and commit both files. It prints each meal's ratio next to its recipe's:

- The values are USDA's, or for the six products USDA doesn't have, the maker's or a food list's, with a link. Most meals come out within 0.3 of their recipe's ratio. The cupcakes come out furthest from it, at 2.2:1 for a recipe of 3:1.
- Foods made in a batch first, such as flax bread, are one ingredient, with the values of the batch's ingredients added up. They're per gram of the batch before baking, as the recipes don't give the baked weight.
- Where a recipe leaves the fruit or vegetable open, or has two versions, the script has one.

The tests check that Balance can bring every meal to its recipe's ratio.

### What's kept on the device

What the user makes stays in the browser's storage (localStorage), under keys with a version number:

| Key | What it holds |
|---|---|
| `keto-balance/meal/v1` | The meal on the screen, with its balanced amounts. |
| `keto-balance/saved-meals/v1` | Saved meals, the same way. |
| `keto-balance/day/v1` | The day plan. |
| `keto-balance/products/v1` | Products the user typed in or corrected, by barcode key; a lookup finds these before USDA's. |
| `keto-balance/settings/v1` | Settings for the device: how Balance changes meals, what it rounds to, and the colors. |
| `keto-balance/offline/v1` | Which build of the food data was downloaded in full. |

The only requests to another site go to Open Food Facts, with a barcode: when USDA's data doesn't have it, and when the user taps "Compare with Open Food Facts".

### Balance

`ketoBalance.ts` takes a meal (each ingredient's values per 100 g, its amount and options, and the meal's goals) and suggests new amounts that reach the target ratio, fat : (protein + carbs) by weight, while changing the meal as little as possible. "As little as possible" is the smallest sum of squared changes in grams. That spreads the change over the ingredients according to how much each one moves the ratio; a plain sum of changes would move only the single most effective ingredient, often taking out all of the meal's protein. The problems are solved with [HiGHS](https://highs.dev/), compiled to WebAssembly (the `highs` npm package).

It usually works out two suggestions, and the app shows the one chosen in Balance's options (or the other, when it's the only one):

- **Fewest changes** (`fewest`): as few ingredients as possible change (up to three).
- **Spread it out** (`spread`): every ingredient that isn't fixed may change.

The third choice, **Keep proportions** (`method: "proportional"` in the input), treats the meal as a recipe, and is then the only suggestion. An ingredient's factor is its new amount over its current one, and `proportionalAmounts` finds the factors in steps:

1. The largest factor over the smallest is made as small as the goal allows, with a linear program. The leaner foods then usually share one factor and the fattier ones another. (A plain sum of squared relative changes would move every food by a different factor.)
2. Within that, the factors are brought as close together as possible, with a quadratic program. HiGHS sometimes goes in circles on these when only one solution is left, so quadratic programs have an iteration limit; the first step's factors are used then.
3. Ingredients without fat, protein or carbs don't move the ratio, so they take the factor that most of the others have: a dough's water goes with its flour.
4. The size is the one that keeps the calories closest to what they were, within the limits. An ingredient's "at least" or "at most" that rules out its current amount asks for another size, so the calorie range described below doesn't hold then. Nor does the range for each amount.

Rounding counts each step against the size of the amount, so that small amounts stay in proportion, and ingredients under 10 g are rounded to 0.1 g. With coarse steps such as whole eggs, it may also make a little more or less of the whole recipe. When the goal can't be reached without leaving an ingredient out, the changes are spread out instead, and the app says so.

What the user chooses for an ingredient becomes part of the input: "Fix" locks it, "Only increase" and "Only decrease" make its amount a limit, and "Maximize" or "Minimize" give it an **aim** (`most` or `least`). Only one ingredient can have an aim, and it's then the only suggestion. The most (or least) of that ingredient the goals allow is found first, as a linear program; then the other amounts are changed as little as possible, as above. None of the others goes below half its amount, so that the rest of the meal isn't traded away for the aim, unless the goals can't be reached that way. When nothing limits the most of an ingredient (water, say, has no calories), Balance asks for a limit.

Every suggestion keeps the meal's calories within 50% of what they were (unless the meal has calorie limits of its own, which replace that range), so that no suggestion turns a small dinner into a plate of butter. The two suggestions also keep each amount between half and double what it was, when the goal can be reached that way; an ingredient at 0 isn't held to that. When the calories can't be kept within the range, there's no suggestion, and the explanation says how many calories the goal needs.

The exact amounts are then rounded to the kitchen scale's step (1 g) by a small integer program that keeps the ratio within ±0.05 of the goal (or ±0.1, then ±0.2, when that can't be done). With kitchen measures, each ingredient has its own step instead, such as half a tablespoon or one egg. Rounding never takes an ingredient to 0 when the exact amounts keep some of it.

When no amounts work, Balance says why: no ingredient is fatty (or lean) enough, a lock or limit is in the way, or a limit (or the calorie range) conflicts with the ratio, with the closest value possible. `explain.ts` puts that into words; for example, a meal's ratio can't be higher than its highest-ratio ingredient's.

Balance was first written in Python, and ported to TypeScript function by function. `test_vectors/meals.json` holds test meals with the Python version's results, and `ketoBalance.test.ts` checks that the TypeScript version gives the same (rounded amounts exactly, everything else to within 1e-4). That's why a few helpers, such as `pySum`, copy Python's behaviour exactly. The Python version isn't part of this repository; a deliberate change to Balance's results means updating the expected results in `meals.json`. Its meals also show Balance's input format (`MealInput` in `ketoBalance.ts`).

### Offline use and new versions

The build fills the service worker (`app/sw/sw.js`) in with the app's files and a version named after their contents (`scripts/serviceWorkerPlugin.ts`). The app's files are kept for each version and served from the device, so the app opens without a connection; the page itself (like the licenses page) is fetched from the network first, with the kept copy as a fallback. The food data is also fetched from the network first and then kept: the foods without barcodes on the first visit, and each barcode file once a barcode in it has been looked up, so that products looked up before are found offline. "Download all products" (Settings, "Offline use") fetches all 1,000 barcode files, about 55 MB, and can be stopped, updated to newer data, or removed. Requests to Open Food Facts aren't touched.

The app looks for a new version when it opens and whenever it's shown again. A new version's service worker waits until no page of the old version is open, which for an installed app can be days. So once it's installed, the page asks it whether the page already is that version (when it was loaded from the network after the update): if so, the new worker takes over without asking. If not, the page says "A new version of Keto Balance is ready", with a Reload button; the meal is kept.

## Publishing

[publish.yml](.github/workflows/publish.yml) publishes the app on GitHub Pages, at https://swordsgnat.github.io/keto_optimizer/, whenever `main` changes, except for changes to documentation alone (Markdown files and `docs/`). To run it by hand, open the repository's **Actions** tab, choose **Publish the app**, then **Run workflow**. It:

1. downloads USDA's datasets, or reuses them from an earlier run (they're kept until the file names change);
2. tests the food data build, and builds the food data;
3. installs the app's packages, checks the types, runs the tests, and builds the app;
4. publishes `app/dist`.

GitHub Pages must be set up once: in the repository's **Settings**, under **Pages**, set **Source** to **GitHub Actions**.

When USDA publishes a new release of a dataset, put its file name in the workflow's `env` section. The app notices new food data by itself (from `meta.json`'s `built` date), and devices that downloaded all products are offered to update them.

Any other static host works too: publish the contents of `app/dist` after `npm run build`. The app uses relative paths, so it works from any folder, but it must be served over https for the camera and the service worker.

## Findings about the food data

Before the app was built, 25 products from a kitchen were checked against their packages: 7 by typing their barcodes, 18 by scanning them with a phone. What this "kitchen check" found shaped the app, and comments in the code refer to it:

- **USDA had 19 of the 25, and 16 matched the package.** Two records had old labels: grits, from a 2018 label, and semi-sweet morsels, with 8 g of carbs per serving where the package now says 9 g. One 2026 record was wrong: Siggi's 4% skyr had values that fit a 1-cup (227 g) serving, listed with the ¾-cup (170 g) serving, about a third too high. A record's own values always agree with each other, so this can't be caught within USDA's data. So the app shows where values come from and when they were last updated, makes "Edit to match my package" quick, and can compare a product with Open Food Facts.
- **Open Food Facts had 4 of the 6 that USDA didn't** (ketchup, capers, maple syrup, whole milk), and 2 were in neither. So barcodes USDA doesn't have are looked up on Open Food Facts at once, and entering a product from its label is a main path, not a rare one.
- **Open Food Facts' values "per 100 g" are per 100 ml for liquids:** the maple syrup's 90 g of carbs was per 100 ml, about 68 g per 100 g. The app takes the basis from the product's quantity units, and asks when there are none.
- **Open Food Facts entries can be inconsistent:** its Siggi's skyr had the per-serving numbers in the per-100 g fields (18 g of protein with 100 kcal). The app checks the calories against the macros, and asks the user to check the label when they don't fit.
- **Labels round,** to 0 g for anything under 0.5 g per serving (see [How the values are cleaned](#how-the-values-are-cleaned)), and some print "<1 g" for anything under 1 g, which the app reads as 0.5 g.
- **People type only the 10 large digits of a UPC-A barcode,** or leave out one of the small ones. The app works out the likely full barcodes (`barcodes.typedCandidates`) and asks which product is right.
- **Barcode readers can give a UPC-A as 13 digits, with a 0 in front.** Both forms find the same product, but the app shows the 12 digits printed on the package: the 13-digit form looks like a misread.

Later, labels from outside the US and Canada: these list fiber apart from carbohydrate, and Open Food Facts mostly keeps the label's own number. In a sample of 701 cereals and breads on Open Food Facts with 3 g of fiber or more, the calories of products with barcodes from outside the US and Canada fit fiber counted apart from the carbohydrate, and those of US and Canadian ones fit fiber counted within it. So for Open Food Facts products, the app goes by the barcode's GS1 prefix (`barcodes.labelCarbsOf`): it adds the fiber to the carbs unless the prefix is from the US or Canada (000–139, 754–755). That can't be done for USDA's records, as imports sold in the US carry their home country's barcodes with US labels; New Zealand's records say so themselves.

## Known limitations

- About 5% of branded products are left out because of invalid barcodes or missing or impossible values; the build's report lists the reasons.
- Branded data comes from manufacturers' labels, which round, so values can differ slightly from the package's.
- Labels change, and USDA's copy can be years old, or simply wrong (see the [kitchen check](#findings-about-the-food-data)). Each product shows the year its record was last updated.
- Only the common foods listed above have their label zeros filled in by the build; for others, the user can pick a lab-measured food.
- New Zealand products that don't list fiber (757) keep the label's carbohydrate, which leaves fiber out: their net carbs are right, but their total carbs are low.
- Products labelled per 100 ml are measured in ml, as the data has no densities.
- The app's icons are placeholders.

## Authors, license and data sources

Keto Balance is written and owned by Tanner Lindsay and Nathaniel Cope, and released under the [MIT License](LICENSE).

- Food values: U.S. Department of Agriculture, Agricultural Research Service, [FoodData Central](https://fdc.nal.usda.gov/) (public domain), and [Open Food Facts](https://world.openfoodfacts.org/) (Open Database License), for barcodes USDA doesn't have and to compare when the user asks.
- The app includes [React](https://react.dev/), [HiGHS](https://highs.dev/) (through the [highs](https://www.npmjs.com/package/highs) package), and [barcode-detector](https://github.com/Sec-ant/barcode-detector) and [zxing-wasm](https://github.com/Sec-ant/zxing-wasm), under the MIT License; [zxing-cpp](https://github.com/zxing-cpp/zxing-cpp), under the Apache License 2.0, in zxing-wasm's barcode reader; and [Emscripten](https://emscripten.org)'s runtime and the [musl](https://musl.libc.org) C library (MIT), in both WebAssembly files.
- Their licenses ask for their notices to come with the app, so the build lists them all on its "Open-source licenses" page (`licenses.html`), which the footer links to. `scripts/licensesPlugin.ts` takes the license files of the packages in `package.json`'s `dependencies`, and of theirs, from `node_modules`, and those of code compiled into their WebAssembly files from [`app/licenses/`](app/licenses/). A dependency without a license file stops the build; one that compiles in other code needs that code's license added to `app/licenses/` and to `COMPILED_IN`.
- [axe-core](https://github.com/dequelabs/axe-core) (MPL-2.0) is used only by the checks, not shipped with the app.
