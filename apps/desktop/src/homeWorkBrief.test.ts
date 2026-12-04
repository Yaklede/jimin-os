import { describe, expect, it } from "vitest";
import { designPreviewInflow } from "./design-preview-inflow";
import { selectHomeUrgentBug } from "./homeWorkBrief";

const items = designPreviewInflow(new Date(2026, 11, 2, 8));
const urgent = items[3];
const ordinary = {
  ...urgent,
  id: "newer-feature",
  suggestedTaskTitle: "가장 먼저: 검색 필터 개선",
  receivedAt: new Date(2026, 11, 2, 13).toISOString(),
  urgentBugEvidence: undefined,
};

describe("home urgent bugs", () => {
  it("keeps the newest ordinary request, nearest deadline and highest task priority in the list", () => {
    expect(selectHomeUrgentBug([items[2], ordinary])).toBeUndefined();
    expect(
      selectHomeUrgentBug([ordinary, { ...urgent, suggestedPriority: 1 }])?.id,
    ).toBe(urgent.id);
  });

  it("requires both evidence excerpts rather than just an urgency label", () => {
    expect(
      selectHomeUrgentBug([
        {
          ...urgent,
          urgentBugEvidence: {
            ...urgent.urgentBugEvidence!,
            immediateFix: { quote: " ", itsmIssueId: null },
          },
        },
      ]),
    ).toBeUndefined();
  });

  it("excludes unfinished, stale, reviewed, dismissed and assigned requests", () => {
    const candidates = [
      { ...urgent, analysisStatus: "running" as const },
      { ...urgent, sourceRevision: 2 },
      { ...urgent, reviewed: true },
      { ...urgent, status: "dismissed" as const },
      { ...urgent, promotedTaskId: "task" },
      { ...urgent, analysisClassification: "follow_up" as const },
    ];
    expect(selectHomeUrgentBug(candidates)).toBeUndefined();
    expect(selectHomeUrgentBug([ordinary, ...candidates, urgent])).toBe(urgent);
  });
});
