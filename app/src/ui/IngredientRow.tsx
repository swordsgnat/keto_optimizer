/**
 * One ingredient of the meal, on the left side: its name, its amount (with a household measure),
 * what Balance may do with it, as icons, the "⋯" button for its options (IngredientOptions.tsx),
 * and the trash can, which removes it.
 */

import { useRef, useState } from "react";
import { OPTION_TEXT } from "../explain";
import { formatAmount } from "../format";
import { householdAmount } from "../household";
import type { Ingredient, MealAction } from "../meal";
import { labelZeroWarning } from "../sources";
import { Popup } from "./dialogs";
import type { FoodDataState } from "./hooks";
import { Icon } from "./icons";
import { IngredientOptions } from "./IngredientOptions";
import { NumberField } from "./NumberField";

interface Props {
  item: Ingredient;
  netCarbs: boolean;
  food: FoodDataState;
  onChange: (action: MealAction) => void;
  /** A change that can be undone, and what to say about it. */
  onUndoableChange: (message: string, action: MealAction) => void;
}

/** "at least 20 g", "at most 30 g" or "20–30 g"; null without limits. */
function limitsText({ min, max, basis }: Ingredient): string | null {
  if (min !== null && max !== null) return `${formatAmount(min)}–${formatAmount(max)} ${basis}`;
  if (min !== null) return `at least ${formatAmount(min)} ${basis}`;
  return max !== null ? `at most ${formatAmount(max)} ${basis}` : null;
}

export function IngredientRow({ item, netCarbs, food, onChange, onUndoableChange }: Props) {
  const [open, setOpen] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const amountId = `amount-${item.id}`;
  const household = householdAmount(item, item.amount);
  const limits = item.option === "fixed" ? null : limitsText(item);   // they don't count for a fixed amount
  const warning = labelZeroWarning(item) !== null;
  return (
    <li className="line ingredient">
      <div className="row-name">
        <label htmlFor={amountId} className="name">
          {item.name}
        </label>
        <span className="details">
          {item.brand !== null && <span className="brand">{item.brand}</span>}
          {household !== null && <span className="household">≈ {household}</span>}
          {item.option !== "free" && (
            <span className="chip">
              <Icon name={item.option} size={15} />
              {OPTION_TEXT[item.option].chip}
            </span>
          )}
          {limits !== null && (
            <span className="chip">
              <Icon name="limits" size={15} />
              {limits}
            </span>
          )}
        </span>
      </div>
      <div className="amount">
        <NumberField id={amountId} value={item.amount}
                     onValue={(amount) => amount !== null && onChange({ type: "update", id: item.id, changes: { amount } })} />
        <span className="unit">{item.basis}</span>
      </div>
      <button ref={more} type="button" className={warning ? "icon-button more has-note" : "icon-button more"}
              aria-label={`Options for ${item.name}${warning ? " (with a note about its label)" : ""}`}
              aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="more" size={22} />
      </button>
      {open && (
        <Popup title={item.name} className="ingredient-popup" opener={more} onClose={() => setOpen(false)}>
          {(close) => (
            <IngredientOptions item={item} netCarbs={netCarbs} food={food} onChange={onChange}
                               onUndoableChange={onUndoableChange} onClose={close} />
          )}
        </Popup>
      )}
      <button type="button" className="icon-button remove" aria-label={`Remove ${item.name}`}
              onClick={() => onUndoableChange(`Removed ${item.name}.`, { type: "remove", id: item.id })}>
        <Icon name="trash" />
      </button>
    </li>
  );
}
