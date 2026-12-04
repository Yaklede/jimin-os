import type { WorkFeedbackAction } from "../copy/workFeedback";

export type WorkFeedbackNotice = {
  id: number;
  action: WorkFeedbackAction;
  phase: "submitting" | "complete";
};

// A newer explicit action owns the corner; late responses cannot change it.
export function settleWorkFeedback(
  current: WorkFeedbackNotice | undefined,
  id: number,
  confirmed: boolean,
): WorkFeedbackNotice | undefined {
  if (!current || current.id !== id) return current;
  return confirmed ? { ...current, phase: "complete" } : undefined;
}
