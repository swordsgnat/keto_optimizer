/**
 * The day plan's part of the Meals sheet: saved meals for one day, each with its ratio and
 * status, and the day's totals. The plan itself is in dayPlan.ts.
 */

import { useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { addToDay, loadDay, nextMeal, removeFromDay, saveDay, summarizeDay, type DayPlan } from "../dayPlan";
import { formatGrams, formatKcal, formatRatio } from "../format";
import type { MealStatus } from "../meal";
import type { SavedMeal } from "../savedMeals";

/** Each meal's status in a few words (what's under the meal when it's open), given its goal. */
const STATUS: Record<MealStatus, (goal: string) => string> = {
  "on-target": () => "on target",
  below: (goal) => `below its goal of ${goal}`,
  above: (goal) => `above its goal of ${goal}`,
  close: (goal) => `close to its goal of ${goal}`,
  "outside-limits": () => "on its goal, but outside a limit",
  "no-ratio": () => "no protein or carbs yet",
  "check-limits": () => "check its limits",
  empty: () => "no ingredients",
};

function onTargetText(meals: number, onTarget: number): string | null {
  if (meals < 2) return null;   // its line says
  return onTarget === meals ? `All ${meals} meals are on target.` : `${onTarget} of ${meals} meals are on target.`;
}

/**
 * The day plan, in the Meals sheet once a meal is saved: saved meals for a day, with the day's
 * totals. Balance works on each meal on its own (see dayPlan.ts).
 */
export function DayPlanSection({ meals }: { meals: readonly SavedMeal[] }) {
  const [day, setDay] = useState(() => loadDay(localStorage));
  const [choice, setChoice] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const select = useRef<HTMLSelectElement>(null);
  const summary = useMemo(() => summarizeDay(day, meals), [day, meals]);
  const chosen = meals.find((saved) => saved.id === choice) ?? meals.find((saved) => saved.id === nextMeal(day, meals));

  const change = (next: DayPlan, text: string) => {
    const kept = saveDay(localStorage, next);
    setDay(next);
    setMessage(kept ? { text, error: false }
      : { text: "The day plan couldn't be saved: the browser's storage is full or turned off.", error: true });
  };
  const add = () => {
    if (chosen === undefined) return;
    change(addToDay(day, chosen.id, meals), `Added "${chosen.name}" to the day plan.`);
    setChoice(null);   // offer the next meal not in the day
  };
  const remove = (entryId: string, name: string, index: number) => {
    flushSync(() => change(removeFromDay(day, entryId, meals), `Removed "${name}" from the day plan.`));
    // Its button is gone: the focus goes to the next meal's, or the last one's, or to choosing a meal to add.
    const buttons = list.current === null ? [] : [...list.current.querySelectorAll<HTMLButtonElement>("button")];
    (buttons[Math.min(index, buttons.length - 1)] ?? select.current)?.focus();
  };

  const { totals } = summary;
  const onTarget = onTargetText(summary.meals.length, summary.onTarget);
  return (
    <section className="day-plan" aria-labelledby="day-title">
      <h3 id="day-title">Day plan</h3>
      <p className="muted">
        Balance works on each meal on its own. A meal counts with its balanced amounts, or as you typed it if it isn't
        balanced. To change one, open it above, balance it, and save it again.
      </p>
      {summary.meals.length > 0 && (
        <>
          <ul ref={list} className="plain day-meals">
            {summary.meals.map(({ entry, saved, totals: mealTotals, status }, index) => (
              <li key={entry.id} className="day-meal">
                <span>
                  <strong>{saved.name}</strong>
                  <span className="muted">
                    {" "}
                    · {formatRatio(mealTotals.ratio)} · {formatKcal(mealTotals.kcal)} kcal ·{" "}
                    {STATUS[status](formatRatio(saved.meal.goals.ratio))}
                  </span>
                </span>
                <button type="button" className="link-button" aria-label={`Remove ${saved.name} from the day plan`}
                        onClick={() => remove(entry.id, saved.name, index)}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
          <p className="day-totals">
            <strong>The day</strong> · {formatRatio(totals.ratio)} · fat {formatGrams(totals.fat)} g · protein{" "}
            {formatGrams(totals.protein)} g · {summary.carbs === "net" ? "net carbs" : "carbs"} {formatGrams(totals.carbs)} g ·{" "}
            {formatKcal(totals.kcal)} kcal
          </p>
          {(onTarget !== null || summary.carbs === "mixed") && (
            <p className="muted">
              {onTarget}
              {summary.carbs === "mixed" && `${onTarget === null ? "" : " "}Some meals count total carbs, and others net carbs.`}
            </p>
          )}
        </>
      )}
      <div className="field">
        <label htmlFor="day-meal">Add a meal to the day</label>
        <div className="row">
          <select id="day-meal" ref={select} value={chosen?.id ?? ""} onChange={(event) => setChoice(event.target.value)}>
            {meals.map((saved) => (
              <option key={saved.id} value={saved.id}>
                {saved.name}
              </option>
            ))}
          </select>
          <button type="button" className="secondary" onClick={add}>
            Add
          </button>
        </div>
      </div>
      {/* Kept on the page, so that screen readers read out each message put in it. */}
      <p role="status" className={`day-news ${message?.error ? "error" : "muted"}`}>
        {message?.text}
      </p>
    </section>
  );
}
