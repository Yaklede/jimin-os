import { describe, expect, it } from "vitest";
import { buildAssistantBrief, quotedDeadlineDay } from "./assistantBrief";
import { quickPromotionInput } from "./components/ProjectInflowPanel";
import { assistantBriefCopy } from "./copy/assistantBrief";
import { designPreviewInflow } from "./design-preview-inflow";
import { homeAssignmentDecision } from "./homeAssignmentDecision";

const now = new Date("2026-12-02T09:00:00+09:00");
const ready = designPreviewInflow(now)[3];
const owner = {
  ...ready,
  id: "owner",
  suggestedAssigneeName: null,
  receivedAt: "2026-12-02T08:00:00+09:00",
};
const judgment = {
  ...ready,
  id: "judgment",
  suggestedPriority: null,
  receivedAt: "2026-12-02T07:00:00+09:00",
};
const quiet = { ...ready, id: "quiet", status: "dismissed" as const };

describe("AI home briefing", () => {
  it("orders the urgent bug first, then ready proposals, then owner picks and judgment", () => {
    const urgent = { ...owner, id: "urgent" };
    const brief = buildAssistantBrief(
      [judgment, owner, ready, urgent, quiet],
      urgent,
      homeAssignmentDecision,
    );
    expect(brief.cards.map((card) => card.kind)).toEqual([
      "urgent",
      "ready",
      "owner",
      "judgment",
    ]);
    expect(brief.counts).toEqual({
      urgent: 1,
      ready: 1,
      owner: 1,
      judgment: 1,
    });
    expect(brief.quietCount).toBe(1);
  });

  it("keeps the feed short even when many requests need judgment", () => {
    const many = Array.from({ length: 20 }, (_, i) => ({
      ...judgment,
      id: `j${i}`,
    }));
    const brief = buildAssistantBrief(many, undefined, homeAssignmentDecision);
    expect(brief.cards).toHaveLength(1);
    expect(brief.counts.judgment).toBe(20);
    expect(brief.quietCount).toBe(19);
  });

  it("says what was prepared and what is left, without claiming it chose the judgment pile", () => {
    const text = assistantBriefCopy
      .summary({ urgent: 0, ready: 1, owner: 1, judgment: 20 }, 22, 3)
      .map((s) => s.text)
      .join("");
    expect(text).toBe(
      "새 요청 22건 중 바로 승인할 요청 1건, 담당자만 정하면 되는 요청 1건은 배정안까지 준비해뒀어요. 20건은 원문을 함께 보고 정해야 해요. 완료 보고 3건은 확인만 하면 끝나요.",
    );
    expect(
      assistantBriefCopy
        .summary({ urgent: 0, ready: 0, owner: 0, judgment: 0 }, 0, 0)
        .map((s) => s.text)
        .join(""),
    ).toBe("지금 처리할 일은 없어요. 새 요청이 오면 먼저 알려드릴게요.");
  });
});

describe("one-step approval from the AI home", () => {
  it("sends the same values the assignment form starts with", () => {
    const input = quickPromotionInput(ready);
    expect(input).toMatchObject({
      title: ready.suggestedTaskTitle,
      notes: ready.suggestedTaskNotes.trim(),
      assignmentContent: ready.suggestedTaskNotes.trim(),
      assigneeName: "김경주",
      priority: ready.suggestedPriority,
      withoutDeadline: false,
    });
    expect(input?.dueAt && Date.parse(input.dueAt)).toBe(
      Date.parse(ready.suggestedDueAt!),
    );
  });

  it("needs a listed assignee before approving, and accepts one picked on the card", () => {
    expect(quickPromotionInput(owner)).toBeUndefined();
    expect(
      quickPromotionInput(owner, { assigneeName: "외부인" }),
    ).toBeUndefined();
    expect(
      quickPromotionInput(owner, { assigneeName: owner.assigneeOptions[0] })
        ?.assigneeName,
    ).toBe(owner.assigneeOptions[0]);
  });

  it("leaves anything the form would still ask about to the detail view", () => {
    expect(quickPromotionInput(judgment)).toBeUndefined();
    expect(
      quickPromotionInput({ ...ready, suggestedDueAt: null }),
    ).toBeUndefined();
    expect(
      quickPromotionInput({ ...ready, status: "dismissed" }),
    ).toBeUndefined();
  });
});

describe("quotedDeadlineDay", () => {
  it("reads the day a deadline quote names", () => {
    expect(quotedDeadlineDay("마감일: 2026-12-09")).toBe("12월 9일");
    expect(quotedDeadlineDay("마감: 12월 9일 오후 3시")).toBe("12월 9일");
    expect(quotedDeadlineDay("2026.12.9까지")).toBe("12월 9일");
  });
  it("gives nothing when the quote names no real day", () => {
    expect(quotedDeadlineDay("이번 주 안에")).toBeUndefined();
    expect(quotedDeadlineDay("2026-13-40")).toBeUndefined();
  });
});

describe("assistant card priority label", () => {
  it("never shows an out-of-range priority as a confident value", () => {
    expect(assistantBriefCopy.priority(9)).toBe("선택 필요");
    expect(assistantBriefCopy.priority(1)).toBe("보통");
  });
});
