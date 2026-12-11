/**
 * The middle: the goal, the Balance button, the "⋯" button with its popup of options
 * (BalanceOptions.tsx), and what they're set to.
 */

import { useRef, useState, type RefObject } from "react";
import { balanceSummary } from "../explain";
import { formatRatio } from "../format";
import type { Goals, MealState } from "../meal";
import type { Settings } from "../settings";
import { BalanceOptions } from "./BalanceOptions";
import { Popup } from "./dialogs";
import { Icon } from "./icons";

interface Props {
  meal: MealState;
  settings: Settings;
  running: boolean;
  /** The last answer in a sentence, for screen readers. */
  news: string;
  balanceButton: RefObject<HTMLButtonElement | null>;
  /** The goal is under the button with the rest, rather than above it (on a narrow screen). */
  compact: boolean;
  onBalance: () => void;
  onGoals: (goals: Partial<Goals>) => void;
  onSettings: (settings: Partial<Settings>) => void;
}

export function BalanceControl({ meal, settings, running, news, balanceButton, compact, onBalance, onGoals, onSettings }: Props) {
  const [open, setOpen] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const goal = formatRatio(meal.goals.ratio);
  const summary = balanceSummary(meal, settings);
  return (
    <div className="balance-control">
      {!compact && (
        <p className="goal">
          <span className="muted">Goal</span> <strong>{goal}</strong>
        </p>
      )}
      <div className="balance-group">
        <button
          ref={balanceButton}
          type="button"
          className="balance"
          disabled={meal.ingredients.length === 0}
          // Not disabled while it runs, which would take the focus away from it.
          aria-disabled={running || undefined}
          onClick={() => !running && onBalance()}
        >
          Balance
          <Icon name="arrow" size={22} />
        </button>
        <button ref={more} type="button" className="balance-more" aria-label="Options for Balance" aria-haspopup="dialog"
                aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name="more" size={22} />
        </button>
        {open && (
          <Popup title="Options for Balance" className="balance-popup" opener={more} onClose={() => setOpen(false)}>
            {() => <BalanceOptions meal={meal} settings={settings} onGoals={onGoals} onSettings={onSettings} />}
          </Popup>
        )}
      </div>
      <p className="balance-summary">{compact ? `Goal ${goal}. ${summary}` : summary}</p>
      {/* Kept on the page, so that screen readers read out each message put in it. */}
      <p className="visually-hidden balance-news" role="status">
        {news}
      </p>
    </div>
  );
}
