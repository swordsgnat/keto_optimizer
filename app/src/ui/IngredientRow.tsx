import { useState } from "react";
import { formatAmount, formatGrams, formatKcal, formatRatio } from "../format";
import { contribution, foodRatio, type Ingredient, type Like, type MealAction } from "../meal";
import { describeSource, factsLine, labelZeroWarning } from "../sources";
import { NumberField } from "./NumberField";

const PREFERENCES: [Like, string][] = [
  [1, "Prefer more of it"],
  [0, "No preference"],
  [-1, "Prefer less of it"],
];

interface Props {
  item: Ingredient;
  netCarbs: boolean;
  onChange: (action: MealAction) => void;
}

export function IngredientRow({ item, netCarbs, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const update = (changes: Extract<MealAction, { type: "update" }>["changes"]) =>
    onChange({ type: "update", id: item.id, changes });
  const share = contribution(item, netCarbs);
  const source = describeSource(item.source);
  const warning = labelZeroWarning(item);
  const ownRatio = foodRatio(item.per100, netCarbs);
  const reversed = item.min !== null && item.max !== null && item.min > item.max;
  const optionsId = `options-${item.id}`;
  const amountId = `amount-${item.id}`;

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
        <div className="amount">
          <NumberField
            id={amountId}
            value={item.amount}
            onValue={(amount) => amount !== null && update({ amount })}
          />
          <span className="unit">{item.basis}</span>
        </div>
      </div>
      <p className="ingredient-facts">
        fat {formatGrams(share.fat)} g · protein {formatGrams(share.protein)} g · {netCarbs ? "net carbs" : "carbs"}{" "}
        {formatGrams(share.carbs)} g · {formatKcal(share.kcal)} kcal
      </p>
      {warning !== null && <p className="note">{warning}</p>}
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
          <button type="button" className="danger" onClick={() => onChange({ type: "remove", id: item.id })}>
            Remove {item.name}
          </button>
        </div>
      )}
    </li>
  );
}
