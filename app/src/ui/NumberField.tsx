/** The text field for numbers: amounts, limits and the goal. */

import { useEffect, useState, type InputHTMLAttributes } from "react";
import { formatAmount, parseAmount } from "../format";

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> {
  value: number | null;
  /** Called with each valid number typed; with null when the field is emptied, if `allowBlank`. */
  onValue: (value: number | null) => void;
  allowBlank?: boolean;
}

/**
 * A number typed as text, so that "12." or "0,5" can be typed on the way to a number. The
 * text follows `value` when it changes elsewhere (such as a suggestion being used).
 */
export function NumberField({ value, onValue, allowBlank = false, onBlur, ...props }: Props) {
  const [text, setText] = useState(value === null ? "" : formatAmount(value));
  const [invalid, setInvalid] = useState(false);

  useEffect(() => {
    setText((current) => {
      const shown = current.trim() === "" ? null : parseAmount(current);
      if (shown === value) return current;
      return value === null ? "" : formatAmount(value);
    });
    setInvalid(false);
  }, [value]);

  return (
    <input
      {...props}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={text}
      aria-invalid={invalid || undefined}
      onChange={(event) => {
        const next = event.target.value;
        setText(next);
        if (next.trim() === "") {
          setInvalid(!allowBlank);
          if (allowBlank) onValue(null);
          return;
        }
        const parsed = parseAmount(next);
        setInvalid(parsed === null);
        if (parsed !== null) onValue(parsed);
      }}
      onBlur={(event) => {
        if (invalid) {
          setText(value === null ? "" : formatAmount(value));
          setInvalid(false);
        }
        onBlur?.(event);
      }}
    />
  );
}
