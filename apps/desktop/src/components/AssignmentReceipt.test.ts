import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ProjectInflowItem } from "../api/googleChat";
import type { SubmittedAssignment } from "../useAssignmentReceipt";
import { AssignmentReceipt } from "./AssignmentReceipt";

function render(partial: Partial<SubmittedAssignment>) {
  return renderToStaticMarkup(
    createElement(AssignmentReceipt, {
      receipt: {
        key: 1,
        origin: "home",
        item: {} as ProjectInflowItem,
        title: "검수 요청",
        intent: "assignment",
        phase: "accepted",
        ...partial,
      },
      actions: {
        refresh() {},
        hideFeedback() {},
        close() {},
        async openTask() {},
        async retry() {},
      },
    }),
  );
}

describe("compact assignment receipt", () => {
  it("shows progress without interactive controls or confirmation while submitting", () => {
    const view = render({ phase: "submitting" });
    expect(view).toContain("배정하는 중");
    expect(view).not.toContain("배정 완료");
    expect(view).not.toContain("<button");
  });

  it("keeps delivery details closed and does not claim that delivery finished", () => {
    const view = render({ taskId: "task" });
    expect(view).toContain("배정 완료");
    expect(view).toContain("반영 중");
    expect(view).toContain('aria-expanded="false"');
    expect(view).not.toContain("원문 Chat 답글");
    expect(view).not.toContain("검수 요청");
  });

  it("keeps a registration failure separate from an external delivery failure", () => {
    const unconfirmed = render({ phase: "error" });
    expect(unconfirmed).toContain("등록 확인 필요");
    expect(unconfirmed).not.toContain("배정 완료");

    const saved = render({
      taskId: "task",
      data: {
        registration: "promoted",
        version: 1,
        taskId: "task",
        taskTitle: "검수 요청",
        reaction: "done",
        reply: "failed",
        deliveries: [],
      },
    });
    expect(saved).toContain("배정 완료");
    expect(saved).toContain("반영 1건 확인 필요");
  });

  it("confirms registration rather than assignment when no assignee was selected", () => {
    const view = render({ taskId: "task", intent: "registration" });
    expect(view).toContain("등록 완료");
    expect(view).not.toContain("배정 완료");
  });

  it("keeps an acknowledged pending delivery quiet but surfaces a late failure", () => {
    const pending = render({ taskId: "task", feedbackHidden: true });
    expect(pending).toBe("");
    const failed = render({
      taskId: "task",
      feedbackHidden: true,
      data: {
        registration: "promoted",
        version: 1,
        taskId: "task",
        taskTitle: "검수 요청",
        reaction: "done",
        reply: "failed",
        deliveries: [],
      },
    });
    expect(failed).toContain("반영 확인 필요");
    expect(failed).not.toContain("배정 완료");
  });
});
