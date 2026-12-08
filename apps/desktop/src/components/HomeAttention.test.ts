import { describe, expect, it } from "vitest";

import { lowerMuted } from "./HomeAttention";
import { todaysRemaining } from "./TodayStrip";

describe("lowerMuted", () => {
  it("keeps a mark while the count holds and lowers it when the count falls", () => {
    const muted = { delivery: 6 };
    expect(lowerMuted(muted, { delivery: 6, connection: 2, overdue: 0 })).toBe(
      muted,
    );
    expect(
      lowerMuted(muted, { delivery: 2, connection: 0, overdue: 0 }),
    ).toEqual({ delivery: 2 });
  });
});

describe("todaysRemaining", () => {
  const entry = (id: string, startsAt: string, endsAt: string) => ({
    id,
    title: id,
    notes: null,
    startsAt,
    endsAt,
    timeZone: "Asia/Seoul",
    status: "confirmed" as const,
    source: "manual" as const,
    editable: true,
    version: 1,
  });
  it("keeps what is running or still ahead today, and nothing from tomorrow", () => {
    const now = new Date(2026, 11, 8, 15, 0);
    const at = (h: number, m = 0, day = 8) =>
      new Date(2026, 11, day, h, m).toISOString();
    const rows = todaysRemaining(
      [
        entry("done", at(9), at(10)),
        entry("running", at(14, 30), at(15, 30)),
        entry("later", at(17), at(18)),
        entry("tomorrow", at(9, 0, 9), at(10, 0, 9)),
      ],
      now,
    );
    expect(rows.map(({ id }) => id)).toEqual(["running", "later"]);
  });
});
