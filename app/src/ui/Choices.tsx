/** A few choices as tiles, one of which stays pressed: the options of Balance and of ingredients, and settings. */

import { useId, type ReactNode } from "react";

export function Choice({ on, onPick, children }: { on: boolean; onPick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="tile" aria-pressed={on} onClick={onPick}>
      {children}
    </button>
  );
}

/** Choices under their heading; `className` says how many go side by side (styles.css). */
export function Choices({ title, className, children }: { title: string; className: string; children: ReactNode }) {
  const id = useId();
  return (
    <div className="option-group" role="group" aria-labelledby={id}>
      <h3 id={id}>{title}</h3>
      <div className={`tiles ${className}`}>{children}</div>
    </div>
  );
}
