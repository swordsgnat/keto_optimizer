/** The gauge at the top of the main screen: the meal's ratio against its goal, and its totals. */

import { formatGrams, formatKcal, formatRatio } from "../format";
import type { LimitName } from "../ketoBalance";
import type { Goals, MealStatus, MealSummary } from "../meal";

const STATUS_TEXT: Record<MealStatus, string> = {
  empty: "Add ingredients to see the meal's ratio.",
  "no-ratio": "The ratio needs some protein or carbs in the meal.",
  "check-limits": "Check the limits you set: an \"at least\" is more than its \"at most\".",
  below: "Below your goal.",
  above: "Above your goal.",
  "outside-limits": "On your goal, but outside a limit you set.",
  "on-target": "On target.",
};

interface Props {
  summary: MealSummary;
  goals: Goals;
  onEditGoals: () => void;
}

/** "(at least 25)", "(at most 600)" or "(25–40)": a meal limit, after the total it's for. */
function limitText(min: number | null, max: number | null, format: (value: number) => string): string {
  if (min !== null && max !== null) return `(${format(min)}–${format(max)})`;
  return min !== null ? `(at least ${format(min)})` : `(at most ${format(max!)})`;
}

/** The meal's ratio against the goal, with its totals (and any limits set for them). */
export function RatioGauge({ summary, goals, onEditGoals }: Props) {
  const { ratio, status } = summary;
  const shown = ratio !== null && Number.isFinite(ratio) ? ratio : null;
  const scale = Math.max(goals.ratio * 2, (shown ?? 0) * 1.1, 1);
  const position = (value: number) => `${Math.min(100, (value / scale) * 100)}%`;
  const total = (name: LimitName, label: string) => {
    const format = name === "kcal" ? formatKcal : formatGrams;
    const text = name === "kcal" ? `${format(summary.kcal)} kcal` : `${label} ${format(summary[name])} g`;
    const [min, max] = goals.limits?.[name] ?? [null, null];
    if (min === null && max === null) return <span key={name}>{text}</span>;
    // Within Balance's feasibility, as summarize counts it.
    const outside = (min !== null && summary[name] < min - 1e-6) || (max !== null && summary[name] > max + 1e-6);
    return (
      <span key={name} className={outside ? "outside" : undefined}>
        {text} {limitText(min, max, format)}
        {outside && <span className="visually-hidden"> (outside the limit)</span>}
      </span>
    );
  };
  const totals = [total("fat", "fat"), total("protein", "protein"), total("carbs", goals.netCarbs ? "net carbs" : "carbs"),
                  total("kcal", "")];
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
      {status !== "empty" && status !== "check-limits" && (
        <p className="gauge-totals">
          {totals.flatMap((part, i) => (i === 0 ? [part] : [" · ", part]))}
        </p>
      )}
    </section>
  );
}
