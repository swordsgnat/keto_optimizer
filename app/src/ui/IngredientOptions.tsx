/**
 * What's in an ingredient's "⋯" popup: what Balance may do with its amount, limits for Balance, a
 * note when its label's zeros may hide real amounts (with a search for a more precise match),
 * household portions to set the amount to, its nutrition facts, and where they're from.
 */

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { OPTION_TEXT } from "../explain";
import type { GenericFood, Per100 } from "../foodData";
import { formatAmount, formatGrams, formatKcal, formatRatio } from "../format";
import { contribution, foodRatio, OPTIONS, type Ingredient, type IngredientChanges, type MealAction } from "../meal";
import { canMatchPrecisely } from "../preciseMatch";
import { describeSource, factsLine, labelZeroWarning } from "../sources";
import { Choice } from "./Choices";
import type { FoodDataState } from "./hooks";
import { Icon } from "./icons";
import { NumberField } from "./NumberField";
import { PreciseMatch } from "./PreciseMatch";

interface Props {
  item: Ingredient;
  netCarbs: boolean;
  food: FoodDataState;
  onChange: (action: MealAction) => void;
  onUndoableChange: (message: string, action: MealAction) => void;
  onClose: () => void;
}

export function IngredientOptions({ item, netCarbs, food, onChange, onUndoableChange, onClose }: Props) {
  const [matching, setMatching] = useState(false);
  const findMatch = useRef<HTMLButtonElement>(null);
  /** Closes the search for a more precise match; the focus goes back to the link that opened it. */
  const stopMatching = () => {
    flushSync(() => setMatching(false));
    findMatch.current?.focus();
  };
  const update = (changes: IngredientChanges) => onChange({ type: "update", id: item.id, changes });
  const reversed = item.min !== null && item.max !== null && item.min > item.max;
  const warning = labelZeroWarning(item);
  const share = contribution(item, netCarbs);
  const source = describeSource(item.source);
  /** Fills in the label's zeros from the lab-measured food picked, and closes the popup, as Undo is under the meal. */
  const useLabValues = (per100: Per100, lab: GenericFood) => {
    if (item.source.kind !== "usda") return;
    onClose();
    onUndoableChange(`Filled in the label's zeros for ${item.name}.`, {
      type: "values", id: item.id, per100, source: { ...item.source, precise: true, lab: { id: lab.id, name: lab.name } },
    });
  };
  return (
    <>
      <div className="tiles options" role="group" aria-label="When balancing">
        {OPTIONS.map((option) => (
          <Choice key={option} on={item.option === option} onPick={() => update({ option })}>
            <Icon name={option} size={22} />
            <span>{OPTION_TEXT[option].title}</span>
          </Choice>
        ))}
      </div>
      <p className="muted option-text">{OPTION_TEXT[item.option].description}</p>
      <fieldset className="amount-limits" disabled={item.option === "fixed"}>
        <legend className="visually-hidden">Limits for Balance</legend>
        <label>
          At least
          <NumberField allowBlank value={item.min} onValue={(min) => update({ min })} />
          {item.basis}
        </label>
        <label>
          At most
          <NumberField allowBlank value={item.max} onValue={(max) => update({ max })} />
          {item.basis}
        </label>
        {reversed && <p className="error">"At least" is more than "at most".</p>}
      </fieldset>
      {warning !== null && (
        <p className="warning">
          {warning}
          {canMatchPrecisely(item) && !matching && (
            <>
              {" "}
              <button ref={findMatch} type="button" className="link-button" onClick={() => setMatching(true)}>
                Find a more precise match
              </button>
            </>
          )}
        </p>
      )}
      {matching && <PreciseMatch item={item} food={food} onUse={useLabValues} onClose={stopMatching} />}
      {item.portions.length > 0 && (
        <div className="portions" role="group" aria-label="Set the amount to">
          {item.portions.map(([label, amount]) => (
            <button type="button" key={label} onClick={() => update({ amount: Math.round(amount * 10) / 10 })}>
              {label} · {formatAmount(amount)} {item.basis}
            </button>
          ))}
        </div>
      )}
      <dl className="facts">
        <dt>
          In {formatAmount(item.amount)} {item.basis}
        </dt>
        <dd>
          {formatKcal(share.kcal)} kcal · fat {formatGrams(share.fat)} g · protein {formatGrams(share.protein)} g ·{" "}
          {netCarbs ? "net carbs" : "carbs"} {formatGrams(share.carbs)} g
        </dd>
        <dt>Per 100 {item.basis}</dt>
        <dd>{factsLine(item.per100, 100)}</dd>
        <dt>Ratio on its own</dt>
        <dd>{formatRatio(foodRatio(item.per100, netCarbs))}</dd>
      </dl>
      <p className="muted">
        {source.text}
        {source.link !== null && (
          <>
            {" · "}
            <a href={source.link} target="_blank" rel="noreferrer">
              {item.source.kind === "other" ? "see the page" : "see the record"}
            </a>
          </>
        )}
      </p>
    </>
  );
}
