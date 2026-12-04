import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ApprovalUndone,
  createApprovalHolds,
  isApprovalUndone,
} from "./approvalHold";

describe("approval hold", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("goes ahead after the delay", async () => {
    const holds = createApprovalHolds(5_000);
    const result = holds.hold(1);
    await vi.advanceTimersByTimeAsync(4_999);
    let settled = false;
    void result.then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toBe(true);
  });

  it("stops when undone and ignores the timer afterwards", async () => {
    const holds = createApprovalHolds(5_000);
    const result = holds.hold(1);
    holds.undo(1);
    await expect(result).resolves.toBe(false);
    await vi.advanceTimersByTimeAsync(5_000);
    holds.sendNow(1);
  });

  it("sends now on request", async () => {
    const holds = createApprovalHolds(5_000);
    const result = holds.hold(2);
    holds.sendNow(2);
    await expect(result).resolves.toBe(true);
  });

  it("sends an earlier approval when a newer one starts waiting", async () => {
    const holds = createApprovalHolds(5_000);
    const first = holds.hold(1);
    const second = holds.hold(2);
    await expect(first).resolves.toBe(true);
    holds.undo(2);
    await expect(second).resolves.toBe(false);
  });

  it("tells an undo apart from a failure", () => {
    expect(isApprovalUndone(new ApprovalUndone())).toBe(true);
    expect(isApprovalUndone(new Error("network"))).toBe(false);
  });
});
