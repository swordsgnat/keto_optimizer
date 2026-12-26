/**
 * The right side: the amounts Balance found, in the same order as the meal, with how much each
 * changed (as "×0.87" when Balance kept the proportions), and their totals underneath; or why the meal can't reach its goal and what would help.
 * Nothing here can be changed. When the meal is changed, it stays, marked out of date.
 */

import type { CSSProperties } from "react";
import { summarizeBalanced } from "../balanced";
import { balancedNotes, type Explanation } from "../explain";
import { formatAmount, formatChange, formatTimes } from "../format";
import { householdAmount } from "../household";
import type { BalancedMeal, Goals } from "../meal";
import { Icon } from "./icons";
import { MealStats } from "./MealStats";

interface Props {
  /** The amounts found, or why none were; both null until Balance has run. */
  balanced: BalancedMeal | null;
  explanation: Explanation | null;
  /** The meal, or how to balance it, was changed since. */
  outdated: boolean;
  running: boolean;
  /** The meal's goals, for the totals while there are no amounts. */
  goals: Goals;
  /** On a narrow screen, while the other side is shown. */
  hidden: boolean;
}

export function BalancedSide({ balanced, explanation, outdated, running, goals, hidden }: Props) {
  return (
    <section className={outdated ? "side outdated" : "side"} id="side-balanced" aria-labelledby="balanced-title" hidden={hidden}>
      <div className="card side-card">
        <div className="side-head">
          <h2 id="balanced-title">Balanced</h2>
          {outdated && <span className="out-of-date">Out of date</span>}
        </div>
        {explanation !== null ? (
          <div className="side-message problem">
            <h3>{explanation.headline}</h3>
            <p>{explanation.advice}</p>
            {explanation.details.length > 0 && (
              <ul>
                {explanation.details.map((detail) => (
                  <li key={detail}>{detail}</li>
                ))}
              </ul>
            )}
            {outdated && <Outdated />}
          </div>
        ) : balanced !== null ? (
          <>
            <ul className="rows" style={{ "--count": Math.max(1, balanced.ingredients.length) } as CSSProperties}>
              {balanced.ingredients.map((item, i) => (
                <BalancedRow key={item.id} balanced={balanced} index={i} />
              ))}
            </ul>
            <div className="side-foot notes">
              {outdated ? <Outdated /> : balancedNotes(balanced).map((note) => <p key={note}>{note}</p>)}
            </div>
          </>
        ) : (
          <div className="side-message waiting">
            {running ? (
              <p>Balancing…</p>
            ) : (
              <>
                <p>
                  <strong>The balanced amounts will show here</strong>
                </p>
                <p className="muted">Press Balance to see them. Your own amounts stay as you typed them.</p>
              </>
            )}
          </div>
        )}
      </div>
      <MealStats
        label="The balanced meal's totals"
        summary={balanced === null || explanation !== null ? null : summarizeBalanced(balanced)}
        none={explanation !== null ? "No result" : "Not balanced yet"}
        goals={balanced?.goals ?? goals}
      />
    </section>
  );
}

const Outdated = () => <p>Your meal changed. Press Balance to update.</p>;

/** One ingredient's balanced amount, and how much it changed. */
function BalancedRow({ balanced, index }: { balanced: BalancedMeal; index: number }) {
  const item = balanced.ingredients[index];
  const amount = balanced.amounts[index];
  const change = formatChange(amount - item.amount);
  const household = householdAmount(item, amount);
  const inProportion = balanced.strategy === "proportional" && item.amount > 0;
  return (
    <li className="line">
      <div className="row-name">
        <span className="name">{item.name}</span>
        {amount === 0 ? (
          <span className="details">leave it out</span>
        ) : household !== null && (
          <span className="details household">≈ {household}</span>
        )}
      </div>
      <div className="row-result">
        <strong>
          {formatAmount(amount)} {item.basis}
        </strong>
        {change === "0" ? (
          <span className="unchanged">no change</span>
        ) : (
          <span className="change">
            <Icon name={amount > item.amount ? "up" : "down"} size={14} />
            {inProportion ? formatTimes(amount / item.amount) : `${change} ${item.basis}`}
          </span>
        )}
      </div>
    </li>
  );
}
