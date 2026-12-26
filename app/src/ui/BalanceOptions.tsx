/**
 * What's in Balance's "⋯" popup: the meal's target ratio, how Balance changes the meal, what it
 * rounds amounts to, how carbs count, and optional limits for the whole meal. The ratio, carbs and
 * limits belong to the meal and are saved with it; the rest is kept for the device.
 */

import { useState } from "react";
import { aimedItem } from "../balanced";
import { KEPT_CALORIES, METHOD_TEXT, OPTION_TEXT } from "../explain";
import type { LimitName } from "../ketoBalance";
import { limitsSet, type Goals, type MealLimits, type MealState } from "../meal";
import { METHODS, type Settings } from "../settings";
import { joinWords } from "../sources";
import { Choice, Choices } from "./Choices";
import { NumberField } from "./NumberField";

const PRESETS = [1, 1.5, 2, 3, 4];   // common ratios, one tap each
/** The meal limits, in the order shown: name, label and unit. */
const LIMIT_ROWS: [LimitName, string, string][] = [
  ["kcal", "Calories", "kcal"],
  ["fat", "Fat", "g"],
  ["protein", "Protein", "g"],
  ["carbs", "Carbs", "g"],
];

interface Props {
  meal: MealState;
  settings: Settings;
  onGoals: (goals: Partial<Goals>) => void;
  onSettings: (settings: Partial<Settings>) => void;
}

export function BalanceOptions({ meal, settings, onGoals, onSettings }: Props) {
  const { goals } = meal;
  const aimed = aimedItem(meal);
  return (
    <>
      <Choices title="Goal ratio" className="ratios">
        {PRESETS.map((ratio) => (
          <Choice key={ratio} on={goals.ratio === ratio} onPick={() => onGoals({ ratio })}>
            {ratio}:1
          </Choice>
        ))}
      </Choices>
      <div className="ratio-input">
        <label htmlFor="goal-ratio">Or another</label>
        <NumberField id="goal-ratio" value={goals.ratio} aria-describedby="goal-ratio-help"
                     onValue={(ratio) => ratio !== null && ratio > 0 && onGoals({ ratio })} />
        <span>: 1</span>
      </div>
      <p id="goal-ratio-help" className="muted">Grams of fat for every gram of protein and carbs together.</p>
      <Choices title="How to change the meal" className="one">
        {METHODS.map((method) => (
          <Choice key={method} on={settings.method === method} onPick={() => onSettings({ method })}>
            <span>{METHOD_TEXT[method].title}</span>
            <span className="tile-text">{METHOD_TEXT[method].description}</span>
          </Choice>
        ))}
      </Choices>
      {aimed !== undefined && (
        <p className="note">
          Not used for now: {aimed.name} is set to {OPTION_TEXT[aimed.option].title}, which decides how the meal changes.
        </p>
      )}
      {aimed === undefined && settings.method === "proportional" && (
        <p className="muted">
          To make more or less of a recipe, set "at least" or "at most" for one of its ingredients, or for its calories
          under Meal limits.
        </p>
      )}
      <Choices title="Round to" className="two">
        <Choice on={!settings.kitchenMeasures} onPick={() => onSettings({ kitchenMeasures: false })}>Whole grams</Choice>
        <Choice on={settings.kitchenMeasures} onPick={() => onSettings({ kitchenMeasures: true })}>Kitchen measures</Choice>
      </Choices>
      <p className="muted">
        {settings.kitchenMeasures
          ? "For cooking without a scale: ¼ tsp, ½ tbsp or ¼ cup, by the amount, and whole eggs, slices and other pieces "
            + "(halves of big ones, such as a steak). Foods without such measures are still rounded to whole grams."
          : "For a kitchen scale. Liquids are rounded to whole ml."}
        {aimed === undefined && settings.method === "proportional" && " To keep proportions, amounts under 10 g are rounded to 0.1 g."}
      </p>
      <Choices title="Count carbs as" className="two">
        <Choice on={goals.netCarbs} onPick={() => onGoals({ netCarbs: true })}>Net carbs</Choice>
        <Choice on={!goals.netCarbs} onPick={() => onGoals({ netCarbs: false })}>Total carbs</Choice>
      </Choices>
      <p className="muted">Net carbs are total carbs minus fiber.</p>
      <MealLimitFields goals={goals} onGoals={onGoals} />
    </>
  );
}

/** Limits for the whole meal, folded away until they're wanted. */
function MealLimitFields({ goals, onGoals }: Pick<Props, "onGoals"> & { goals: Goals }) {
  const limits = goals.limits ?? {};
  const [open, setOpen] = useState(() => limitsSet(goals.limits).length > 0);
  const setLimit = (name: LimitName, side: 0 | 1, value: number | null) => {
    const bounds: [number | null, number | null] = [...(limits[name] ?? [null, null])];
    bounds[side] = value;
    const next: MealLimits = { ...limits, [name]: bounds };
    if (bounds[0] === null && bounds[1] === null) delete next[name];
    onGoals({ limits: next });
  };
  const label = (name: LimitName, text: string) => (name === "carbs" && goals.netCarbs ? "Net carbs" : text);
  const reversed = LIMIT_ROWS.filter(([name]) => {
    const [min, max] = limits[name] ?? [null, null];
    return min !== null && max !== null && min > max;
  }).map(([name, text]) => label(name, text).toLowerCase());
  return (
    <details className="meal-limits" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <strong>Meal limits</strong> <span className="muted">calories, fat, protein, carbs</span>
      </summary>
      <p className="muted">
        Balance keeps the whole meal within these too. Leave a box empty for no limit. Without calorie limits, it keeps
        calories {KEPT_CALORIES}.
      </p>
      <table>
        <thead>
          <tr>
            <td />
            <th scope="col">At least</th>
            <th scope="col">At most</th>
          </tr>
        </thead>
        <tbody>
          {LIMIT_ROWS.map(([name, text, unit]) => {
            const [min, max] = limits[name] ?? [null, null];
            const row = label(name, text);
            return (
              <tr key={name}>
                <th scope="row">
                  {row} <span className="unit">{unit}</span>
                </th>
                <td>
                  <NumberField allowBlank value={min} aria-label={`${row}, at least (${unit})`}
                               onValue={(value) => setLimit(name, 0, value)} />
                </td>
                <td>
                  <NumberField allowBlank value={max} aria-label={`${row}, at most (${unit})`}
                               onValue={(value) => setLimit(name, 1, value)} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {reversed.length > 0 && <p className="error">"At least" is more than "at most" for {joinWords(reversed)}.</p>}
    </details>
  );
}
