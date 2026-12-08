import type { ProjectInflowItem } from "./api/googleChat";

// Synthetic reports are used only by the explicit, isolated design preview.
export function designPreviewInflow(at?: Date): ProjectInflowItem[] {
  const now = at ?? new Date();
  const titles = [
    "거래내역 조회 오류 수정",
    "월별 정산 내역 확인",
    "로그인 안내 문구 개선",
    "긴급: 결제 결과 조회 불가",
    "보고서 다운로드 확인",
    "알림 발송 시간 조정",
    "담당자별 요청 정리",
    "프로젝트 진행 상황 확인",
  ];
  return Array.from({ length: 26 }, (_, index) => {
    const title = titles[index % titles.length];
    const scheduled = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - Math.floor(index / 4),
      9 + (index % 4),
      10 + index,
    ).getTime();
    // In the live preview a message never arrives later than the clock; fixed-date callers keep the schedule.
    const receivedAt = new Date(
      at
        ? scheduled
        : Math.min(scheduled, now.getTime() - (index + 1) * 7 * 60_000),
    ).toISOString();
    const senderName = index % 2 ? "송천안" : "김경주";
    const exampleDate = new Date(now);
    exampleDate.setDate(exampleDate.getDate() + 1);
    const year = exampleDate.getFullYear();
    const month = exampleDate.getMonth() + 1;
    const day = exampleDate.getDate();
    const dueAt = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}T15:00:00+09:00`;
    const detailed = index === 3;
    const assigneeQuote = "담당자: 김경주";
    const priorityQuote =
      "운영 결제 결과가 열리지 않아 거래 확인이 멈췄습니다.";
    const immediateFixQuote = "고객 문의 처리가 막혀 지금 바로 복구해 주세요.";
    const deadlineQuote = `마감: ${month}월 ${day}일 오후 3시`;
    const contentText = detailed
      ? `예시 업무 요청입니다. ${priorityQuote}\n${immediateFixQuote}\n${assigneeQuote}\n${deadlineQuote}까지 오류를 확인해 주세요.`
      : `예시 업무 요청입니다. ${title} 후 변경 내용을 정리해 주세요.`;
    return {
      id: `preview-inflow-${index}`,
      conversationId: `preview-inflow-conversation-${index}`,
      representativeItemId: `preview-inflow-${index}`,
      sourceRevision: 1,
      analyzedRevision: 1,
      projectId: "preview-project",
      projectName: "예시 프로젝트",
      sourceId: "preview-source",
      sourceName: "예시 업무 대화",
      senderName,
      sentByOwner: false,
      contentText,
      suggestedTaskTitle: title,
      suggestedTaskNotes: detailed
        ? "결제 결과 조회 오류를 재현한 뒤 수정하고, 조회가 다시 가능한지 확인해 주세요."
        : contentText,
      referenceLinks: [],
      referenceDocuments: [],
      suggestedAssigneeName: detailed ? "김경주" : null,
      suggestedDueAt: detailed ? dueAt : null,
      suggestedPriority: index === 3 ? 3 : index === 0 ? 2 : 1,
      assignmentEvidence: detailed
        ? {
            assignee: { quote: assigneeQuote, itsmIssueId: null },
            priority: { quote: priorityQuote, itsmIssueId: null },
            deadline: { quote: deadlineQuote, itsmIssueId: null },
          }
        : {
            assignee: null,
            priority: null,
            deadline:
              index === 2
                ? { quote: `마감일: ${dueAt.slice(0, 10)}`, itsmIssueId: "42" }
                : null,
          },
      urgentBugEvidence: detailed
        ? {
            productionImpact: { quote: priorityQuote, itsmIssueId: null },
            immediateFix: { quote: immediateFixQuote, itsmIssueId: null },
          }
        : undefined,
      analysisStatus: "ready",
      analysisClassification: "new_task",
      analysisConfidence: null,
      analysisSummary: detailed
        ? "결제 결과를 볼 수 없어 후속 거래 확인이 막혔어요. 조회 오류의 원인을 찾아 수정해야 해요."
        : "예시 데이터입니다. 요청한 화면과 처리 내용을 확인하고 담당자와 마감일을 정리해 주세요.",
      analysisErrorCode: null,
      messageCount: 1,
      firstReceivedAt: receivedAt,
      receivedAt,
      messages: [{ senderName, sentByOwner: false, contentText, receivedAt }],
      status: "pending",
      promotedTaskId:
        index === 24 || index === 25 ? `preview-task-${index - 24}` : null,
      reviewed: index === 23,
      acknowledged: false,
      completionStatus: "not_requested",
      completionReactionCompleted: false,
      completionReplyCompleted: false,
      completionErrorCode: null,
      completionAttemptCount: 0,
      assigneeOptions: ["김경주", "송천안"],
      notifiableAssigneeNames: index < 4 ? ["김경주"] : [],
      assigneeNotificationAvailable: index < 4,
      version: 1,
    };
  });
}
