import { formatGrams, formatKcal, formatRatio } from "../format";
import type { Goals, MealStatus, MealSummary } from "../meal";

const STATUS_TEXT: Record<MealStatus, string> = {
  empty: "Add ingredients to see the meal's ratio.",
  "no-ratio": "The ratio needs some protein or carbs in the meal.",
  below: "Below your goal.",
  above: "Above your goal.",
  "outside-limits": "On your goal, but an amount is outside the limits you set.",
  "on-target": "On target.",
};

interface Props {
  summary: MealSummary;
  goals: Goals;
  onEditGoals: () => void;
}

/** The meal's ratio against the goal, with its totals. */
export function RatioGauge({ summary, goals, onEditGoals }: Props) {
  const { ratio, status } = summary;
  const shown = ratio !== null && Number.isFinite(ratio) ? ratio : null;
  const scale = Math.max(goals.ratio * 2, (shown ?? 0) * 1.1, 1);
  const position = (value: number) => `${Math.min(100, (value / scale) * 100)}%`;
  return (
    <section className="card gauge" aria-label="Ratio">
      <div className="gauge-numbers">
        <div>
          <span className="gauge-label">Ratio</span>
          <span className="gauge-ratio">{status === "empty" ? "–" : formatRatio(ratio)}</span>
        </div>
        <button type="button" className="gauge-goal" onClick={onEditGoals}>
          Goal <strong>{formatRatio(goals.ratio)}</strong>
        </button>
      </div>
      <div className="gauge-track" aria-hidden="true">
        {shown !== null && <div className={`gauge-fill status-${status}`} style={{ width: position(shown) }} />}
        <div className="gauge-target" style={{ left: position(goals.ratio) }} />
      </div>
      <p className={`gauge-status status-${status}`} role="status">
        {STATUS_TEXT[status]}
      </p>
      {status !== "empty" && (
        <p className="gauge-totals">
          fat {formatGrams(summary.fat)} g · protein {formatGrams(summary.protein)} g ·{" "}
          {goals.netCarbs ? "net carbs" : "carbs"} {formatGrams(summary.carbs)} g · {formatKcal(summary.kcal)} kcal
        </p>
      )}
    </section>
  );
}
