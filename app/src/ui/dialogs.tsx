/**
 * What opens over the main screen: sheets (Add an ingredient, Meals, Settings), and the popups of
 * the "⋯" buttons, which open next to their button on a computer and as a sheet at the bottom of
 * a phone's screen. Both are dialog elements: the browser puts the focus in them, and back on the
 * button that opened them when they close.
 */

import { useEffect, useId, useRef, useState, type FocusEvent, type ReactNode, type RefObject } from "react";
import { isNarrow } from "./hooks";
import { Icon } from "./icons";

/** Opens a dialog when it's first shown: over the page, which can't be used until it closes (modal), or beside it. */
function useDialog(onClose: () => void, modal: boolean) {
  const ref = useRef<HTMLDialogElement>(null);
  const closing = useRef(false);
  useEffect(() => {
    const element = ref.current;
    if (element === null || element.open) return;
    if (modal) {
      element.showModal();
    } else {
      element.show();
      element.scrollIntoView({ block: "nearest" });
    }
  }, []);
  /**
   * Closes it as the browser does on Escape, which puts the focus back where it was, and tells
   * the page at once: the dialog's close event comes later, and it could be opened again before it.
   */
  const close = () => {
    closing.current = true;
    ref.current?.close();
    onClose();
  };
  const events = {
    onCancel: close,   // Escape (or Back on Android)
    onClose: () => closing.current || onClose(),   // closed some other way
  };
  return { ref, close, events };
}

function Head({ id, title, onClose }: { id: string; title: string; onClose: () => void }) {
  return (
    <div className="sheet-head">
      <h2 id={id}>{title}</h2>
      <button type="button" className="icon-button close" aria-label="Close" onClick={onClose}>
        <Icon name="close" size={18} />
      </button>
    </div>
  );
}

interface SheetProps {
  title: string;
  className?: string;
  onClose: () => void;
  /** What's in it, given how to close it. */
  children: (close: () => void) => ReactNode;
}

export function Sheet({ title, className = "", onClose, children }: SheetProps) {
  const { ref, close, events } = useDialog(onClose, true);
  const titleId = useId();
  return (
    <dialog ref={ref} className={`sheet ${className}`} aria-labelledby={titleId} {...events}>
      <Head id={titleId} title={title} onClose={close} />
      {children(close)}
    </dialog>
  );
}

interface PopupProps extends SheetProps {
  /** The button that opens it, and closes it again. */
  opener: RefObject<HTMLButtonElement | null>;
}

/**
 * A popup of options. Choices in it count at once, so it closes on a tap or click anywhere else,
 * or when the focus moves out of it.
 */
export function Popup({ title, className = "", opener, onClose, children }: PopupProps) {
  const [modal] = useState(isNarrow);
  const { ref, close, events } = useDialog(onClose, modal);
  const titleId = useId();
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (modal) return;   // the browser does this for a modal one
    // (By the event's path, as what was pressed may be gone from the popup by now.)
    const outside = (event: Event) => {
      const path = event.composedPath();
      if (![ref.current, opener.current].some((element) => element !== null && path.includes(element))) latest.current();
    };
    const escape = (event: KeyboardEvent) => event.key === "Escape" && latest.current();
    document.addEventListener("pointerdown", outside);
    document.addEventListener("click", outside);   // screen readers press buttons without a pointer
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("click", outside);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  const movedOut = (event: FocusEvent) => {
    const next = event.relatedTarget as Node | null;
    if (!modal && next !== null && !ref.current?.contains(next) && !opener.current?.contains(next)) close();
  };
  return (
    <dialog ref={ref} className={`popup ${className}`} aria-labelledby={titleId} {...events} onBlur={movedOut}
            // On a phone, a tap beside the popup is on the dialog itself (its contents are in the div).
            onClick={(event) => modal && event.target === ref.current && close()}>
      <div className="popup-content">
        <Head id={titleId} title={title} onClose={close} />
        {children(close)}
      </div>
    </dialog>
  );
}
