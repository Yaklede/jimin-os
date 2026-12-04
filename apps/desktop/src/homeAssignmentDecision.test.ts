import { describe, expect, it } from "vitest";
import type { ProjectInflowItem } from "./api/googleChat";
import { designPreviewInflow } from "./design-preview-inflow";
import { homeAssignmentDecision as assess } from "./homeAssignmentDecision";

const ready = designPreviewInflow(new Date("2026-12-02T09:00:00+09:00"))[3];
const ticket = (id: string) => ({
  provider: "itsm",
  url: `https://itsm.example/issues/${id}`,
  externalId: id,
  title: "예시",
  originalContent: "",
  errorCode: null,
});
describe("AI home assignment decisions", () => {
  it("labels a current actionable proposal with a real assignee, priority and deadline ready", () => {
    expect(assess(ready)).toEqual({
      kind: "ready",
      missing: [],
      unverified: [],
      assignee: "김경주",
    });
  });
  it.each<Partial<ProjectInflowItem>>([
    { sourceRevision: 2 },
    { analysisStatus: "running" },
    { analysisStatus: "failed" },
    { analysisStatus: "refreshing" },
    { analysisStatus: "queued" },
    { analysisClassification: "question" },
    { representativeItemId: null },
    { promotedTaskId: "existing" },
    { reviewed: true },
    { status: "dismissed" },
  ])(
    "does not present an old, ineligible or nonactionable item as a decision: %o",
    (change) => {
      expect(assess({ ...ready, ...change })).toBeUndefined();
    },
  );
  it("does not assume the sender, an unlisted person, an invalid deadline, or an implicit priority", () => {
    expect(
      assess({
        ...ready,
        suggestedAssigneeName: ready.senderName,
        assigneeOptions: [],
        suggestedTaskTitle: " ",
        suggestedPriority: null,
        suggestedDueAt: "invalid",
        referenceDocuments: [ticket("41"), ticket("42")],
      })?.missing,
    ).toEqual(["title", "assignee", "priority", "deadline", "ticket"]);
  });
  it("accepts an explicit no-deadline, unassigned draft and a chosen ticket, not guesses", () => {
    const item = {
      ...ready,
      suggestedAssigneeName: null,
      suggestedDueAt: null,
      referenceDocuments: [ticket("41"), ticket("42")],
    };
    expect(assess(item)?.kind).toBe("judgment");
    expect(
      assess(item, {
        unassignedByChoice: true,
        deadlineChosen: true,
        ticketChosen: true,
      })?.kind,
    ).toBe("ready");
    expect(assess(ready, { newerReplies: true })?.missing).toEqual(["replies"]);
  });
  it("doesn't ask to pick a sole verified ticket or count inaccessible references", () => {
    expect(
      assess({
        ...ready,
        referenceDocuments: [
          ticket("42"),
          { ...ticket("43"), errorCode: "unavailable" },
        ],
      })?.kind,
    ).toBe("ready");
  });
  it("requires judgment for filled but unsupported suggestions and respects manually set values", () => {
    const unsourced = { ...ready, assignmentEvidence: null };
    expect(assess(unsourced)?.missing).toEqual(["basis"]);
    expect(
      assess(unsourced, {
        manuallySet: { assignee: true, priority: true, deadline: true },
      })?.kind,
    ).toBe("ready");
  });
});
