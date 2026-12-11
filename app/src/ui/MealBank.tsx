/**
 * The folder of meals that come with the app, in the Meals sheet: "Raising Keto Meals, by Laura
 * Trueman" (mealBank.ts), with the credit to her site and a link to each recipe.
 */

import { useMemo, useState } from "react";
import { mealTotals } from "../dayPlan";
import { formatKcal, formatRatio } from "../format";
import type { MealState } from "../meal";
import { RAISING_KETO, raisingKetoMeals } from "../mealBank";
import { Icon } from "./icons";

export function MealBankFolder({ onOpen }: { onOpen: (name: string, meal: MealState) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="meal-bank" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <Icon name="folder" size={22} />
        <span className="meal-bank-title">{RAISING_KETO.title}</span>
        <span className="muted">{RAISING_KETO.count} meals</span>
        <Icon name="unfold" size={18} />
      </summary>
      {open && <MealBankList onOpen={onOpen} />}
    </details>
  );
}

function MealBankList({ onOpen }: { onOpen: (name: string, meal: MealState) => void }) {
  const meals = useMemo(() => raisingKetoMeals().map((entry) => ({ ...entry, totals: mealTotals(entry.meal) })), []);
  return (
    <>
      <p>
        These are {RAISING_KETO.author}'s recipes, from{" "}
        <a href={RAISING_KETO.site} target="_blank" rel="noreferrer">
          {RAISING_KETO.siteName}
        </a>
        . Each recipe's page has the instructions, and the batch recipes for breads and other baked goods.
      </p>
      <p className="muted">
        The portions are small. The food values here are mostly USDA's, so a meal can be a little off its recipe's ratio:
        open it and press Balance. KetoCal and KetoVie, in four of the recipes, are medical foods, for use under
        medical supervision.
      </p>
      <ul className="plain">
        {meals.map(({ id, name, recipe, meal, totals }) => (
          <li key={id} className="bank-meal">
            <span>
              <strong>{name}</strong>{" "}
              <span className="muted">
                goal {formatRatio(meal.goals.ratio)} · {meal.ingredients.length} ingredients · {formatKcal(totals.kcal)} kcal
              </span>
            </span>
            <a href={recipe} target="_blank" rel="noreferrer" aria-label={`Recipe for ${name}`}>
              Recipe
            </a>
            <button type="button" className="secondary" aria-label={`Open ${name}`} onClick={() => onOpen(name, meal)}>
              Open
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
