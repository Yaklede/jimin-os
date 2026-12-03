import { describe, expect, it } from "vitest";
import {
  settleWorkFeedback,
  type WorkFeedbackNotice,
} from "./workFeedbackState";

const pending: WorkFeedbackNotice = {
  id: 2,
  action: "taskSave",
  phase: "submitting",
};

describe("workspace work feedback", () => {
  it("confirms only the current action and clears a rejected or unconfirmed action", () => {
    expect(settleWorkFeedback(pending, 2, true)).toEqual({
      ...pending,
      phase: "complete",
    });
    expect(settleWorkFeedback(pending, 2, false)).toBeUndefined();
  });

  it("ignores an older request or expiry and does not restore feedback after clearing", () => {
    expect(settleWorkFeedback(pending, 1, true)).toBe(pending);
    expect(settleWorkFeedback(pending, 1, false)).toBe(pending);
    expect(settleWorkFeedback(undefined, 2, true)).toBeUndefined();
  });
});
