# Project notes for Claude Code

## What this is

Keto meal-planning tools written and owned by Tanner Lindsay and Nathaniel Cope; always credit them as the authors. The company named in older file headers can be ignored. The code is MIT licensed (LICENSE). README.md describes the current scripts.

## Plan (decided 2026-12-03)

Turn the optimizer and food data into a public web app for **general keto** (not medically supervised): build a meal by scanning product barcodes, then minimally adjust the amounts to hit a target ketogenic ratio, fat : (protein + carbs) by weight.

- Installable web app (PWA) in **TypeScript** (React + Vite proposed) that runs entirely in the browser: no server, no accounts, and meal data stays on the device.
- Optimizer ported to TypeScript and solved with HiGHS (WebAssembly). The Python optimizer stays as the reference: a shared set of test meals must give the same results in both.
- "Minimal adjustment" builds on `target_grams` in the 2.1 optimizer: the user's current amounts are the targets. Strategies: fewest changes, spread it out (smallest largest percentage change), favor what I like (points). Show 2–3 suggested results instead of asking for settings.
- Explain infeasible meals in plain language (e.g., a meal's ratio can't exceed its highest-ratio ingredient). Optionally solve directly in kitchen-scale steps (1 g) so rounding doesn't break the ratio.
- Food data: extend `Food_Data/FoodDataManipulator.py` to produce static files: branded foods split by barcode prefix, plus one file of generic foods (SR Legacy, Foundation, FNDDS) for offline search. Open Food Facts API as a fallback for unknown barcodes, and "enter from label" for anything missing.
- General-keto defaults: net carbs (total minus fiber) with a total-carbs option, 1 g scale steps, light warnings. The ratio is the headline goal; calorie-percentage macros can be offered as an alternative.
- UI layers: main screen (ingredients, ratio gauge, Balance button) → per-ingredient options → Goals panel → Advanced.
- Public release needs a "not medical advice" disclaimer, Open Food Facts attribution and a privacy note. The GitHub repo (swordsgnat/keto_optimizer) is private for now; free GitHub Pages hosting will need it public.
- Build order: 1 data pipeline → 2 optimizer port and tests → 3 meal builder → 4 camera scanning, offline use, saved meals → 5 goals, advanced options, household measures, day plans → 6 polish, accessibility, user testing, release.

## Data caveats

- Branded Foods products with serving-size unit "ml" (about 12% in a sample) report nutrients per 100 ml, not per 100 g. The current pipeline treats them as per gram; store each product's basis (g or ml).
- Barcodes (`gtinUpc`) come in 8, 12, 13 and 14 digits, plus some junk lengths. Normalize to 14-digit GTIN (expanding UPC-E) before matching.
- `Food_Type` in the optimizer expects values per gram of food.

## Conventions

- Commits are authored as Nathaniel Cope (set in this repo's git config). Every commit message must end with a short note that it came from Claude (a `Co-Authored-By: Claude` trailer).
- Never commit raw USDA downloads, generated SQLite databases or any file over 100 MB (see .gitignore).
- The Charlie Foundation table is skipped (decided 2026-12-03): don't publish it in this repo or in the app's data.
