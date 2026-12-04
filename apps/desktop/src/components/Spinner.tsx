import { LoaderCircle } from "lucide-react";

/**
 * The one "this button is working" mark. It takes the text color of whatever holds it, so it
 * reads on a filled primary button and on a quiet one alike. Status text belongs in the button's
 * label or a live region, never here.
 */
export function Spinner({ className }: { className?: string }) {
  return (
    <LoaderCircle
      className={["spinner", className].filter(Boolean).join(" ")}
      aria-hidden="true"
    />
  );
}
