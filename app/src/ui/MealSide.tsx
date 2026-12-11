/**
 * The left side: the meal as it's typed. Its ingredients can be changed, removed and added, and
 * its totals are underneath. Removing, clearing and the other bigger changes offer Undo here.
 */

import { useMemo, type CSSProperties, type RefObject } from "react";
import { summarize, type MealAction, type MealState } from "../meal";
import type { FoodDataState } from "./hooks";
import { Icon } from "./icons";
import { IngredientRow } from "./IngredientRow";
import { MealStats } from "./MealStats";
import { UndoMessage, type Undo } from "./Undo";

interface Props {
  meal: MealState;
  food: FoodDataState;
  undo: Undo | null;
  addButton: RefObject<HTMLButtonElement | null>;
  /** On a narrow screen, while the other side is shown. */
  hidden: boolean;
  onChange: (action: MealAction) => void;
  /** A change that can be undone, and what to say about it. */
  onUndoableChange: (message: string, action: MealAction) => void;
  onAdd: () => void;
  onClear: () => void;
  onUndo: (undo: Undo) => void;
}

export function MealSide({ meal, food, undo, addButton, hidden, onChange, onUndoableChange, onAdd, onClear, onUndo }: Props) {
  const summary = useMemo(() => summarize(meal), [meal]);
  const count = meal.ingredients.length;
  return (
    <section className="side" id="side-meal" aria-labelledby="meal-title" hidden={hidden}>
      <div className="card side-card">
        <div className="side-head">
          <h2 id="meal-title">Your meal</h2>
          {count > 0 && (
            <>
              <span className="muted count">{count === 1 ? "1 ingredient" : `${count} ingredients`}</span>
              <button type="button" className="link-button" onClick={onClear}>
                Clear<span className="visually-hidden"> the meal</span>
              </button>
            </>
          )}
        </div>
        {count === 0 ? (
          <p className="side-message muted">
            Add the foods in your meal: scan or type a barcode, search for a food, or enter the values from a label. Then
            press Balance for amounts that reach your goal.
          </p>
        ) : (
          <ul className="rows" style={{ "--count": count } as CSSProperties}>
            {meal.ingredients.map((item) => (
              <IngredientRow key={item.id} item={item} netCarbs={meal.goals.netCarbs} food={food} onChange={onChange}
                             onUndoableChange={onUndoableChange} />
            ))}
          </ul>
        )}
        <div className="side-foot">
          <button ref={addButton} type="button" className="secondary" onClick={onAdd}>
            <Icon name="plus" size={18} />
            Add an ingredient
          </button>
          {/* Kept on the page, so that screen readers read out each message put in it. */}
          <div role="status">
            {undo !== null && <UndoMessage key={undo.id} message={undo.message} onUndo={() => onUndo(undo)} />}
          </div>
          {meal.credit !== undefined && (
            <p className="credit muted">
              From{" "}
              <a href={meal.credit.link} target="_blank" rel="noreferrer">
                {meal.credit.recipe}
              </a>
              , a recipe by {meal.credit.author} on {meal.credit.site}
            </p>
          )}
        </div>
      </div>
      <MealStats label="Your meal's totals" summary={summary} goals={meal.goals} live />
    </section>
  );
}
