/** What was just done, with a way back. */

import { useFocusIfLost } from "./hooks";

/** `id` tells one from the next. */
export interface Undo {
  id: number;
  message: string;
  run: () => void;
}

/** The message, with Undo. It takes the focus if the control that did it is gone (an ingredient's trash can). */
export function UndoMessage({ message, onUndo }: { message: string; onUndo: () => void }) {
  const ref = useFocusIfLost<HTMLDivElement>();
  return (
    <div className="undo" ref={ref} tabIndex={-1}>
      <span>{message}</span>
      <button type="button" className="link-button" onClick={onUndo}>
        Undo
      </button>
    </div>
  );
}
