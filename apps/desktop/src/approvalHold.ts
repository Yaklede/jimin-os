/**
 * An approval waits a few seconds on screen before anything is written to Redmine or Chat,
 * so the owner can take it back. Nothing is sent to the server while it waits.
 */
export const APPROVAL_HOLD_MS = 5_000;

/** How long approvals wait. Only a design-preview build may turn the wait off, for older regression flows. */
export function approvalHoldMs(): number {
  const previewOff =
    import.meta.env.VITE_DESIGN_PREVIEW === "1" &&
    new URLSearchParams(globalThis.location?.search ?? "").get(
      "approval-hold",
    ) === "0";
  return previewOff ? 0 : APPROVAL_HOLD_MS;
}

/** Thrown to the approve button when the owner takes the approval back: not a failure. */
export class ApprovalUndone extends Error {
  constructor() {
    super("approval undone");
    this.name = "ApprovalUndone";
  }
}

export function isApprovalUndone(error: unknown): boolean {
  return error instanceof ApprovalUndone;
}

/** Holds approvals by receipt key; each settles once, by timer, by "지금 반영하기" or by "되돌리기". */
export function createApprovalHolds(delay = APPROVAL_HOLD_MS) {
  const held = new Map<
    number,
    { resolve(go: boolean): void; timer: ReturnType<typeof setTimeout> }
  >();
  const settle = (key: number, go: boolean) => {
    const entry = held.get(key);
    if (!entry) return;
    held.delete(key);
    clearTimeout(entry.timer);
    entry.resolve(go);
  };
  return {
    /** Resolves true when the approval should go ahead, false when it was taken back. */
    hold(key: number): Promise<boolean> {
      // Only one approval waits at a time: a newer one sends the earlier one right away.
      for (const earlier of [...held.keys()]) settle(earlier, true);
      return new Promise<boolean>((resolve) => {
        held.set(key, {
          resolve,
          timer: setTimeout(() => settle(key, true), delay),
        });
      });
    },
    sendNow(key: number) {
      settle(key, true);
    },
    undo(key: number) {
      settle(key, false);
    },
  };
}
