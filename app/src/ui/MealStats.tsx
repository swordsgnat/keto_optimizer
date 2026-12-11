/** The card under each side: the ratio against the goal, and the totals, with any limits set for them. */

import { formatGrams, formatKcal, formatRatio } from "../format";
import type { LimitName } from "../ketoBalance";
import type { Goals, MealStatus, MealSummary } from "../meal";

const STATUS_TEXT: Record<MealStatus, string> = {
  empty: "Nothing to add up yet",
  "no-ratio": "Needs some protein or carbs",
  "check-limits": "Check the limits: an \"at least\" is more than its \"at most\"",
  below: "Below your goal",
  above: "Above your goal",
  close: "Close to your goal",
  "outside-limits": "On your goal, but outside a limit",
  "on-target": "On target",
};

/** The bar is this many times the goal long, so the mark for the goal stays in one place. */
const SCALE = 1.5;

/** "at least 25", "at most 600" or "25–40": a limit for the meal, under the total it's for. */
function limitText(min: number | null, max: number | null, format: (value: number) => string): string {
  if (min !== null && max !== null) return `${format(min)}–${format(max)}`;
  return min !== null ? `at least ${format(min)}` : `at most ${format(max!)}`;
}

interface Props {
  /** Which side's totals these are, for screen readers. */
  label: string;
  /** Null while there are no amounts to add up; `none` then says so. */
  summary: MealSummary | null;
  none?: string;
  goals: Goals;
  /** The amounts are being typed: their status is read out as it changes. */
  live?: boolean;
}

export function MealStats({ label, summary, none = "", goals, live = false }: Props) {
  const counted = summary !== null && summary.status !== "empty" && summary.status !== "check-limits" ? summary : null;
  const ratio = counted?.ratio ?? null;
  const status = summary?.status ?? "empty";
  const cell = (name: LimitName, text: string) => {
    const format = name === "kcal" ? formatKcal : formatGrams;
    const [min, max] = goals.limits?.[name] ?? [null, null];
    const value = counted?.[name] ?? null;
    // Within Balance's feasibility, as summarize counts it.
    const outside = value !== null && ((min !== null && value < min - 1e-6) || (max !== null && value > max + 1e-6));
    return (
      <div key={name} className={outside ? "outside" : undefined}>
        <dt>{text}</dt>
        <dd>
          <span className="value">{value === null ? "–" : `${format(value)} ${name === "kcal" ? "kcal" : "g"}`}</span>
          {(min !== null || max !== null) && (
            <span className="limit">
              {" "}
              {limitText(min, max, format)}
              {outside && <span className="visually-hidden"> (outside the limit)</span>}
            </span>
          )}
        </dd>
      </div>
    );
  };
  return (
    <section className="card stats" aria-label={label}>
      <div className="stats-ratio">
        <span className="ratio">
          <span className="visually-hidden">Ratio </span>
          {formatRatio(ratio)}
        </span>
        <span className={`status status-${status}`} role={live ? "status" : undefined}>
          {summary === null ? none : STATUS_TEXT[status]}
        </span>
      </div>
      <div className="track" aria-hidden="true">
        <div className={`fill status-${status}`} style={{ width: `${Math.min(1, (ratio ?? 0) / (goals.ratio * SCALE)) * 100}%` }} />
        {/* Not while there's nothing to compare with the goal: no ingredients, or no balanced amounts. */}
        {summary !== null && status !== "empty" && <div className="goal-mark" style={{ left: `${100 / SCALE}%` }} />}
      </div>
      <dl>
        {cell("kcal", "Calories")}
        {cell("fat", "Fat")}
        {cell("protein", "Protein")}
        {cell("carbs", goals.netCarbs ? "Net carbs" : "Carbs")}
      </dl>
    </section>
  );
}
