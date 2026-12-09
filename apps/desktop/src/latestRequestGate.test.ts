import { afterEach, describe, expect, it, vi } from "vitest";

import { LatestRequestGate } from "./latestRequestGate";
afterEach(() => vi.useRealTimers());

describe("LatestRequestGate", () => {
  it("retains a prefetched destination request when navigation adopts its context", async () => {
    const gate = new LatestRequestGate();
    let release!: (value: string) => void;
    let data = "";
    const pending = gate.run(
      "destination",
      () =>
        new Promise<string>((done) => {
          release = done;
        }),
      {
        data: (value) => {
          data = value;
        },
      },
    );
    gate.retain("destination");
    release("destination data");
    expect(await pending).toBe("destination data");
    expect(data).toBe("destination data");
  });
  it("does not let an old request clear loading owned by a newer read", async () => {
    const gate = new LatestRequestGate();
    let busy = false;
    let release!: (value: string) => void;
    const observer = {
      data: () => undefined,
      loading: (value: boolean) => {
        busy = value;
      },
    };
    const old = gate.run(
      "same-project",
      () => new Promise<string>(() => undefined),
      observer,
    );
    const latest = gate.run(
      "same-project",
      () =>
        new Promise<string>((done) => {
          release = done;
        }),
      observer,
    );
    await old;
    expect(busy).toBe(true);
    release("updated version");
    await latest;
    expect(busy).toBe(false);
  });

  it("preserves the last good data after a deadline and releases busy state", async () => {
    vi.useFakeTimers();
    const gate = new LatestRequestGate();
    let data = "last good data";
    let busy = false;
    let failure: unknown;
    const pending = gate.run(
      "home",
      () => new Promise<string>(() => undefined),
      {
        data: (value) => {
          data = value;
        },
        loading: (value) => {
          busy = value;
        },
        error: (error) => {
          failure = error;
        },
      },
      40,
    );
    await vi.advanceTimersByTimeAsync(40);
    await pending;
    expect(data).toBe("last good data");
    expect(busy).toBe(false);
    expect(failure).toMatchObject({ kind: "timeout" });
    expect(vi.getTimerCount()).toBe(0);
  });
  it("rejects a response that finishes after a newer request starts", () => {
    const gate = new LatestRequestGate();
    const first = gate.begin();
    const second = gate.begin();

    expect(gate.isCurrent(first)).toBe(false);
    expect(gate.isCurrent(second)).toBe(true);
  });

  it("rejects every pending response after a local state transition", () => {
    const gate = new LatestRequestGate();
    const pending = gate.begin();

    gate.invalidate();

    expect(gate.isCurrent(pending)).toBe(false);
  });

  it("keeps the new calendar data when an older month finishes last", async () => {
    const gate = new LatestRequestGate();
    let releaseOld!: (value: string) => void;
    let displayed = "";
    const observer = {
      loading: () => undefined,
      data: (v: string) => {
        displayed = v;
      },
      error: () => undefined,
    };
    const old = gate.run(
      "2026-12",
      () =>
        new Promise<string>((done) => {
          releaseOld = done;
        }),
      observer,
    );
    await gate.run("2027-01", async () => "January", observer);
    releaseOld("December");
    await old;
    expect(displayed).toBe("January");
  });
});
