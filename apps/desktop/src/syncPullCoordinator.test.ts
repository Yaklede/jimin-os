import { afterEach, describe, expect, it, vi } from "vitest";

import { SyncPullCoordinator } from "./syncPullCoordinator";

afterEach(() => vi.useRealTimers());

describe("sync pull coordinator", () => {
  it("releases a stalled pull and still drains the latest signal", async () => {
    vi.useFakeTimers();
    const coordinator = new SyncPullCoordinator(40);
    let aborted: AbortSignal | undefined;
    const pending = coordinator.request(async (signal) => {
      aborted = signal;
      await new Promise<void>(() => undefined);
    });
    const latest = vi.fn(async () => undefined);
    coordinator.request(latest);
    await vi.advanceTimersByTimeAsync(40);
    await pending;
    expect(aborted?.aborted).toBe(true);
    expect(latest).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not let an old pull clear a replacement after session reset", async () => {
    const coordinator = new SyncPullCoordinator();
    const old = coordinator.request(
      async () => new Promise<void>(() => undefined),
    );
    const cancelled = expect(old).rejects.toMatchObject({ name: "AbortError" });
    coordinator.reset();
    const replacement = vi.fn(async () => undefined);
    await coordinator.request(replacement);
    await cancelled;
    expect(replacement).toHaveBeenCalledTimes(1);
  });
  it("preserves one trailing pull when a cursor arrives during refresh", async () => {
    const coordinator = new SyncPullCoordinator();
    let releaseFirst: (() => void) | undefined;
    const firstBlocked = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const firstOperation = vi.fn(async () => {
      await firstBlocked;
    });
    const trailingOperation = vi.fn(async () => undefined);

    const first = coordinator.request(firstOperation);
    const trailing = coordinator.request(trailingOperation);
    releaseFirst?.();
    await Promise.all([first, trailing]);

    expect(firstOperation).toHaveBeenCalledTimes(1);
    expect(trailingOperation).toHaveBeenCalledTimes(1);
  });

  it("coalesces repeated overlapping pulses into one trailing refresh", async () => {
    const coordinator = new SyncPullCoordinator();
    let releaseFirst: (() => void) | undefined;
    const firstBlocked = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const firstOperation = vi.fn(async () => {
      await firstBlocked;
    });
    const trailingOperation = vi.fn(async () => undefined);

    const pull = coordinator.request(firstOperation);
    coordinator.request(trailingOperation);
    coordinator.request(trailingOperation);
    coordinator.request(trailingOperation);
    releaseFirst?.();
    await pull;

    expect(firstOperation).toHaveBeenCalledTimes(1);
    expect(trailingOperation).toHaveBeenCalledTimes(1);
  });

  it("clears a failed pull so a later reconciliation can recover", async () => {
    const coordinator = new SyncPullCoordinator();

    await expect(
      coordinator.request(async () => {
        throw new Error("offline");
      }),
    ).rejects.toThrow("offline");

    const recovered = vi.fn(async () => undefined);
    await coordinator.request(recovered);
    expect(recovered).toHaveBeenCalledTimes(1);
  });
});
