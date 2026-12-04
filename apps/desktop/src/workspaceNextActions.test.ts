import { describe, expect, it } from "vitest";
import type { HomeSnapshot } from "./api/home";
import type { ScheduleEntry, Task } from "./api/planning";
import { designPreviewInflow } from "./design-preview-inflow";
import {
  prepareAlternativeScheduleSlot,
  prepareConversationStarters,
  prepareInflowReview,
  prepareProjectTaskReview,
  prepareScheduleConflict,
} from "./workspaceNextActions";

const now = new Date(2026, 11, 1, 9);
const at = (hour: number) => new Date(2026, 11, 1, hour).toISOString();

describe("workspace next actions", () => {
  it("brings an urgent actionable request forward without reordering the received list", () => {
    const [seed] = designPreviewInflow();
    const urgent = { ...seed, id: "urgent", suggestedDueAt: at(12) };
    const list = [
      { ...seed, id: "ordinary", suggestedPriority: 1, suggestedDueAt: null },
      { ...urgent, id: "stale", sourceRevision: 2, analyzedRevision: 1 },
      { ...urgent, id: "read", reviewed: true },
      { ...urgent, id: "assigned", promotedTaskId: "task" },
      urgent,
    ];
    expect(prepareInflowReview(list, now)).toMatchObject({
      item: urgent,
      reason: "today",
    });
    expect(list.map(({ id }) => id)).toEqual([
      "ordinary",
      "stale",
      "read",
      "assigned",
      "urgent",
    ]);
    expect(prepareInflowReview(list.slice(0, -1), now)).toBeUndefined();
  });

  it("does not infer urgency just because assignment information is missing", () => {
    const [seed] = designPreviewInflow();
    expect(
      prepareInflowReview(
        [{ ...seed, suggestedDueAt: "bad date", suggestedPriority: null }],
        now,
      ),
    ).toBeUndefined();
    expect(
      prepareInflowReview(
        [{ ...seed, suggestedDueAt: null, suggestedPriority: 3 }],
        now,
      )?.reason,
    ).toBe("critical");
  });

  const task: Task = {
    id: "waiting",
    projectId: "p",
    title: "회신을 기다리는 일",
    notes: null,
    status: "open",
    workflowState: "waiting",
    waitingReason: "요청자 회신 대기",
    priority: 2,
    dueAt: at(17),
    completedAt: null,
    version: 1,
  };

  it("prioritizes real deadline or waiting signals and ignores closed work", () => {
    const overdue = { ...task, id: "late", dueAt: at(8) };
    expect(prepareProjectTaskReview([task, overdue], now)).toMatchObject({
      task: overdue,
      reason: "overdue",
    });
    expect(
      prepareProjectTaskReview(
        [{ ...overdue, status: "completed" }, task],
        now,
      ),
    ).toMatchObject({ task, reason: "waiting" });
    expect(
      prepareProjectTaskReview(
        [{ ...task, workflowState: "not_started", dueAt: null }],
        now,
      ),
    ).toBeUndefined();
  });

  function schedule(id: string, start: number, end: number): ScheduleEntry {
    return {
      id,
      title: id,
      notes: null,
      startsAt: at(start),
      endsAt: at(end),
      timeZone: "Asia/Seoul",
      status: "confirmed",
      source: "manual",
      editable: true,
      version: 1,
    };
  }
  it("finds the overlapping window and opens the editable record, not a read-only copy", () => {
    const editable = schedule("editable", 10, 12);
    const external = {
      ...schedule("external", 11, 13),
      editable: false,
      source: "google_calendar" as const,
    };
    expect(prepareScheduleConflict([external, editable], +now)).toMatchObject({
      target: editable,
      startsAt: Date.parse(at(11)),
      endsAt: Date.parse(at(12)),
    });
  });

  it("ignores duplicate, past, adjacent, cancelled and all-day entries", () => {
    const first = schedule("first", 10, 11);
    const second = schedule("second", 11, 12);
    const cancelled = {
      ...schedule("cancelled", 10, 14),
      status: "cancelled" as const,
    };
    const allDay = {
      ...schedule("day", 0, 24),
      source: "google_calendar" as const,
    };
    expect(
      prepareScheduleConflict(
        [
          first,
          first,
          second,
          cancelled,
          allDay,
          schedule("past", 2, 4),
          schedule("other past", 3, 5),
        ],
        +now,
      ),
    ).toBeUndefined();
  });

  it("prepares the first free time without shortening the original meeting", () => {
    const target = schedule("target", 10, 11);
    const conflict = schedule("conflict", 9, 11);
    const next = schedule("reserved", 11, 12);
    expect(
      prepareAlternativeScheduleSlot([target, next, conflict], target, +now),
    ).toEqual({ startsAt: at(12), endsAt: at(13) });
    expect(target.startsAt).toBe(at(10));
  });

  it("does not propose changing a started, non-editable or next-day session", () => {
    const target = schedule("target", 10, 11);
    expect(
      prepareAlternativeScheduleSlot([target], target, Date.parse(at(10))),
    ).toBeUndefined();
    expect(
      prepareAlternativeScheduleSlot(
        [target],
        { ...target, editable: false },
        +now,
      ),
    ).toBeUndefined();
    const evening = schedule("evening", 21, 23);
    expect(
      prepareAlternativeScheduleSlot(
        [evening, schedule("occupied", 20, 24)],
        evening,
        +now,
      ),
    ).toBeUndefined();
  });

  it("offers an editable, read-only question only from available context", () => {
    const [seed] = designPreviewInflow();
    const snapshot: HomeSnapshot = {
      tasks: [],
      schedule: [],
      recentInflow: [],
      recommendations: [],
      weeklyReports: [],
      inflow: [{ ...seed, suggestedPriority: 3, suggestedDueAt: null }],
      dueTasks: [task],
    };
    const [inflow, deadline] = prepareConversationStarters(snapshot, now);
    expect(inflow.prompt).toContain(seed.suggestedTaskTitle);
    expect(deadline.prompt).toContain(task.title);
    expect(
      [inflow, deadline].every(({ prompt }) => prompt.includes("조회만")),
    ).toBe(true);
    expect(prepareConversationStarters(undefined, now)).toEqual([]);
  });
});
