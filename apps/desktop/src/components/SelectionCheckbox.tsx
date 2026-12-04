import { Square, SquareCheck, SquareMinus } from "lucide-react";
import "./selection.css";
import type { Ref } from "react";

/**
 * The one "pick this for a batch action" mark. It is square on purpose: a round mark in
 * this app means "complete this" (the to-do list), so selection never borrows that shape.
 * A real checkbox carries the state and focus; the icon only draws it.
 */
export function SelectionCheckbox({
  label,
  descriptionId,
  checked,
  mixed = false,
  disabled,
  inputRef,
  onChange,
}: {
  label: string;
  descriptionId?: string;
  checked: boolean;
  mixed?: boolean;
  disabled: boolean;
  inputRef?: Ref<HTMLInputElement>;
  onChange(checked: boolean): void;
}) {
  const Mark = mixed ? SquareMinus : checked ? SquareCheck : Square;
  return (
    <span className="selection-check">
      <input
        type="checkbox"
        aria-label={label}
        aria-describedby={descriptionId}
        checked={checked}
        ref={(input) => {
          if (input) input.indeterminate = mixed;
          if (typeof inputRef === "function") inputRef(input);
          else if (inputRef) inputRef.current = input;
        }}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <Mark aria-hidden="true" />
    </span>
  );
}

/** The row-level mark for lists where the whole row is the checkbox. */
export function SelectionMark({
  checked,
  className,
}: {
  checked: boolean;
  className?: string;
}) {
  const Mark = checked ? SquareCheck : Square;
  return (
    <Mark
      aria-hidden="true"
      className={["selection-mark", className].filter(Boolean).join(" ")}
      data-checked={checked}
    />
  );
}
