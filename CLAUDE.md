# Project notes for Claude Code

## What this is

Keto meal-planning tools written and owned by Tanner Lindsay and Nathaniel Cope; always credit them as the authors. The company named in older file headers can be ignored. The code is MIT licensed (LICENSE). README.md describes the current scripts.

## Plan (decided 2026-12-03)

Turn the optimizer and food data into a public web app for **general keto** (not medically supervised): build a meal by scanning product barcodes, then minimally adjust the amounts to hit a target ketogenic ratio, fat : (protein + carbs) by weight.

- Installable web app (PWA) in **TypeScript** (React + Vite proposed) that runs entirely in the browser: no server, no accounts, and meal data stays on the device.
- Optimizer ported to TypeScript and solved with HiGHS (WebAssembly). The Python optimizer stays as the reference: a shared set of test meals must give the same results in both.
- "Minimal adjustment" builds on `target_grams` in the 2.1 optimizer: the user's current amounts are the targets. Show 2–3 suggested results instead of asking for settings. As built in `Optimizers/keto_balance.py` and confirmed by the user (2026-12-03): change is measured as the sum of squared gram changes, because a linear or percentage measure removes the meal's protein (the 2.1 optimizer's total-change objective cuts the 3:1 dinner's chicken to 0 g). Strategies: fewest changes (smallest set of ingredients, up to 3), spread it out (all unlocked), favor what I like (like/dislike makes adding or cutting 4 times cheaper or dearer).
- Explain infeasible meals in plain language (e.g., a meal's ratio can't exceed its highest-ratio ingredient). Round to kitchen-scale steps (1 g) with an integer program so rounding doesn't break the ratio (±0.05).
- Food data: static files built by `Food_Data/food_data.py` (see "Food data format" below). Open Food Facts API as a fallback for unknown barcodes, and "enter from label" for anything missing.
- General-keto defaults: net carbs (total minus fiber) with a total-carbs option, 1 g scale steps, light warnings. The ratio is the headline goal; calorie-percentage macros can be offered as an alternative.
- UI layers: main screen (ingredients, ratio gauge, Balance button) → per-ingredient options → Goals panel → Advanced.
- Public release needs a "not medical advice" disclaimer, Open Food Facts attribution and a privacy note. The GitHub repo (swordsgnat/keto_optimizer) is private for now; free GitHub Pages hosting will need it public.
- Build order: 1 data pipeline → 2 optimizer port and tests → 3 meal builder → 4 camera scanning, offline use, saved meals → 5 goals, advanced options, household measures, day plans → 6 polish, accessibility, user testing, release.

## Status

- Phase 1 (food data) is built from the October 2026 USDA release. The kitchen check is done (2026-12-03): 25 products, 7 typed into `Food_Data/lookup_barcode.py` and 18 scanned with a phone through `Food_Data/scan_barcodes.py` (each lookup, verdict and note is in `Food_Data/scans/scans.jsonl`, git-ignored). USDA had 19, and 16 match the package; grits and semi-sweet morsels have outdated labels, and Siggi's 4% skyr has a wrong 2026 record. Of the 6 not in USDA, Open Food Facts had 4 (ketchup, capers, maple syrup, whole milk); 2 were in neither.
- Phase 2 is done (2026-12-03). `app/src/ketoBalance.ts` ports the Python reference (`Optimizers/keto_balance.py`) using the `highs` npm package (HiGHS 1.16 in WebAssembly, through its model API). It matches the shared test meals (`test_vectors/meals.json`) and 8,000 random meals checked with `make_random_meals.py` and `checkParity.mjs`.
- Phase 3 has a first working version (2026-12-03): the meal builder in `app/src/ui/` (React 19, Vite 8), checked end to end in headless Edge with `app/scripts/browserCheck.mjs`. Choices made while the user was away, still to be reviewed with them: default goal 2:1, working title "Keto Balance", Open Food Facts looked up only when the user taps a button, "<1 g" counted as 0.5 g, searched foods starting at 100 g, and the footer's disclaimer, attribution and privacy wording.
- Phase 5 has begun (2026-12-03): optional limits for the whole meal (calories, protein, carbs, fat) in the Goals panel, and household measures shown beside amounts (`household.ts`; display only, Balance still rounds to 1 g).
- Phase 4 is done (2026-12-03): camera scanning (`scanner.ts`), saved meals (`savedMeals.ts`), and installing and offline use (service worker; see "Web app structure"), checked in headless Edge with `browserCheck.mjs` and `offlineCheck.mjs`. The app icons are placeholders.

## Web app structure

- The logic is in `app/src/*.ts` and doesn't depend on React (the meal and its reducer in `meal.ts`, ingredient sources in `sources.ts`, plain-language results in `explain.ts`, label entry in `labelEntry.ts`, USDA next to Open Food Facts in `compare.ts`, lab values for label zeros in `preciseMatch.ts`, household measures in `household.ts`), each with Vitest tests; React is only in `app/src/ui/`.
- Balance runs in a Web Worker (`balanceWorker.ts`), started in `ui/hooks.ts` with `new Worker(new URL(...), { type: "module" })` so that Vite bundles it; it loads highs.wasm through `highs/runtime?url`. A run's results are shown only while the meal is unchanged (compared as Balance's input JSON).
- `summarize` uses ketoBalance's `Meal` for the totals, so "on target" on the screen means Balance would find the meal already balanced. A `MealError` from it can only come from limits the user set the wrong way round, and shows as "check-limits".
- Household measures (`householdAmount`): ml amounts in tsp, tbsp or cups; gram amounts from the ingredient's portions, only plain ones ("1 large", "2 tbsp"; not "1 cup, chopped", weights, packaging or servings): a natural count (egg sizes, slice, strip, link, patty) first, then spoons and cups from the largest plain volume portion, then any other count. `preciseMatch.gramsPerMl` uses the same parser.
- Meal limits are `goals.limits` (`[at least, at most]`, null for none; carbs counted as the goals say), saved with the meal and sent to Balance only when set, so a meal without them gives the same input JSON as before. The gauge shows each limit after its total.
- Food data is fetched from `data/` next to the page (`base: "./"` in vite.config.ts, for GitHub Pages); `npm run build` copies all of `public/data` (about 59 MB) into `dist/`.
- The meal (`keto-balance/meal/v1`), saved meals (`keto-balance/saved-meals/v1`; saving under an existing name replaces it) and products the user corrected or entered for a barcode (`keto-balance/products/v1`, by 14-digit key, found before USDA's) are kept in localStorage. Ingredient ids don't use `crypto.randomUUID`, which needs https.
- Installable and offline (phase 4, 2026-12-03): `public/manifest.webmanifest` and icons (placeholders), and the service worker `app/sw/sw.js`, which the build plugin `scripts/serviceWorkerPlugin.ts` emits as `dist/sw.js` with the version (a hash of the built files) and the list of app files filled in. `main.tsx` registers it in production builds only. App files are served cache-first from a per-version `app-<hash>` cache (older ones are deleted on activation); the page is network-first with the cached index.html as fallback; `data/*` is network-first into the `data` cache (meta.json and generic.json are fetched on install, barcode shards when first used, and failed responses such as 404 aren't kept); other origins (Open Food Facts) aren't touched. The worker calls `clients.claim()`, but in headless Edge the page that was still loading when it first activated stayed uncontrolled until the next load, so `offlineCheck.mjs` waits for activation and loads the page again. There's no `skipWaiting`: a new version takes over once every tab of the old one is closed. Offline lookups that fail say so (`navigator.onLine`) and offer label entry. Whether to offer downloading all barcode shards (about 58 MB) is a question for the user.

## Balance in Python and TypeScript

`keto_balance.py` is the spec, and `app/src/ketoBalance.ts` follows it function by function (camelCase names). Change both together, then rebuild the shared meals and run the parity check (see Commands). Things that must match for identical results:
- The `Model` class maps directly onto the `highs` npm package's model API (bounds, rows, linear costs, diagonal Hessian, integrality): `passModel` with a CSR matrix and a triangular Hessian, as highspy's `passModel`.
- Python's float `sum` compensates for rounding (Neumaier, since Python 3.12); the port uses `pySum` wherever Python sums floats. Python's `max` and `min` keep the first of equal values (`firstBest`).
- Integer programs use `mip_rel_gap` and `mip_abs_gap` of 0, and the tie-breaking costs in `round_to_steps` (`TIE_BREAK` per step, kept well above HiGHS's 1e-6 tolerance; smaller costs are ignored, so different HiGHS builds could break ties differently).
- Fewest changes tries subsets in `itertools.combinations` order and keeps the first of costs within `SAME_COST`; `explain` names the first of equal ratios.
- A missing or null option means its default (`_optional`); only `true` locks, and only `false` turns off net carbs.
- Results are rounded with `_clean` (6 digits; infinity becomes null), and problem codes, details and fields are the same. The port's `clean` uses `toFixed`, which differs from Python's `round` only on exact decimal ties (within the tests' 1e-4).

## Findings from the kitchen check (for the meal builder, phase 3)

- People type only the 10 large digits of a UPC-A, or drop one small digit. Recover the full code like `lookup_barcode.typed_candidates` (most likely first: small first digit 0, check digit computed), and ask the user to confirm the product.
- USDA label data can be years old: the grits record is from a 2018 label that no longer matches the package. Show the source and `updatedYear`, show values per serving as printed, and make "edit to match my package" quick (saved on the device).
- Labels round anything under 0.5 g per serving to 0 g. With a tiny serving (lemon juice, 1 tsp) the zeros can hide up to 10 g per 100 ml. The user decided (2026-12-03) that more precise sources win over label zeros: the build fills them from USDA lab values for common staples (heavy cream, eggs, bacon, butter, mayonnaise, lemon and lime juice, mustard, cooking spray), only when consistent with the label. Name matching beyond a curated list proved unreliable (honey matched to blueberries). For other products, the app should offer a "more precise match" from generic foods for the user to confirm, and warn lightly when the amount used is far above the serving. Built (2026-12-03): the warning in an ingredient row offers "Find a more precise match" (`preciseMatch.ts`): the search starts from the product's name, and the chosen food fills in the zeros under `fill_label_zeros`'s rule, using grams per ml from the food's plain volume portions ("1 cup"), else 1; the label's other values that would print differently are pointed out. The source then records the lab food (`lab`), and it can be undone.
- USDA and Open Food Facts are each out of date for some products (morsels: USDA 2022 label had 8 g carbs, Open Food Facts and the package say 9 g). When both are available and disagree, show both and let the user pick or edit. Built (2026-12-03): "Compare with Open Food Facts" on a USDA product card (sent only when tapped), per USDA's serving, with values flagged when they'd print differently on a label (`compare.ts`); Add and "Edit to match my package" follow the values chosen.
- USDA records can be wrong even when recent. Siggi's 4% skyr (a 2026 record from Euromonitor that replaced versions from 2021–2023; all 2,395 Euromonitor records are from 2026) has values that fit a 1-cup (227 g) serving, listed with the 3/4-cup (170 g) serving: about a third too high. A record's per-100 g values always agree with its own label values (all 403,051 records that have both), so this can't be caught within USDA; Open Food Facts or the package can. Most records (404,553) come from Label Insight, published 2019–2023; only GDSN (from manufacturers) and Euromonitor records are newer.
- Open Food Facts' `_100g` fields mean per 100 ml for liquids (its data-fields.txt says "for 100 g or 100 ml of product"): the maple syrup's 90 g carbs is per 100 ml, about 68 g per 100 g. Take the basis from `product_quantity_unit` or `serving_quantity_unit` (`g` or `ml`), and ask when both are missing (as for the maple syrup). Its parsed quantities can be wrong ("1/2 gallon" became 7,570 ml); the unit is still usable.
- Open Food Facts entries can be inconsistent: its Siggi's per-100 g macros are the per-serving numbers (18 g protein with 100 kcal). `check_values` accepts that, but `energy_mismatch` flags it: use it to ask the user to check the label.
- Labels may print "<1g" for any amount under 1 g (the morsels' protein). "Enter from label" should accept it (0.5 g, the midpoint, is a proposal; not yet decided).
- The Open Food Facts fallback is needed: 6 of the 25 products weren't in USDA, and Open Food Facts had 4 of them. The other 2 (8%) were in neither, so "enter from label" is a main path, not an edge case. Open Food Facts codes are 13 digits, or 8 for EAN-8 (`lookup_barcode.off_code`); it answers HTTP 404 for a product it doesn't have.

## Camera scanning

`Food_Data/scan_barcodes.html` was the prototype; the app's version is `app/src/scanner.ts` (2026-12-03). Both are checked end to end in headless Edge with a fake camera showing a barcode:
- Use the native `BarcodeDetector` when `getSupportedFormats()` includes ean_13, ean_8, upc_a and upc_e (Android Chrome); otherwise the `barcode-detector` ponyfill (zxing-cpp in WebAssembly, MIT), which iPhones and Windows need. The prototype loads it from jsDelivr, pinned with an SRI hash; the app bundles it (loaded only when needed) and its .wasm (`zxing-wasm/reader/zxing_reader.wasm?url`, passed to `prepareZXingModule`), so it doesn't use the CDN.
- A code counts once it's read twice in a row, and the product just checked is ignored for a few seconds.
- Readers can return a UPC-A as its 13-digit EAN-13 form with a leading 0 (zxing does, and so did the user's phone). `barcode_keys` treats both the same, but show the 12 digits printed on the package: the user took the 13-digit form for a misread. `scan_barcodes.html` does this (`asPrinted`).
- The camera needs a secure context: https, or http://localhost. `npm run dev:phone` serves the app over https on the local network with the certificate `scan_barcodes.py` made in `Food_Data/scans/`.

## Food data format (the contract with the app)

Built into `app/public/data/`, which is git-ignored for now; whether to commit it or build it during deployment is decided in phase 6.

- `meta.json`: `formatVersion`, `sources` (release of each dataset), and field lists and counts for `generic` and `barcodes`. The app reads it first.
- `generic.json`: `{"foods": [[id, name, source, kcal, fat, protein, carbs, fiber, portions], ...]}`, values per 100 g, sorted by name. `source` is `sr`, `foundation` or `fndds`; `portions` is `[[label, grams], ...]`.
- `barcodes/NNN.json`: `{"items": {gtin14: [name, brand, basis, kcal, fat, protein, carbs, fiber, serving, servingUnit, household, fdcId, updatedYear, precise]}}`, where NNN is the key's digits [10:13]. `basis` is `g` or `ml` (values per 100 g or per 100 ml). `updatedYear` is when the brand owner last updated the record (labels change; show it). `precise` is null, or `[srLegacyId, [names]]` when label zeros were replaced by USDA lab values (`food_data.LABEL_ZERO_FOODS`; the label showed 0 for those names). `fiber` (and brand, serving, year fields) may be null. A missing file means no products in it.
- Barcode normalization must match `food_data.barcode_keys` exactly; the shared cases are in `test_vectors/barcodes.json`. An 8-digit code can map to two keys (EAN-8 and UPC-E); try them in order.
- Cleaning rules are in `food_data.check_values`: small negatives become 0; a missing macro becomes 0 only when the energy accounts for it; energy is estimated with 9-4-4 factors when missing or impossible; fiber larger than carbs is dropped. Incomplete Foundation Foods entries (oils, butter, some produce) are skipped because SR Legacy has complete versions.
- The older SQLite export (`FoodDataManipulator.py`) ignores the ml basis; don't use its output for the app.
- `Food_Type` in the Python optimizer expects values per gram of food.

## Commands

- Build the food data: `python -I Food_Data/food_data.py` (about 30 s; reads the newest .zip or .json download in each Food_Data/ dataset folder)
- Food-data tests: `python -I -m unittest discover -s Food_Data`
- Look up barcodes: `python -I Food_Data/lookup_barcode.py <barcode> ...` (10 or 11 typed digits are completed; prints an Open Food Facts link when USDA has no match)
- Scan barcodes with a phone: `python -I Food_Data/scan_barcodes.py`. It serves https://<this computer's address>:8443 for phones (the user continues past the warning about its self-signed certificate) and http://localhost:8000 for the webcam; `--webcam-only` skips https. The certificate is in `Food_Data/scans/`; delete cert.pem and key.pem to make new ones if the computer's address changes.
- Optimizer environment: `.venv` (git-ignored) is Python 3.14 with highspy and cvxopt: `py -V:3.14 -m venv .venv`, then `.venv/Scripts/python -m pip install -r requirements.txt`. The default `python` is 3.15, for which cvxopt has no release yet.
- Optimizer tests: `.venv/Scripts/python -m unittest discover -s Optimizers` (includes `test_against_2p1.py`, which checks keto_balance against the 2.1 optimizer and is skipped without cvxopt)
- Rebuild the shared test meals after changing `keto_balance.py` (review the diff): `.venv/Scripts/python Optimizers/make_meal_vectors.py`
- Web app: Node.js 26 LTS is installed in `C:\Program Files\nodejs` (a shell started before the install needs it added to PATH). In `app/`: `npm install` once, `npm test` (Vitest), `npm run typecheck` (TypeScript 7), `npm run dev` (http://localhost:5173), `npm run dev:phone` (https on the local network, for a phone's camera), `npm run build` then `npm run preview` (http://localhost:4173).
- Browser check of the built app, while `npm run preview` serves it: `node app/scripts/browserCheck.mjs http://localhost:4173/ <output folder> [--off]` (screenshots of each step go to the folder; `--off` sends one barcode to Open Food Facts).
- Offline check of the built app: `node app/scripts/offlineCheck.mjs <output folder>` (serves `app/dist` itself on port 4180, asks the browser whether the app can be installed, uses it once, then stops serving and turns the network off).
- Parity check of the TypeScript Balance against the Python reference, on random meals made from the built food data: `.venv/Scripts/python Optimizers/make_random_meals.py 5000 [seed] | node app/scripts/checkParity.mjs`

## Conventions

- Commits are authored as Nathaniel Cope (set in this repo's git config). Every commit message must end with a short note that it came from Claude (a `Co-Authored-By: Claude` trailer).
- Never commit raw USDA downloads, generated SQLite databases or any file over 100 MB (see .gitignore).
- The Charlie Foundation table is skipped (decided 2026-12-03): don't publish it in this repo or in the app's data.
