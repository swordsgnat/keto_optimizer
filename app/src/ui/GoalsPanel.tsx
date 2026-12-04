/**
 * The Goals panel: the meal's target ratio and how carbs count (saved with the meal), how Balance
 * rounds amounts (a setting for the device), optional limits for the whole meal, and, passed in
 * as children, offline use.
 */

import { useState, type ReactNode } from "react";
import type { LimitName } from "../ketoBalance";
import { limitsSet, type Goals, type MealLimits } from "../meal";
import { KEPT_CALORIES } from "../explain";
import type { Settings } from "../settings";
import { joinWords } from "../sources";
import { NumberField } from "./NumberField";

const PRESETS = [1, 1.5, 2, 3, 4];   // common ratios, one tap each
/** The meal limits, in the order shown: name, label and unit. */
const LIMIT_ROWS: [LimitName, string, string][] = [
  ["kcal", "Calories", "kcal"],
  ["protein", "Protein", "g"],
  ["carbs", "Carbs", "g"],
  ["fat", "Fat", "g"],
];

interface Props {
  goals: Goals;
  /** Settings for the device (not saved with the meal). */
  settings: Settings;
  onChange: (goals: Partial<Goals>) => void;
  onSettings: (settings: Partial<Settings>) => void;
  onClose: () => void;
  /** More settings for the device, after the goals (offline use). */
  children?: ReactNode;
}

export function GoalsPanel({ goals, settings, onChange, onSettings, onClose, children }: Props) {
  const limits = goals.limits ?? {};
  // Kept out of the way until wanted.
  const [showLimits, setShowLimits] = useState(() => limitsSet(goals.limits).length > 0);
  const setLimit = (name: LimitName, side: 0 | 1, value: number | null) => {
    const bounds: [number | null, number | null] = [...(limits[name] ?? [null, null])];
    bounds[side] = value;
    const next: MealLimits = { ...limits, [name]: bounds };
    if (bounds[0] === null && bounds[1] === null) delete next[name];
    onChange({ limits: next });
  };
  const label = (name: LimitName, text: string) => (name === "carbs" && goals.netCarbs ? "Net carbs" : text);
  const reversed = LIMIT_ROWS.filter(([name]) => {
    const [min, max] = limits[name] ?? [null, null];
    return min !== null && max !== null && min > max;
  }).map(([name, text]) => label(name, text).toLowerCase());

  return (
    <section className="card goals" aria-labelledby="goals-title">
      <h2 id="goals-title">Goals</h2>
      <div className="field">
        <label htmlFor="goal-ratio">Target ratio</label>
        <div className="ratio-input">
          <NumberField
            id="goal-ratio"
            value={goals.ratio}
            aria-describedby="goal-ratio-help"
            onValue={(ratio) => ratio !== null && ratio > 0 && onChange({ ratio })}
          />
          <span>: 1</span>
        </div>
        <p id="goal-ratio-help" className="muted">Grams of fat for every gram of protein and carbs together.</p>
        <div className="presets" role="group" aria-label="Common ratios">
          {PRESETS.map((ratio) => (
            <button type="button" key={ratio} aria-pressed={goals.ratio === ratio} onClick={() => onChange({ ratio })}>
              {ratio}:1
            </button>
          ))}
        </div>
      </div>
      <fieldset className="field">
        <legend>Carbs count as</legend>
        <label className="choice">
          <input type="radio" name="carbs" checked={goals.netCarbs} onChange={() => onChange({ netCarbs: true })} />
          Net carbs (total carbs minus fiber)
        </label>
        <label className="choice">
          <input type="radio" name="carbs" checked={!goals.netCarbs} onChange={() => onChange({ netCarbs: false })} />
          Total carbs
        </label>
      </fieldset>
      <fieldset className="field">
        <legend>Balance rounds amounts to</legend>
        <label className="choice">
          <input type="radio" name="rounding" checked={!settings.kitchenMeasures}
                 onChange={() => onSettings({ kitchenMeasures: false })} />
          Whole grams or ml, for a kitchen scale
        </label>
        <label className="choice">
          <input type="radio" name="rounding" checked={settings.kitchenMeasures}
                 onChange={() => onSettings({ kitchenMeasures: true })} />
          Kitchen measures, for cooking without a scale
        </label>
        {settings.kitchenMeasures && (
          <p className="muted">
            ¼ tsp, ½ tbsp or ¼ cup, by the amount, and whole eggs, slices and other pieces (halves of big ones, such as a
            steak). Foods without such measures are still rounded to whole grams.
          </p>
        )}
      </fieldset>
      {showLimits ? (
        <fieldset className="field meal-limits">
          <legend>Limits for this meal (optional)</legend>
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
        </fieldset>
      ) : (
        <p>
          <button type="button" className="link-button" onClick={() => setShowLimits(true)}>
            Limits for calories, protein, carbs or fat
          </button>
        </p>
      )}
      {children}
      <button type="button" className="secondary" onClick={onClose}>
        Done
      </button>
    </section>
  );
}
