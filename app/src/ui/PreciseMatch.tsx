/**
 * "Find a more precise match", under an ingredient whose label shows zeros: a search of USDA's
 * lab-measured foods, starting from the product's name, and what the food picked would fill in.
 */

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { searchFoods, type GenericFood, type Per100 } from "../foodData";
import { formatAmount, formatGrams, formatKcal, trimmed } from "../format";
import type { Ingredient } from "../meal";
import type { Nutrient } from "../nutrition";
import { fillLabelZeros, suggestedQuery } from "../preciseMatch";
import { factsLine, joinWords } from "../sources";
import { focusLost, useFocusIfLost, useGenericFoods, type FoodDataState } from "./hooks";

const NAMES: Record<Nutrient, string> = { kcal: "calories", fat: "fat", protein: "protein", carbs: "carbs", fiber: "fiber" };
const names = (nutrients: readonly Nutrient[]) => joinWords(nutrients.map((nutrient) => NAMES[nutrient]));

interface Props {
  item: Ingredient;
  food: FoodDataState;
  onUse: (per100: Per100, lab: GenericFood) => void;
  onClose: () => void;
}

/** Pick a lab-measured food like the product, to fill in the zeros on its label (see preciseMatch.ts). */
export function PreciseMatch({ item, food, onUse, onClose }: Props) {
  const { foods, error } = useGenericFoods(food);
  const suggested = useMemo(() => (foods === null ? "" : suggestedQuery(item.name, foods)), [foods, item.name]);
  const [typed, setTyped] = useState<string | null>(null);
  const query = typed ?? suggested;
  const deferred = useDeferredValue(query);
  const results = useMemo(() => (foods === null ? [] : searchFoods(foods, deferred, 8)), [foods, deferred]);
  const [chosen, setChosen] = useState<GenericFood | null>(null);
  const searchId = `precise-${item.id}`;
  const search = useRef<HTMLInputElement>(null);
  // The link that opened this, or "Pick another food", had the focus and is gone: it goes to the search.
  useEffect(() => {
    if (chosen === null && focusLost()) search.current?.focus();
  }, [chosen]);

  return (
    <section className="precise-match" aria-label={`A more precise match for ${item.name}`}>
      <p className="muted">
        Pick the same kind of food from USDA's lab-measured foods. Its values fill in only the label's zeros, and only if
        they would still show as 0 for this label's serving.
      </p>
      {chosen !== null ? (
        <MatchResult item={item} lab={chosen} onUse={(per100) => onUse(per100, chosen)} onBack={() => setChosen(null)} />
      ) : (
        <>
          <div className="field">
            <label htmlFor={searchId}>Search foods</label>
            <input ref={search} id={searchId} type="search" autoComplete="off" value={query}
                   onChange={(event) => setTyped(event.target.value)} />
          </div>
          {error !== null && <p className="error">The food list couldn't load ({error}).</p>}
          {foods === null && error === null && <p className="busy">Loading the food list…</p>}
          {foods !== null && deferred.trim() !== "" && results.length === 0 && <p className="muted">No foods match.</p>}
          <ul className="plain results">
            {results.map((result) => (
              <li key={result.id}>
                <button type="button" className="choice-button" onClick={() => setChosen(result)}>
                  <strong>{result.name}</strong>
                  <span className="muted">
                    {" "}
                    · per 100 g: fat {formatAmount(result.fat)} g · protein {formatAmount(result.protein)} g · carbs{" "}
                    {formatAmount(result.carbs)} g
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="secondary" onClick={onClose}>
            Cancel
          </button>
        </>
      )}
    </section>
  );
}

function MatchResult({ item, lab, onUse, onBack }: {
  item: Ingredient;
  lab: GenericFood;
  onUse: (per100: Per100) => void;
  onBack: () => void;
}) {
  const ref = useFocusIfLost<HTMLDivElement>();   // in place of the food picked
  const match = fillLabelZeros(item, lab);
  const back = (
    <button type="button" className="secondary" onClick={onBack}>
      Pick another food
    </button>
  );
  if (match.kind !== "fills") {
    let why: string;
    if (match.kind === "nothing") {
      why = `"${lab.name}" has no ${names(match.zeros)} either, so there's nothing to fill in.`;
    } else {
      const amount = match.nutrient === "kcal"
        ? `${formatKcal(match.perServing)} kcal`
        : `${formatGrams(match.perServing)} g of ${NAMES[match.nutrient]}`;
      why = `"${lab.name}" doesn't fit this label: a ${formatAmount(match.serving)} ${item.basis} serving of it has ${amount}, `
        + "which the label would show instead of 0. Pick a closer food, or keep the label's values.";
    }
    return (
      <div className="match-result" ref={ref} tabIndex={-1}>
        <p>{why}</p>
        <div className="actions">{back}</div>
      </div>
    );
  }
  const amount = `${formatAmount(item.amount)} ${item.basis}`;
  return (
    <div className="match-result" ref={ref} tabIndex={-1}>
      <p>
        "{lab.name}" fits the label: it fills in {names(match.filled)}.
      </p>
      <dl className="facts">
        <dt>{amount} now</dt>
        <dd>{factsLine(item.per100, item.amount)}</dd>
        <dt>{amount} with these values</dt>
        <dd>{factsLine(match.per100, item.amount)}</dd>
      </dl>
      {item.basis === "ml" && (
        <p className="muted">
          Its values are per 100 g; 1 ml is taken as {match.gramsPerMl === null ? "1 g" : `${trimmed(match.gramsPerMl, 2)} g, from its household measures`}.
        </p>
      )}
      {match.differs.length > 0 && (
        <p className="warning">
          Its {names(match.differs)}{" "}
          {match.differs.length === 1 && !["kcal", "carbs"].includes(match.differs[0]) ? "differs" : "differ"} from the
          label's, so it may not be the same kind of food.
        </p>
      )}
      <div className="actions">
        <button type="button" className="primary" onClick={() => onUse(match.per100)}>
          Use these values
        </button>
        {back}
      </div>
    </div>
  );
}
