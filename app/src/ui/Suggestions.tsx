/**
 * Balance's answer, under the Balance button: a card for each suggestion (each amount now and
 * suggested, and the meal's new totals), or why the meal can't reach its goals and what would help.
 */

import { explainProblem, roundingNote, STRATEGIES } from "../explain";
import { formatAmount, formatChange, formatGrams, formatKcal, formatRatio } from "../format";
import { householdAmount } from "../household";
import type { Suggestion } from "../ketoBalance";
import type { MealState } from "../meal";
import type { BalanceRun } from "./hooks";

interface Props {
  run: BalanceRun;
  meal: MealState;   // the meal that was balanced (runs are shown only while it's unchanged)
  /** Balance rounded to kitchen measures, which are then shown for the amounts now as well. */
  kitchenMeasures: boolean;
  onUse: (suggestion: Suggestion) => void;
}

/** The message when the meal is balanced already. */
const BALANCED = "Already balanced: the ratio is within 0.05 of your goal.";

/**
 * Balance's answer in a sentence, for screen readers ("" without a run): the page says it in a
 * status message that stays on the page, as the answer itself replaces "Balancing…".
 */
export function balanceNews(run: BalanceRun | null): string {
  if (run === null) return "";
  if (run.running) return "Balancing…";
  if (run.error !== null || run.result === null) return "Balance didn't work.";
  const result = run.result;
  if (result.status === "balanced") return BALANCED;
  if (result.status !== "ok" || result.problem !== null) {
    return explainProblem(result.problem ?? { code: "unknown" }, run.goalRatio, run.netCarbs).headline;
  }
  const count = result.suggestions.length;
  return count === 1 ? "One suggestion, below." : `${count} suggestions, below.`;
}

/** Balance's answer: suggestions to choose from, or why the meal can't reach its goals (announced by balanceNews). */
export function Suggestions({ run, meal, kitchenMeasures, onUse }: Props) {
  if (run.running) {
    return <p className="busy">Balancing…</p>;
  }
  if (run.error !== null || run.result === null) {
    return (
      <div className="card problem">
        <h2>Balance didn't work.</h2>
        <p>{run.error ?? "No answer came back."} Try again, or reload the page.</p>
      </div>
    );
  }
  const result = run.result;
  if (result.status === "balanced") {
    return (
      <p className="card done">{BALANCED}</p>
    );
  }
  if (result.status !== "ok" || result.problem !== null) {
    const explanation = explainProblem(result.problem ?? { code: "unknown" }, run.goalRatio, run.netCarbs);
    return (
      <div className="card problem">
        <h2>{explanation.headline}</h2>
        <p>{explanation.advice}</p>
        {explanation.details.length > 0 && (
          <ul>
            {explanation.details.map((detail) => (
              <li key={detail}>{detail}</li>
            ))}
          </ul>
        )}
      </div>
    );
  }
  return (
    <section aria-labelledby="suggestions-title" className="suggestions">
      <h2 id="suggestions-title">{result.suggestions.length === 1 ? "Suggestion" : "Suggestions"}</h2>
      <ol>
        {result.suggestions.map((suggestion) => (
          <SuggestionCard key={suggestion.strategy} suggestion={suggestion} meal={meal} kitchenMeasures={kitchenMeasures}
                          onUse={onUse} />
        ))}
      </ol>
    </section>
  );
}

function SuggestionCard({ suggestion, meal, kitchenMeasures, onUse }: Omit<Props, "run"> & { suggestion: Suggestion }) {
  const strategy = STRATEGIES[suggestion.strategy];
  const note = roundingNote(suggestion, kitchenMeasures);
  const titleId = `suggestion-${suggestion.strategy}`;
  const unchanged = meal.ingredients.length - suggestion.changed.length;
  return (
    <li className="card suggestion" aria-labelledby={titleId}>
      <div className="suggestion-head">
        <h3 id={titleId}>{strategy.title}</h3>
        <span className="suggestion-ratio">{formatRatio(suggestion.ratio)}</span>
      </div>
      <p className="muted">{strategy.description}</p>
      <table className="changes">
        <thead>
          <tr>
            <th scope="col">Ingredient</th>
            <th scope="col">Now</th>
            <th scope="col">Suggested</th>
          </tr>
        </thead>
        <tbody>
          {suggestion.changed.map((i) => {
            const item = meal.ingredients[i];
            const household = householdAmount(item, suggestion.amounts[i]);
            const before = kitchenMeasures ? householdAmount(item, item.amount) : null;
            return (
              <tr key={item.id}>
                <th scope="row">{item.name}</th>
                <td>
                  <span className="nowrap">
                    {formatAmount(item.amount)} {item.basis}
                  </span>
                  {before !== null && <span className="household">≈ {before}</span>}
                </td>
                <td>
                  <strong>
                    {formatAmount(suggestion.amounts[i])} {item.basis}
                  </strong>{" "}
                  <span className="change">({formatChange(suggestion.amounts[i] - item.amount)})</span>
                  {household !== null && <span className="household">≈ {household}</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {unchanged > 0 && (
        <p className="muted">
          {unchanged === 1 ? "1 other ingredient stays" : `${unchanged} other ingredients stay`} the same.
        </p>
      )}
      {note !== null && <p className="note">{note}</p>}
      <p className="muted">
        Then: fat {formatGrams(suggestion.totals.fat ?? 0)} g · protein {formatGrams(suggestion.totals.protein ?? 0)} g ·{" "}
        {meal.goals.netCarbs ? "net carbs" : "carbs"} {formatGrams(suggestion.totals.carbs ?? 0)} g ·{" "}
        {formatKcal(suggestion.totals.kcal ?? 0)} kcal
      </p>
      <button type="button" className="primary" onClick={() => onUse(suggestion)}>
        Use these amounts
      </button>
    </li>
  );
}
