import { ChevronRight, type LucideIcon } from "lucide-react";
import "./workspaceNextAction.css";

export function WorkspaceNextAction({
  kind,
  icon: Icon,
  reason,
  detail,
  action,
  onOpen,
  disabled = false,
}: {
  kind:
    "inflow" | "project" | "schedule" | "meeting" | "recovery" | "connection";
  icon: LucideIcon;
  reason: string;
  detail?: string;
  action: string;
  onOpen(): void;
  disabled?: boolean;
}) {
  return (
    <button
      className="workspace-next-action focus-visible-control"
      data-next-action={kind}
      type="button"
      disabled={disabled}
      onClick={onOpen}
    >
      <Icon className="workspace-next-action__icon" aria-hidden="true" />
      <span className="workspace-next-action__copy">
        <strong>{reason}</strong>
        {detail && <span>{detail}</span>}
      </span>
      <span className="workspace-next-action__label">
        {action} <ChevronRight aria-hidden="true" />
      </span>
    </button>
  );
}

export function focusWorkspaceActionTarget(
  element: HTMLElement | null | undefined,
) {
  if (!element?.getClientRects().length) return;
  element.scrollIntoView({
    block: "nearest",
    inline: "nearest",
    behavior: "instant",
  });
  element.focus({ preventScroll: true });
}
