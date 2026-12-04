/**
 * One ingredient of the meal: its amount (with a household measure), what it adds to the meal, a
 * warning when its label's zeros may hide real amounts, and its options: keep it as it is, prefer
 * more or less of it, limits for Balance, portions, where its values are from, and Remove.
 */

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { GenericFood, Per100 } from "../foodData";
import { formatAmount, formatGrams, formatKcal, formatRatio } from "../format";
import { householdAmount } from "../household";
import { contribution, foodRatio, type Ingredient, type Like, type MealAction } from "../meal";
import { canMatchPrecisely } from "../preciseMatch";
import { describeSource, factsLine, labelZeroWarning } from "../sources";
import type { FoodDataState } from "./hooks";
import { NumberField } from "./NumberField";
import { PreciseMatch } from "./PreciseMatch";

/** The choices under "When balancing", which Favor what I like uses. */
const PREFERENCES: [Like, string][] = [
  [1, "Prefer more of it"],
  [0, "No preference"],
  [-1, "Prefer less of it"],
];

interface Props {
  item: Ingredient;
  netCarbs: boolean;
  food: FoodDataState;
  onChange: (action: MealAction) => void;
  /** A change that can be undone, and what to say about it. */
  onUndoableChange: (message: string, action: MealAction) => void;
}

export function IngredientRow({ item, netCarbs, food, onChange, onUndoableChange }: Props) {
  const [open, setOpen] = useState(false);
  const [matching, setMatching] = useState(false);
  const findMatch = useRef<HTMLButtonElement>(null);
  /** Closes the search for a more precise match; the focus goes back to the link that opened it. */
  const stopMatching = () => {
    flushSync(() => setMatching(false));
    findMatch.current?.focus();
  };
  const update = (changes: Extract<MealAction, { type: "update" }>["changes"]) =>
    onChange({ type: "update", id: item.id, changes });
  const share = contribution(item, netCarbs);
  const source = describeSource(item.source);
  const warning = labelZeroWarning(item);
  const ownRatio = foodRatio(item.per100, netCarbs);
  const household = householdAmount(item, item.amount);
  const reversed = item.min !== null && item.max !== null && item.min > item.max;
  const optionsId = `options-${item.id}`;
  const amountId = `amount-${item.id}`;
  /** Fills in the label's zeros from the lab-measured food picked (with Undo). */
  const useLabValues = (per100: Per100, lab: GenericFood) => {
    if (item.source.kind !== "usda") return;
    setMatching(false);
    onUndoableChange(`Filled in the label's zeros for ${item.name}.`, {
      type: "values", id: item.id, per100, source: { ...item.source, precise: true, lab: { id: lab.id, name: lab.name } },
    });
  };

  return (
    <li className="ingredient">
      <div className="ingredient-main">
        <div className="ingredient-name">
          <label htmlFor={amountId} className="name">
            {item.name}
          </label>
          {item.brand !== null && <span className="brand">{item.brand}</span>}
          {(item.locked || item.like !== 0) && (
            <span className="badges">
              {item.locked && <span className="badge">Kept as is</span>}
              {item.like === 1 && <span className="badge">Prefer more</span>}
              {item.like === -1 && <span className="badge">Prefer less</span>}
            </span>
          )}
        </div>
        <div className="amount-box">
          <div className="amount">
            <NumberField
              id={amountId}
              value={item.amount}
              onValue={(amount) => amount !== null && update({ amount })}
            />
            <span className="unit">{item.basis}</span>
          </div>
          {household !== null && <span className="household">≈ {household}</span>}
        </div>
      </div>
      <p className="ingredient-facts">
        fat {formatGrams(share.fat)} g · protein {formatGrams(share.protein)} g · {netCarbs ? "net carbs" : "carbs"}{" "}
        {formatGrams(share.carbs)} g · {formatKcal(share.kcal)} kcal
      </p>
      {warning !== null && (
        <p className="note">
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
      <button type="button" className="link-button" aria-expanded={open} aria-controls={optionsId} onClick={() => setOpen(!open)}>
        {open ? "Fewer options" : "Options"}
      </button>
      {open && (
        <div id={optionsId} className="ingredient-options">
          <label className="choice">
            <input type="checkbox" checked={item.locked} onChange={(event) => update({ locked: event.target.checked })} />
            Keep this amount as it is
          </label>
          <fieldset className="field" disabled={item.locked}>
            <legend>When balancing</legend>
            {PREFERENCES.map(([like, text]) => (
              <label className="choice" key={like}>
                <input type="radio" name={`like-${item.id}`} checked={item.like === like} onChange={() => update({ like })} />
                {text}
              </label>
            ))}
          </fieldset>
          <fieldset className="field limits" disabled={item.locked}>
            <legend>Limits for Balance</legend>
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
          {item.portions.length > 0 && (
            <div className="portions" role="group" aria-label="Set the amount to">
              {item.portions.map(([label, amount]) => (
                <button type="button" key={label} onClick={() => update({ amount: Math.round(amount * 10) / 10 })}>
                  {label} · {formatAmount(amount)} {item.basis}
                </button>
              ))}
            </div>
          )}
          <p className="muted">
            Per 100 {item.basis}: {factsLine(item.per100, 100)}. On its own: {formatRatio(ownRatio)}.
          </p>
          <p className="muted">
            {source.text}
            {source.link !== null && (
              <>
                {" · "}
                <a href={source.link} target="_blank" rel="noreferrer">
                  see the record
                </a>
              </>
            )}
          </p>
          <button type="button" className="danger" onClick={() => onUndoableChange(`Removed ${item.name}.`, { type: "remove", id: item.id })}>
            Remove {item.name}
          </button>
        </div>
      )}
    </li>
  );
}
