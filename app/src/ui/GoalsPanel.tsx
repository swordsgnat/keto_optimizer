import type { Goals } from "../meal";
import { NumberField } from "./NumberField";

const PRESETS = [1, 1.5, 2, 3, 4];

interface Props {
  goals: Goals;
  onChange: (goals: Partial<Goals>) => void;
  onClose: () => void;
}

export function GoalsPanel({ goals, onChange, onClose }: Props) {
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
      <button type="button" className="secondary" onClick={onClose}>
        Done
      </button>
    </section>
  );
}
