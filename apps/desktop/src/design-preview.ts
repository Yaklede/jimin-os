import { designPreviewInflow } from "./design-preview-inflow";
import {
  addHomeFlowEvidence,
  createHomeFlowPreview,
  homeFlowFixtureDate,
  homeFlowSaveDelay,
} from "./design-preview-home-flow";
import { applyDesignPreviewInflowDecision } from "./design-preview-inflow-decision";
import {
  appendPreviewProjectHistory,
  previewProjectCompletedPage,
} from "./design-preview-project-history";
import {
  createProjectParity,
  parityProjectId,
  parityWorkspaceId,
} from "./design-preview-project-parity";
import {
  PLANNING_TIME_ZONE,
  type ScheduleEntry,
  type Task,
} from "./api/planning";
import type { WeeklyReport } from "./api/projects";
import type { AgentJob, Conversation, ConversationMessage } from "./api/agent";
import type { Recommendation } from "./api/home";
import type { DeliveryRecovery } from "./api/deliveryRecovery";
import type {
  ScheduledWork,
  ScheduledWorkDefinition,
} from "./api/scheduledWork";
import { scheduledWorkTemplate } from "./components/ScheduledWorkPanel";
import type { ProjectGoogleChatSource } from "./api/googleChat";
import type { TaskChatRoute } from "./api/chatRouting";
import type { CompletionReview } from "./api/completionReviews";
import type { TicketDraftRequest, TicketDraftResponse } from "./ticket-prompt";
import type { MeetingDetail } from "./api/meetings";
import type {
  AssignmentDelivery,
  AssignmentReceiptData,
  SourceDeliveryState,
} from "./api/assignmentReceipt";
import type { SessionTokens } from "./api/planning";
import { startDesignPreviewSession } from "./device-session";
import { createUuidV7 } from "./uuid";

function issuePreviewTokens(): SessionTokens {
  return { accessToken: createUuidV7(), refreshToken: createUuidV7() };
}

function previewSyncStream(signal: AbortSignal | null | undefined): Response {
  let removeAbortListener = () => undefined as void;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const close = () => {
        removeAbortListener();
        controller.close();
      };
      removeAbortListener = () => signal?.removeEventListener("abort", close);
      if (signal?.aborted) close();
      else signal?.addEventListener("abort", close, { once: true });
    },
    cancel() {
      removeAbortListener();
    },
  });
  return new Response(body, {
    headers: { "Content-Type": "text/event-stream" },
  });
}

// Fixtures for local preview or an explicit design-preview build only.
export function installDesignPreview(
  snapshot?: Parameters<typeof createProjectParity>[0],
): void {
  const originalFetch = window.fetch.bind(window);
  startDesignPreviewSession(issuePreviewTokens());
  const review = new URLSearchParams(window.location?.search).get("review");
  const keyboardReview = review === "keyboard";
  const homeFlow = review === "home-flow" ? createHomeFlowPreview() : undefined;
  const workOverviewPreview =
    new URLSearchParams(window.location?.search).get("inflow-states") === "1";
  const decisionReview = review === "assignment-decisions";
  const ordinaryHomePreview =
    decisionReview ||
    new URLSearchParams(window.location.search).get("home-urgency") ===
      "ordinary";
  const receiptReview =
    decisionReview || review === "receipt" || Boolean(homeFlow);
  const projectParity = review === "project-parity";
  const workspaceReview = review === "workspace" || receiptReview;
  const receiptScenario = new URLSearchParams(window.location?.search).get(
    "scenario",
  );
  const chatConnectionScenario = new URLSearchParams(
    window.location?.search,
  ).get("chat-connection");
  const activityReview = review === "activity" || workspaceReview;
  const deliveryPreview = new URLSearchParams(window.location?.search).get(
    "delivery",
  );
  const now = new Date().toISOString();
  const reviewMeeting: MeetingDetail = {
    id: "preview-keyboard-meeting",
    workspaceId: "preview-workspace",
    projectId: "preview-project",
    projectTitle: "예시 프로젝트",
    title: "운영 주간 점검",
    purpose: "거래 취소 상세와 정산 조회의 확인 범위를 정해요.",
    participants: ["김경주", "송천안"],
    transcript:
      "김경주: 거래 취소 상세부터 확인할게요.\n송천안: 정산 조회 결과를 공유할게요.",
    startedAt: new Date(Date.now() - 90 * 60_000).toISOString(),
    durationSeconds: 1500,
    status: "review_ready",
    summary:
      "거래 취소 화면을 먼저 검수하고 정산 조회 결과를 공유하기로 했어요.",
    topics: ["거래 취소 사유", "정산 조회"],
    risks: [],
    followUp: "검수 결과를 다음 운영 점검에서 공유해요.",
    analyzedAt: now,
    createdAt: now,
    updatedAt: now,
    version: 1,
    recording: null,
    speakers: [],
    transcriptSegments: [],
    decisions: [],
    actionItems: workspaceReview
      ? [
          {
            id: "preview-meeting-follow-up",
            meetingId: "preview-keyboard-meeting",
            targetEntityId: "preview-meeting-follow-up-task",
            projectId: "preview-project",
            kind: "task",
            title: "정산 조회 검수 결과 공유",
            notes: "예시 회의에서 합의한 결과를 운영 점검 전에 정리해요.",
            assigneeName: "송천안",
            priority: 2,
            dueAt: new Date(Date.now() + 86_400_000).toISOString(),
            startsAt: null,
            endsAt: null,
            timeZone: null,
            sourceExcerpt: "정산 조회 결과를 공유할게요.",
            confidence: 0.94,
            status: "suggested",
            version: 1,
          },
        ]
      : [],
  };
  const schedules: ScheduleEntry[] = [
    {
      id: "preview-schedule-review",
      title: "예시: 검수 일정",
      notes: "개발 화면에서 저장과 닫기를 검수하는 예시 일정이에요.",
      startsAt: new Date(Date.now() + 60 * 60_000).toISOString(),
      endsAt: new Date(Date.now() + 90 * 60_000).toISOString(),
      timeZone: PLANNING_TIME_ZONE,
      status: "confirmed",
      source: "manual",
      editable: true,
      version: 1,
    },
  ];
  if (workspaceReview) {
    schedules[0].startsAt = new Date(Date.now() - 15 * 60_000).toISOString();
    schedules[0].endsAt = new Date(Date.now() + 25 * 60_000).toISOString();
    schedules.push({
      ...schedules[0],
      id: "preview-schedule-overlap",
      title: "예시: 배포 전 확인",
      notes: "겹친 일정을 확인하는 검수용 일정이에요.",
      startsAt: new Date(Date.now() + 12 * 60_000).toISOString(),
      endsAt: new Date(Date.now() + 32 * 60_000).toISOString(),
    });
  }
  const chatSources: ProjectGoogleChatSource[] = [
    "operations",
    "developers",
  ].map((room, index) => ({
    id: `preview-chat-${room}`,
    projectId: "preview-project",
    accountId: "preview-company-account",
    accountEmail: "company@example.test",
    spaceName: `spaces/preview-${room}`,
    displayName: index === 0 ? "예시 운영방" : "예시 개발자방",
    enabled: true,
    acknowledgeWithReaction: index === 0,
    purpose: index === 0 ? "inflow" : "delivery",
    lastSuccessfulSyncAt: now,
    lastErrorCode: null,
    version: 1,
  }));
  let previewUnusedChatAccount = true;
  let chatRoute: TaskChatRoute | null = null;
  let chatRouteVersion = 0;
  const previewPeople = {
    users: { 김경주: "users/111111111", 송천안: "users/222222222" },
  };
  const titles = [
    "월별 공제금 미적재 현상 확인",
    "계산 문구 수정",
    "정산 이력 확인",
    "한도 초과 정산 상태 확인",
    "로그인 상태의 이체 제한 검토",
    "거래내역 조회 화면 검토",
    "결제 오류 수정",
    "시스템 전산 구축",
    "거래 확인 결과 공유",
    "정산 요약 검토",
  ];
  const keyboardTitles = [
    "거래 취소 사유 표기 개선",
    "로그인 안내 문구 개선",
    "정산 내역 필터 확인",
  ];
  let tasks: Task[] = titles.map((title, index) => ({
    id: `preview-task-${index}`,
    projectId: "preview-project",
    title: keyboardReview ? (keyboardTitles[index] ?? title) : title,
    notes:
      "예시 데이터입니다. 요청 내용을 확인하고 원인과 처리 방향을 정리합니다.",
    assigneeName: index < 3 ? "김경주" : "송천안",
    status: "open",
    workKind: index % 2 === 0 ? "verification" : "development",
    completionNote: null,
    priority: 2,
    createdAt: new Date(Date.now() - (index + 1) * 3600000).toISOString(),
    dueAt:
      index === 7
        ? null
        : new Date(
            Date.now() +
              (index < 3 || index > 7
                ? 2 * 3600000
                : index < 5
                  ? -86400000
                  : (index - 4) * 86400000),
          ).toISOString(),
    completedAt: null,
    workflowState:
      index === 1 ? "waiting" : index === 2 ? "in_progress" : "not_started",
    waitingReason: index === 1 ? "요청자에게 수정 문구 회신을 기다려요." : null,
    version: 1,
  }));
  const inflow = designPreviewInflow(
    homeFlow ? homeFlowFixtureDate : undefined,
  );
  if (ordinaryHomePreview) {
    const item = inflow[3];
    const title = "관리자 검색 필터 개선";
    const quote = "가장 먼저 검색 필터를 개선해 주세요.";
    inflow[3] = {
      ...item,
      suggestedTaskTitle: title,
      contentText: quote,
      suggestedTaskNotes: quote,
      analysisSummary: quote,
      messages: [{ ...item.messages[0], contentText: quote }],
      assignmentEvidence: {
        assignee: null,
        deadline: null,
        priority: { quote, itsmIssueId: null },
      },
      suggestedAssigneeName: null,
      urgentBugEvidence: undefined,
    };
  }
  if (homeFlow) addHomeFlowEvidence(inflow);
  if (decisionReview) {
    // One fully sourced ordinary proposal alongside existing missing-field examples.
    const item = inflow[2];
    const dueAt = inflow[3].suggestedDueAt;
    const day = dueAt?.slice(0, 10);
    const assignee = "김경주";
    const quote = "기존 기능은 그대로 두고 안내 문구만 보완해 주세요.";
    const deadline = `${day} 오후 3시까지`;
    const content = `${assignee}님, ${deadline} 로그인 안내 문구를 개선해 주세요. ${quote}`;
    Object.assign(item, {
      suggestedAssigneeName: assignee,
      suggestedPriority: 1,
      suggestedDueAt: dueAt,
      analysisSummary:
        "로그인 실패 시 다시 시도하는 방법을 안내 문구에 추가하는 요청이에요.",
      suggestedTaskNotes:
        "로그인 실패 안내에 다시 시도하는 방법을 추가해 주세요.",
      contentText: content,
      messages: [{ ...item.messages[0], contentText: content }],
      assignmentEvidence: {
        assignee: { quote: `${assignee}님`, itsmIssueId: null },
        priority: { quote, itsmIssueId: null },
        deadline: { quote: deadline, itsmIssueId: null },
      },
    });
  }
  const receiptClocks = new Map<
    string,
    { readyAt: number; retryAt?: number; sourceRetryAt?: number }
  >();
  if (receiptReview && !homeFlow && !ordinaryHomePreview) {
    // Keep the urgent example below the first page of the unchanged latest-first list.
    const item = inflow[3];
    const receivedAt = new Date(Date.now() - 6 * 86_400_000).toISOString();
    item.receivedAt = receivedAt;
    item.firstReceivedAt = receivedAt;
    item.messages = item.messages.map((message) => ({
      ...message,
      receivedAt,
    }));
  }
  const completionReviews: CompletionReview[] = tasks
    .slice(0, 3)
    .map((task, index) => ({
      id: `preview-completion-${index}`,
      taskId: task.id,
      projectId: task.projectId,
      projectTitle: "예시 프로젝트",
      title: task.title,
      taskNotes: task.notes,
      assigneeName: task.assigneeName ?? null,
      dueAt: task.dueAt,
      reporterName: index === 1 ? "송천안" : "김경주",
      completionNote:
        "예시 완료 보고입니다. 실제 Chat이나 ITSM에는 반영하지 않아요.",
      reportedTaskVersion: index === 2 ? task.version - 1 : task.version,
      taskVersion: task.version,
      version: 1,
      createdAt: now,
    }));
  // Dedicated local scenario: eligible assignment plus examples with a scheduled notice,
  // a pending completion report and a waiting state. No provider URL is contacted.
  const followupTask = tasks[3];
  let followupQueued = false;
  if (review === "followup") {
    followupTask.workflowState = "in_progress";
    followupTask.title = "정산 누락 건 확인";
    followupTask.createdAt = new Date(Date.now() - 5 * 3_600_000).toISOString();
    // Same Seoul date regardless of the time at which the preview is opened.
    const date = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Asia/Seoul",
    }).format(new Date());
    followupTask.dueAt = new Date(date + "T18:00:00+09:00").toISOString();
  }
  // Synthetic, non-routable evidence demonstrates single/multiple ticket selection.
  for (const index of [0, 2]) {
    inflow[index].referenceDocuments = [42, ...(index === 0 ? [43] : [])].map(
      (id) => ({
        provider: "itsm",
        externalId: String(id),
        url: `https://itsm.example/issues/${id}`,
        title: `예시 ITSM 티켓 ${id}`,
        originalContent: [
          `ITSM #${id}`,
          inflow[index].assignmentEvidence?.deadline?.quote,
          "예시 데이터입니다. 실제 ITSM에는 요청하지 않아요.",
        ]
          .filter(Boolean)
          .join("\n\n"),
        errorCode: null,
      }),
    );
  }
  if (new URLSearchParams(location.search).get("ticketPair") === "1") {
    inflow[2].suggestedTaskTitle = "[BL / ADP] 로그인 안내 문구 개선";
    inflow[2].referenceDocuments[0].title = "[BL / ADP] 예시 ITSM 티켓 42";
    // A Home task with a ticket but no prompt draft, for the generate path.
    tasks[1].notes += "\n관련 ITSM: https://itsm.example/issues/43";
    tasks[1].dueAt = now;
  }
  tasks[0].assigneeName = "김경주, 송천안";
  tasks.push({
    ...tasks[7],
    id: "preview-completed-report",
    status: "completed",
    completedAt: new Date(Date.now() - 2 * 86400000).toISOString(),
  });
  if (
    new URLSearchParams(window.location?.search).get("projectHistory") === "1"
  )
    appendPreviewProjectHistory(tasks, Date.parse(now));
  const parity = projectParity
    ? createProjectParity(snapshot, tasks, now)
    : undefined;
  if (parity) {
    tasks = parity.tasks;
    completionReviews.length = 0;
    inflow.splice(4);
    for (const item of inflow) {
      item.projectName = parity.projectTitle;
      item.sourceId = chatSources[0].id;
      item.sourceName = parity.spaceNames?.[0] ?? chatSources[0].displayName;
    }
    for (const [index, source] of chatSources.entries()) {
      source.displayName = parity.spaceNames?.[index] ?? source.displayName;
    }
    chatRoute = {
      projectId: parityProjectId,
      sourceId: chatSources[1].id,
      directoryWebhookId: "preview-people",
      version: ++chatRouteVersion,
    };
  }
  if (!parity)
    inflow[24] = {
      ...inflow[24],
      analysisClassification: "follow_up",
      sourceRevision: 2,
      analyzedRevision: 2,
      changeActionItems: [
        "예시: 원인 확인 후 점검 결과를 문서로 공유해 주세요.",
      ],
      suggestedDueAt: new Date(Date.now() + 2 * 86400000).toISOString(),
      analysisSummary:
        "예시: 등록한 일감에 공유 문서 작성과 마감 변경 요청이 추가됐어요.",
    };
  if (new URLSearchParams(window.location?.search).get("bulkReview") === "1") {
    for (const [index, item] of inflow.slice(0, 12).entries()) {
      const id = `preview-bulk-inflow-${index}`;
      inflow.push({
        ...item,
        id,
        conversationId: id,
        representativeItemId: id,
        promotedTaskId: index < 6 ? tasks[index].id : null,
        analysisClassification: index < 6 ? "follow_up" : "question",
        suggestedTaskTitle: `예시 ${(index % 6) + 1} · ${item.suggestedTaskTitle}`,
      });
    }
  }
  const deliveryRecovery: DeliveryRecovery[] = [
    {
      id: "preview-itsm-failed",
      kind: "itsm",
      projectId: "preview-project",
      title: "예시: ITSM 완료 상태 반영 실패",
      status: "failed",
      canRetry: true,
      attemptCount: 1,
      createdAt: now,
      errorCode: "itsm.workflow_blocked",
      referenceUrl: "https://itsm.example/issues/42",
    },
    {
      id: "preview-webhook-failed",
      kind: "webhook",
      projectId: "preview-project",
      title: "예시: 배정 알림 전송 실패",
      status: "failed",
      canRetry: true,
      attemptCount: 3,
      createdAt: now,
    },
    {
      id: "preview-push-failed",
      kind: "push",
      projectId: null,
      title: "예시: 휴대폰 알림 실패",
      status: "failed",
      canRetry: true,
      attemptCount: 3,
      createdAt: now,
    },
    {
      id: "preview-push-expired",
      kind: "push",
      projectId: null,
      title: "예시: 오래된 휴대폰 알림",
      status: "failed",
      canRetry: false,
      attemptCount: 3,
      createdAt: now,
    },
    {
      id: "preview-push-pending",
      kind: "push",
      projectId: null,
      title: "예시: 휴대폰 알림 재시도 중",
      status: "retry_wait",
      canRetry: false,
      attemptCount: 1,
      createdAt: now,
    },
  ];
  const failedRetryOnce = new Set(["preview-webhook-failed"]);
  const previewRecoveryFailures = new Set(["preview-recovery-1"]);
  // Recovery examples never send provider messages. Each result is simulated
  // only inside this explicitly enabled preview session.
  const recoveryExamples = [
    {
      title: "예시: 체크 완료 · 마감 답글 실패",
      reaction: true,
      reply: false,
      status: "failed" as const,
      code: "google_chat.completion_reply_provider_unavailable",
    },
    {
      title: "예시: 답글 완료 · 체크 표시 실패",
      reaction: false,
      reply: true,
      status: "failed" as const,
      code: "google_chat.completion_reaction_permission_denied",
    },
    {
      title: "예시: 원문에 처리 결과 반영 중",
      reaction: true,
      reply: false,
      status: "pending" as const,
      code: null,
    },
  ];
  recoveryExamples.forEach((example, index) =>
    inflow.push({
      ...inflow[index],
      id: `preview-recovery-${index}`,
      conversationId: `preview-recovery-conversation-${index}`,
      representativeItemId: `preview-recovery-${index}`,
      suggestedTaskTitle: example.title,
      status: "promoted",
      promotedTaskId: tasks[index].id,
      completionStatus: example.status,
      completionReactionCompleted: example.reaction,
      completionReplyCompleted: example.reply,
      completionErrorCode: example.code,
      completionAttemptCount: 1,
    }),
  );
  inflow.push({
    ...inflow[0],
    id: "preview-recovery-dismissal",
    conversationId: "preview-recovery-dismissal",
    suggestedTaskTitle: "예시: 업무 아님 사유 답글 실패",
    status: "dismissed",
    dismissalReason: "이미 처리한 요청이에요.",
    dismissalReplyStatus: "failed",
  });
  if (deliveryPreview === "clear") {
    const pending = deliveryRecovery.filter(
      (item) => item.status !== "failed" || !item.canRetry,
    );
    deliveryRecovery.splice(0, deliveryRecovery.length, ...pending);
    for (const item of inflow) {
      if (item.completionStatus === "failed") {
        item.completionStatus = "sent";
        item.completionReactionCompleted = true;
        item.completionReplyCompleted = true;
      }
      if (item.dismissalReplyStatus === "failed")
        item.dismissalReplyStatus = "sent";
    }
  }
  inflow[1] = {
    ...inflow[1],
    analysisClassification: "question",
    suggestedTaskTitle: "예시: 새 업무인지 확인이 필요한 대화",
  };
  if (workOverviewPreview && !parity) {
    inflow[0].analysisStatus = "running";
    inflow[7].analysisStatus = "queued";
    inflow[1] = {
      ...inflow[1],
      analysisStatus: "failed",
      analysisClassification: null,
      suggestedTaskTitle: "보고서 내보내기 요청",
    };
  }
  const recommendations: Recommendation[] = [
    {
      id: "preview-approval",
      workspaceId: null,
      projectId: null,
      goalId: null,
      signalId: "preview-signal",
      title: "예시: 일정이 겹쳐 시간을 정해야 해요",
      rationale: "두 일정이 같은 시간에 있어요.",
      expectedEffect: "일정을 겹치지 않게 준비해요.",
      riskSummary: "변경하기 전에 확인해 주세요.",
      confidence: 90,
      urgency: 1,
      impact: 1,
      riskLevel: 1,
      effortMinutes: 5,
      suggestedActionKind: "request_analysis",
      suggestedEntityId: "preview-home",
      status: "pending",
      validUntil: null,
      revisitAt: null,
      createdAt: now,
      updatedAt: now,
      version: 1,
    },
  ];
  const scheduled: ScheduledWork[] = [
    {
      id: "preview-scheduled",
      definition: {
        ...scheduledWorkTemplate(
          parity ? parityWorkspaceId : "preview-workspace",
        ),
        title: "예시: 평일 마감 안내",
        skipHolidays: true,
        projectId: parity ? parityProjectId : null,
      },
      enabled: true,
      nextRunAt:
        parity?.nextRunAt ?? new Date(Date.now() + 86400000).toISOString(),
      version: 1,
    },
  ];
  const presentation = {
    kind: "tasks" as const,
    title: "프로젝트 담당자별 미완료 일감",
    layout: "split" as const,
    items: tasks
      .filter((task) => task.status === "open")
      .map((task) => ({
        ...task,
        type: "task" as const,
        projectTitle: "예시 프로젝트",
      })),
    sections: [
      {
        kind: "tasks" as const,
        title: "미완료 일감",
        view: "checklist" as const,
        itemIds: tasks
          .filter((task) => task.status === "open")
          .map((task) => task.id),
      },
    ],
    focusItemId: tasks[0].id,
  };
  const messages: ConversationMessage[] = [
    {
      id: "preview-request",
      role: "user",
      content: "프로젝트 전체 일감을 담당자별로 정리해 줘",
      presentation: null,
      status: "completed",
      createdAt: now,
      completedAt: now,
      version: 1,
    },
    {
      id: "preview-response",
      role: "assistant",
      content:
        "예시 프로젝트의 미완료 일감은 총 8건입니다. 담당자별로 정리했어요. 이 화면은 서버 연결 없이 보는 디자인 미리보기이며, 표시된 내용은 예시 데이터입니다.",
      presentation,
      status: "completed",
      createdAt: now,
      completedAt: now,
      version: 1,
    },
  ];
  const conversation: Conversation = {
    id: "preview-home",
    title: "프로젝트 일감 정리",
    surface: "home",
    status: "active",
    lastMessageAt: now,
    version: 1,
  };
  const history: Conversation[] = [
    "예시: 주간 일정 확인",
    "예시: 예약 업무 확인",
  ].map((title, index) => ({
    ...conversation,
    id: `preview-history-${index}`,
    title,
    surface: "chat",
    lastMessageAt: new Date(Date.now() - (index + 1) * 86400000).toISOString(),
  }));
  const conversations = [conversation, ...history];
  const transcriptById = new Map([
    [conversation.id, messages],
    ...history.map((item): [string, ConversationMessage[]] => [
      item.id,
      [
        {
          id: `${item.id}-message`,
          role: "user",
          content: item.title ?? "",
          presentation: null,
          status: "completed",
          createdAt: item.lastMessageAt ?? now,
          completedAt: item.lastMessageAt,
          version: 1,
        },
      ],
    ]),
  ]);
  const previewTurns = new Map<
    string,
    {
      job: AgentJob;
      reply: ConversationMessage;
      chunks: string[];
      started: number;
    }
  >();

  function previewSnapshot(id: string) {
    const history = transcriptById.get(id) ?? [];
    const turn = previewTurns.get(id);
    if (!turn) return { messages: history, job: null };
    const elapsed = Date.now() - turn.started;
    const count = Math.max(
      0,
      Math.min(
        turn.chunks.length,
        activityReview
          ? Math.floor((elapsed - 3000) / 900)
          : Math.floor(elapsed / 450),
      ),
    );
    const completed = count === turn.chunks.length;
    const reply: ConversationMessage = {
      ...turn.reply,
      content: turn.chunks.slice(0, count).join(""),
      status: completed ? "completed" : "streaming",
      completedAt: completed ? turn.reply.createdAt : null,
      version: count,
    };
    const job: AgentJob = {
      ...turn.job,
      state: completed ? "completed" : count ? "running" : "queued",
      finishedAt: completed ? turn.reply.createdAt : null,
      version: count + 1,
    };
    return { messages: count === 0 ? history : [...history, reply], job };
  }

  const list = (items: unknown[]) => ({ items, nextCursor: null });
  const json = (body: unknown, status = 200) => Response.json(body, { status });
  window.fetch = async (input, init) => {
    const url = new URL(
      input instanceof Request ? input.url : String(input),
      location.origin,
    );
    const path = url.pathname.replace(/^\/server(?=\/|$)/, "");
    const method = (
      init?.method ?? (input instanceof Request ? input.method : "GET")
    ).toUpperCase();
    const projectId = path.startsWith("/v1/projects/")
      ? decodeURIComponent(path.split("/")[3])
      : undefined;
    const otherParityProject = Boolean(
      parity && projectId && projectId !== parityProjectId,
    );
    if (!path.startsWith("/v1/") && !path.startsWith("/health/")) {
      const headers = new Headers(
        init?.headers ?? (input instanceof Request ? input.headers : undefined),
      );
      if (
        url.origin !== location.origin ||
        url.pathname === "/server" ||
        url.pathname.startsWith("/server/") ||
        (method !== "GET" && method !== "HEAD") ||
        headers.has("Authorization")
      ) {
        return json({ error: "design_preview_only" }, 400);
      }
      return originalFetch(input, init);
    }
    if ((keyboardReview || workspaceReview) && method === "GET") {
      if (path === "/v1/meetings") {
        const { transcript: _transcript, ...summary } = reviewMeeting;
        return json(list([summary]));
      }
      if (path === "/v1/meetings/preview-keyboard-meeting")
        return json(reviewMeeting);
    }
    if (
      workspaceReview &&
      method === "POST" &&
      path ===
        "/v1/meetings/preview-keyboard-meeting/action-items/preview-meeting-follow-up/decisions"
    ) {
      const item = reviewMeeting.actionItems[0];
      const { decision } = JSON.parse(String(init?.body ?? "{}"));
      if (
        !item ||
        item.status !== "suggested" ||
        !["approve", "reject"].includes(decision)
      )
        return json({ error: "preview_invalid_review" }, 409);
      item.status = decision === "approve" ? "applied" : "rejected";
      item.version++;
      if (item.status === "applied") {
        tasks.push({
          id: item.targetEntityId,
          title: item.title,
          notes: item.notes,
          projectId: item.projectId,
          assigneeName: item.assigneeName,
          status: "open",
          priority: item.priority,
          dueAt: item.dueAt,
          completedAt: null,
          version: 1,
        });
      }
      return json(item);
    }
    if (workspaceReview && path === "/v1/calendar/connections/google") {
      return json({
        available: true,
        status: "reauth_required",
        email: "calendar@example.test",
        grantedScopes: [],
        lastSuccessfulSyncAt: null,
        lastErrorCode: null,
        reauthRequired: true,
        version: 1,
      });
    }
    if (path === "/v1/inflow/review-question" && method === "POST") {
      const body = JSON.parse(String(init?.body ?? "{}"));
      const state = JSON.parse(body.context);
      await new Promise((resolve) => setTimeout(resolve, 950));
      if (receiptScenario === "question-error")
        return json({ error: "preview_unavailable" }, 503);
      return json({
        answer: `검수용 예시 답변 · ‘${state.plan.title}’\n현재 배정안의 담당자는 ${state.plan.assignee || "미정"}이고 마감은 ${state.plan.due}예요. ${state.evidence?.assignee?.quote ? "담당자 근거로 인용한 원문: " + state.evidence.assignee.quote : "담당자를 명시한 원문 근거는 확인되지 않았어요."}`,
      });
    }
    if (path === "/v1/ticket-prompt/draft" && method === "POST") {
      const request = JSON.parse(String(init?.body)) as TicketDraftRequest;
      const failure = new URLSearchParams(location.search).get("ticketDraft");
      const project =
        /^이 초안의 대상 프로젝트는 (비스킷링크|올데이페이)입니다/.exec(
          request.evidence,
        )?.[1];
      if (
        failure === "error" ||
        (failure === "partial" && project === "올데이페이")
      ) {
        return json({ error: "preview unavailable" }, 503);
      }
      const result: TicketDraftResponse = {
        goal: `${project ? `${project}에서 ` : ""}${request.title || `티켓 #${request.ticketId}`}에 적힌 동작과 기대 결과를 비교해요.`,
        checks: [
          "요청한 화면에서 거래 상태별로 실제 결과가 달라지는지 확인해요.",
        ],
        verification: "확인한 상태별 결과와 재현에 필요한 입력을 정리해요.",
        skills: request.candidates.some(
          ({ name }) => name === "preview-ticket-check",
        )
          ? [
              {
                name: "preview-ticket-check",
                reason: "티켓에 적힌 거래 조건을 기준으로 결과를 확인해요.",
                evidence: request.title,
              },
            ]
          : [],
      };
      return json(result);
    }
    const conversationRoute =
      /^\/v1\/conversations\/([^/]+)\/(turns|stream|messages|jobs\/latest)$/u.exec(
        path,
      );
    if (conversationRoute?.[2] === "stream") {
      const id = conversationRoute[1];
      const signal =
        init?.signal ?? (input instanceof Request ? input.signal : undefined);
      const encoder = new TextEncoder();
      let timer: ReturnType<typeof setTimeout> | undefined;
      let detach = () => {};
      return new Response(
        new ReadableStream({
          start(controller) {
            const stop = () => {
              clearTimeout(timer);
              detach();
              controller.close();
            };
            const send = () => {
              const snapshot = previewSnapshot(id);
              controller.enqueue(
                encoder.encode(
                  "event: snapshot\ndata: " + JSON.stringify(snapshot) + "\n\n",
                ),
              );
              if (!snapshot.job || snapshot.job.state === "completed") stop();
              else timer = setTimeout(send, 450);
            };
            if (signal?.aborted) {
              stop();
              return;
            }
            detach = () => signal?.removeEventListener("abort", stop);
            signal?.addEventListener("abort", stop, { once: true });
            send();
          },
          cancel() {
            clearTimeout(timer);
            detach();
          },
        }),
        { headers: { "Content-Type": "text/event-stream" } },
      );
    }
    if (conversationRoute?.[2] === "turns" && method === "POST") {
      const id = conversationRoute[1];
      const current = conversations.find((item) => item.id === id);
      if (!current) return json({ error: "preview_item_missing" }, 404);
      const body = init?.body
        ? JSON.parse(String(init.body))
        : await (input as Request).json();
      const request = body?.input?.[0]?.text;
      if (typeof request !== "string" || !request.trim())
        return json({ error: "preview_missing_text" }, 400);
      const snapshot = previewSnapshot(id);
      if (snapshot.job && snapshot.job.state !== "completed")
        return json({ error: "preview_busy" }, 409);
      const prior = [...snapshot.messages]
        .reverse()
        .find((item) => item.role === "user");
      const createdAt = new Date().toISOString();
      const messageId = crypto.randomUUID();
      const jobId = crypto.randomUUID();
      transcriptById.set(id, [
        ...snapshot.messages,
        {
          id: messageId,
          role: "user",
          content: request,
          presentation: null,
          status: "completed",
          createdAt,
          completedAt: createdAt,
          version: 1,
        },
      ]);
      current.title ??= request.slice(0, 40);
      current.lastMessageAt = createdAt;
      const requestedInflow =
        workspaceReview && request.includes("새 업무 요청")
          ? inflow.find(
              (item) =>
                item.suggestedTaskTitle &&
                request.includes(`‘${item.suggestedTaskTitle}’`),
            )
          : undefined;
      const requestedTask =
        workspaceReview &&
        (request.startsWith("할 일 ‘") || request.includes("현재 막힌 이유"))
          ? tasks.find(
              (item) => item.title && request.includes(`‘${item.title}’`),
            )
          : undefined;
      previewTurns.set(id, {
        started: Date.now(),
        job: {
          id: jobId,
          conversationId: id,
          state: "queued",
          createdAt,
          finishedAt: null,
          pendingAction: null,
          version: 1,
        },
        reply: {
          id: crypto.randomUUID(),
          role: "assistant",
          content: "",
          presentation: null,
          status: "streaming",
          createdAt,
          completedAt: null,
          version: 1,
        },
        chunks: requestedInflow
          ? [
              "## 배정 전에 확인할 내용\n\n",
              `**${requestedInflow.suggestedTaskTitle}**\n\n`,
              `${requestedInflow.analysisSummary ?? requestedInflow.suggestedTaskNotes}\n\n`,
              `- 담당자: ${requestedInflow.suggestedAssigneeName ?? "미정"}\n`,
              `- ${requestedInflow.assignmentEvidence?.deadline?.quote ?? "마감 근거를 다시 확인해 주세요."}\n\n`,
              "> 검수용 예시 답변이에요. 배정하거나 알리지 않았어요.",
            ]
          : requestedTask
            ? [
                "## 진행 상황을 확인했어요\n\n",
                `**${requestedTask.title}**\n\n`,
                `- 담당자: ${requestedTask.assigneeName ?? "미정"}\n`,
                `- ${requestedTask.waitingReason ?? "현재 진행 상태와 새 마감을 담당자에게 확인해 주세요."}\n\n`,
                "> 검수용 예시 답변이에요. 일감을 바꾸거나 전송하지 않았어요.",
              ]
            : /mermaid|흐름도|플로우차트/u.test(request.toLowerCase())
              ? [
                  "## 일감이 처리되는 흐름\n\n",
                  "| 단계 | 할 일 | 상태 |\n| --- | --- | :---: |\n",
                  "| 접수 | 요청의 목적 확인 | 완료 |\n| 검토 | 담당자와 마감일 확인 | 진행 중 |\n\n",
                  "```mermaid\nflowchart TD\n  A[업무 요청] --> B{등록할까요?}\n",
                  "  B -->|예| C[할 일에 추가]\n  B -->|아니요| D[확인한 대화로 이동]\n",
                  "```\n\n> 개발 화면에서 표와 흐름도를 확인하기 위한 예시예요.",
                ]
              : [
                  prior
                    ? "## 앞선 대화에 이어서\n\n"
                    : "## 요청을 정리했어요\n\n",
                  prior
                    ? "앞서 요청한 내용: " +
                      prior.content.replace(/\s+/gu, " ").slice(0, 120) +
                      "\n\n"
                    : "먼저 해야 할 일과 확인할 내용을 나눴어요.\n\n",
                  "- **먼저 할 일:** 오늘 마감인 업무부터 확인해요.\n",
                  "- **다음:** 담당자와 아직 정해지지 않은 기한을 확인해요.\n\n",
                  "> 개발 화면에서 흐름을 확인하기 위한 예시 답변이에요.",
                ],
      });
      return json(
        { jobId, messageId, conversationId: id, state: "queued" },
        202,
      );
    }
    if (path.endsWith("/stream")) {
      return new Response(
        new ReadableStream({
          start(controller) {
            const signal =
              init?.signal ??
              (input instanceof Request ? input.signal : undefined);
            if (signal?.aborted) controller.close();
            else
              signal?.addEventListener("abort", () => controller.close(), {
                once: true,
              });
          },
        }),
        { headers: { "Content-Type": "text/event-stream" } },
      );
    }
    if (path === "/v1/google-chat/connections")
      return json({
        available: true,
        items: [
          {
            id: "preview-company-account",
            email: "company@example.test",
            status:
              chatConnectionScenario === "reauth"
                ? "reauth_required"
                : chatConnectionScenario === "network-error"
                  ? "error"
                  : "active",
            lastSuccessfulSyncAt: now,
            lastErrorCode:
              chatConnectionScenario === "reauth"
                ? "preview_reauth_required"
                : null,
            reauthRequired: chatConnectionScenario === "reauth",
            connectedSpaceCount: chatSources.filter(
              (s) => s.accountId === "preview-company-account",
            ).length,
            version: 1,
          },
          ...(previewUnusedChatAccount
            ? [
                {
                  id: "preview-unused-chat-account",
                  email: "unused@example.test",
                  status: "active",
                  lastSuccessfulSyncAt: null,
                  lastErrorCode: null,
                  reauthRequired: false,
                  connectedSpaceCount: 0,
                  version: 1,
                },
              ]
            : []),
        ],
      });
    if (
      method === "DELETE" &&
      path === "/v1/google-chat/connections/preview-unused-chat-account"
    ) {
      previewUnusedChatAccount = false;
      return new Response(null, { status: 204 });
    }
    if (
      method === "DELETE" &&
      path === "/v1/google-chat/connections/preview-company-account"
    ) {
      return json({ error: { code: "google_chat.connection_in_use" } }, 409);
    }
    if (/^\/v1\/google-chat\/connections\/[^/]+\/spaces$/.test(path))
      return json(
        list(
          chatSources.map((s) => ({
            name: s.spaceName,
            displayName: s.displayName,
          })),
        ),
      );
    if (/^\/v1\/projects\/[^/]+\/google-chat-sources$/.test(path)) {
      if (method === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}"));
        const item: ProjectGoogleChatSource = {
          ...chatSources[0],
          ...body,
          id: `preview-added-${chatSources.length}`,
          purpose: body.purpose ?? "inflow",
          version: 1,
        };
        chatSources.push(item);
        return json(item, 201);
      }
      return json(list(otherParityProject ? [] : chatSources));
    }
    if (
      /^\/v1\/projects\/[^/]+\/google-chat-sources\/[^/]+\/purpose$/.test(
        path,
      ) &&
      method === "PUT"
    ) {
      const item = chatSources.find((s) => s.id === path.split("/")[5]);
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (!item || item.version !== body.expectedVersion)
        return json({ error: "preview_source_changed" }, 409);
      if (body.purpose === "inflow" && chatRoute?.sourceId === item.id)
        return json({ error: "preview_source_in_use" }, 400);
      item.purpose = body.purpose;
      item.version++;
      return json(item);
    }
    if (/^\/v1\/projects\/[^/]+\/google-chat-sources\/[^/]+\/sync$/.test(path))
      return json(list(chatSources));
    if (/^\/v1\/projects\/[^/]+\/chat-task-routing$/.test(path)) {
      if (method === "PUT") {
        const body = JSON.parse(String(init?.body ?? "{}"));
        if (body.expectedVersion !== (chatRoute?.version ?? 0))
          return json({ error: "preview_route_changed" }, 409);
        chatRoute = {
          projectId: "preview-project",
          sourceId: body.sourceId,
          directoryWebhookId: body.directoryWebhookId,
          version: ++chatRouteVersion,
        };
      }
      if (method === "DELETE") {
        if (
          Number(url.searchParams.get("expected_version")) !==
          chatRoute?.version
        )
          return json({ error: "preview_route_changed" }, 409);
        chatRoute = null;
        return new Response(null, { status: 204 });
      }
      return json({ item: otherParityProject ? null : chatRoute });
    }
    if (/^\/v1\/projects\/[^/]+\/webhooks$/.test(path))
      return json(
        list(
          otherParityProject
            ? []
            : [
                {
                  id: "preview-people",
                  projectId: "preview-project",
                  provider: "google_chat",
                  destinationLabel: "예시 담당자 명단",
                  mentionDirectory: previewPeople,
                  events: ["task.created", "task.updated", "task.completed"],
                  enabled: true,
                  version: 1,
                },
              ],
        ),
      );
    if (path === "/v1/scheduled-work/capabilities")
      return json({ completionRepliesAvailable: true });
    if (path === "/v1/task-completion-reviews" && method === "GET")
      return json(list(completionReviews));
    const completionDecision =
      /^\/v1\/task-completion-reviews\/([^/]+)\/decision$/.exec(path);
    if (completionDecision && method === "POST") {
      const index = completionReviews.findIndex(
        (review) => review.id === completionDecision[1],
      );
      const review = completionReviews[index];
      const task = tasks.find((current) => current.id === review?.taskId);
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (
        !task ||
        body.expectedVersion !== review.version ||
        body.expectedTaskVersion !== task.version
      ) {
        return json({ error: "preview_review_changed" }, 409);
      }
      if (body.kind === "approve") {
        task.status = "completed";
        task.completedAt = new Date().toISOString();
        task.version++;
      } else if (body.kind !== "reject") {
        return json({ error: "preview_review_invalid" }, 400);
      }
      completionReviews.splice(index, 1);
      return json({ ok: true });
    }
    if (path === "/v1/access/session" || path === "/v1/auth/refresh")
      return json({ ...issuePreviewTokens(), syncCursor: "0" });
    if (path === "/v1/home")
      return json({
        schedule: schedules,
        tasks: tasks.filter((task) => task.status === "open"),
        dueTasks: tasks,
        inflow: (homeFlow?.present(inflow) ?? inflow).filter(
          (item) =>
            item.status === "pending" &&
            !tasks.some(
              (task) =>
                task.id === item.promotedTaskId && task.status !== "open",
            ),
        ),
        recentInflow: inflow.filter(
          (item) =>
            (item.status === "promoted" && item.completionStatus !== "sent") ||
            (item.status === "dismissed" &&
              item.dismissalReplyStatus &&
              item.dismissalReplyStatus !== "sent"),
        ),
        recommendations,
        weeklyReports: [],
        deliveryRecovery,
      });
    const receiptItsmRetry =
      /^\/v1\/delivery-recovery\/itsm\/preview-receipt-itsm-(preview-inflow-\d+)\/retry$/u.exec(
        path,
      );
    const chatRetry =
      /^\/v1\/projects\/[^/]+\/webhook-deliveries\/preview-receipt-chat-(preview-inflow-\d+)\/retry$/u.exec(
        path,
      );
    if (receiptReview && chatRetry && method === "POST") {
      const clock = receiptClocks.get(chatRetry[1]);
      if (
        !clock ||
        clock.retryAt ||
        receiptScenario !== "chat-failure" ||
        Date.now() < clock.readyAt
      )
        return json({ error: "preview_not_retryable" }, 409);
      clock.retryAt = Date.now() + 1500;
      return json({ queued: true }, 202);
    }
    if (receiptReview && receiptItsmRetry && method === "POST") {
      const clock = receiptClocks.get(receiptItsmRetry[1]);
      if (
        !clock ||
        clock.retryAt ||
        receiptScenario !== "failure" ||
        Date.now() < clock.readyAt
      )
        return json({ error: "preview_not_retryable" }, 409);
      clock.retryAt = Date.now() + 1400;
      return json({ queued: true }, 202);
    }
    if (
      /^\/v1\/delivery-recovery\/(webhook|push|itsm)\/[^/]+\/retry$/.test(
        path,
      ) &&
      method === "POST"
    ) {
      const id = path.split("/")[4];
      const index = deliveryRecovery.findIndex(
        (item) => item.id === id && item.canRetry,
      );
      if (index < 0) return json({ error: "preview_conflict" }, 409);
      if (failedRetryOnce.delete(id))
        return json({ error: "preview_transient_failure" }, 503);
      deliveryRecovery.splice(index, 1);
      return json({ queued: true }, 202);
    }
    if (
      /^\/v1\/inflow\/[^/]+\/change-approval$/.test(path) &&
      method === "POST"
    ) {
      const item = inflow.find((item) => item.id === path.split("/")[3]);
      const body = JSON.parse(String(init?.body ?? "{}"));
      const task = tasks.find((task) => task.id === body.taskId);
      if (
        !item ||
        !task ||
        item.reviewed ||
        item.version !== body.expectedItemVersion ||
        task.version !== body.expectedTaskVersion ||
        item.sourceRevision !== body.sourceRevision
      )
        return json({ error: "preview_stale_change" }, 409);
      task.notes = body.notes;
      task.dueAt = body.dueAt;
      task.version++;
      item.reviewed = true;
      item.version++;
      return new Response(null, { status: 204 });
    }
    if (path === "/v1/recommendations") return json(list(recommendations));
    if (path === "/v1/schedule-entries" && method === "GET") {
      const from = url.searchParams.get("from");
      const to = url.searchParams.get("to");
      return json(
        list(
          schedules.filter(
            (entry) =>
              (!from || Date.parse(entry.endsAt) > Date.parse(from)) &&
              (!to || Date.parse(entry.startsAt) < Date.parse(to)),
          ),
        ),
      );
    }
    if (/^\/v1\/schedule-entries\/[^/]+$/.test(path) && method === "PUT") {
      const entry = schedules.find(({ id }) => id === path.split("/")[3]);
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (!entry || body.expectedVersion !== entry.version)
        return json({ error: "preview_conflict" }, 409);
      for (const field of [
        "title",
        "notes",
        "startsAt",
        "endsAt",
        "timeZone",
      ] as const)
        if (field in body) entry[field] = body[field];
      entry.version++;
      return json(entry);
    }
    if (
      /^\/v1\/projects\/[^/]+\/itsm-connection$/.test(path) &&
      method === "GET"
    )
      return json({
        available: true,
        item:
          parity && !otherParityProject
            ? {
                id: "preview-parity-itsm",
                projectId: parityProjectId,
                enabled: true,
                confirmationStatus: "confirmed",
                candidateProjectName: null,
                version: 1,
              }
            : null,
      });
    if (path === "/v1/scheduled-work") return json(list(scheduled));
    if (path === "/v1/scheduled-work/runs")
      return json({ items: [], nextCursor: null });
    if (path === "/v1/scheduled-work/preview") {
      const definition = JSON.parse(
        String(init?.body),
      ) as ScheduledWorkDefinition;
      const candidates = tasks.filter((task) =>
        definition.condition === "completion_confirmation"
          ? task.status === "completed" &&
            Boolean(task.completedAt) &&
            Date.parse(task.completedAt!) <=
              Date.now() - (definition.conditionHours ?? 24) * 3600000
          : task.status === "open" &&
            (definition.condition === "no_response"
              ? task.workflowState === "waiting"
              : definition.condition === "deadline_near"
                ? Boolean(task.dueAt) &&
                  Date.parse(task.dueAt!) >= Date.now() &&
                  Date.parse(task.dueAt!) <=
                    Date.now() + (definition.conditionHours ?? 24) * 3600000
                : true),
      );
      return json({
        taskIds: candidates.map((task) => task.id),
        messages: [
          `예시: 조건별 안내 (실제로 전송하지 않아요)\n\n${candidates.map((task) => `${task.assigneeName || "담당자 미정"}\n- ${task.title}`).join("\n\n") || "현재 조건에 맞는 일감이 없어요."}`,
        ],
        warnings: [],
        scheduleCount: 0,
        nextRunAt: scheduled[0].nextRunAt,
        holidayStatus: definition.skipHolidays
          ? { status: "holiday", name: "예시 공휴일" }
          : { status: "working_day" },
      });
    }
    if (/^\/v1\/scheduled-work\/[^/]+$/.test(path) && method === "PUT") {
      const body = JSON.parse(String(init?.body)) as {
        definition: ScheduledWorkDefinition;
        enabled: boolean;
      };
      const id = path.split("/").at(-1)!;
      const item: ScheduledWork = {
        id,
        ...body,
        nextRunAt: scheduled[0].nextRunAt,
        version: 2,
      };
      const index = scheduled.findIndex((existing) => existing.id === id);
      if (index < 0) scheduled.push(item);
      else scheduled[index] = item;
      return json(item);
    }
    const inflowRoute =
      /^\/v1\/projects\/([^/]+)\/inflow(?:\/([^/]+)\/decision)?$/.exec(path);
    if (inflowRoute) {
      const projectId = decodeURIComponent(inflowRoute[1]);
      if (!inflowRoute[2] && method === "GET") {
        const status = url.searchParams.get("status") ?? "all";
        return json(
          list(
            inflow.filter(
              (item) =>
                item.projectId === projectId &&
                (status === "all" || item.status === status),
            ),
          ),
        );
      }
      if (inflowRoute[2] && method === "POST") {
        const item = inflow.find(
          (item) =>
            item.projectId === projectId &&
            item.id === decodeURIComponent(inflowRoute[2]),
        );
        if (!item) return json({ error: "preview_item_missing" }, 404);
        try {
          const body =
            init?.body !== undefined
              ? JSON.parse(String(init.body))
              : input instanceof Request
                ? await input.clone().json()
                : undefined;
          if (
            body?.decision === "retry_completion" &&
            previewRecoveryFailures.delete(item.id)
          ) {
            return json({ error: "preview_retry_unavailable" }, 503);
          }
          if (receiptReview && body?.decision === "promote") {
            await new Promise<void>((resolve) =>
              setTimeout(resolve, homeFlowSaveDelay),
            );
            if (receiptScenario === "registration-error")
              return json({ error: "preview_retry_unavailable" }, 503);
          }
          if (
            workOverviewPreview &&
            body?.decision === "retry_analysis" &&
            body.expectedVersion === item.version &&
            item.analysisStatus === "failed"
          ) {
            item.analysisStatus = "ready";
            item.analysisClassification = "new_task";
            item.analyzedRevision = item.sourceRevision;
            item.version += 1;
            return json(item);
          }
          const result = applyDesignPreviewInflowDecision(item, tasks, body);
          const receiptClock = receiptClocks.get(item.id);
          if (
            receiptReview &&
            receiptScenario === "source-failure" &&
            receiptClock &&
            result.ok &&
            body?.decision === "retry_completion"
          ) {
            receiptClock.sourceRetryAt = Date.now() + 1400;
            item.completionStatus = "pending";
            item.completionReactionCompleted = true;
            item.completionReplyCompleted = false;
            return json(item);
          }
          if (receiptReview && result.ok && body?.decision === "promote") {
            item.completionStatus = "pending";
            item.completionReactionCompleted = false;
            item.completionReplyCompleted = false;
            receiptClocks.set(item.id, { readyAt: Date.now() + 2600 });
            return json({
              ...item,
              registeredTask: tasks.find(
                (task) => task.id === item.promotedTaskId,
              ),
            });
          }
          if (result.ok && deliveryPreview === "fail") {
            if (body?.decision === "promote") {
              item.completionStatus = "failed";
              item.completionReactionCompleted = true;
              item.completionErrorCode =
                "google_chat.completion_reply_provider_unavailable";
              return json(item);
            }
            if (body?.decision === "dismiss" && body.replyToSource === true) {
              item.dismissalReplyStatus = "failed";
              return json(item);
            }
          }
          return result;
        } catch {
          return json({ error: "preview_invalid_decision" }, 400);
        }
      }
      return json({ error: "design_preview_only" }, 400);
    }
    const receiptRoute =
      /^\/v1\/projects\/([^/]+)\/inflow\/([^/]+)\/receipt$/u.exec(path);
    if (receiptRoute && method === "GET") {
      const item = inflow.find(
        (entry) =>
          entry.projectId === receiptRoute[1] && entry.id === receiptRoute[2],
      );
      if (!item) return json({ error: "preview_item_missing" }, 404);
      const clock = receiptClocks.get(item.id);
      const task = tasks.find((entry) => entry.id === item.promotedTaskId);
      const pending = !!clock && Date.now() < clock.readyAt;
      const sourceBroken =
        !!clock &&
        !pending &&
        !clock.sourceRetryAt &&
        receiptScenario === "source-failure";
      const sourceWaiting =
        !!clock?.sourceRetryAt && Date.now() < clock.sourceRetryAt;
      if (clock && !pending) {
        item.completionStatus = sourceBroken
          ? "failed"
          : sourceWaiting
            ? "pending"
            : "sent";
        item.completionReactionCompleted = true;
        item.completionReplyCompleted = !sourceBroken && !sourceWaiting;
      }
      const retryPending = !!clock?.retryAt && Date.now() < clock.retryAt;
      const broken =
        !!clock && !pending && !clock.retryAt && receiptScenario === "failure";
      const sourceStatus: SourceDeliveryState =
        item.completionStatus === "failed"
          ? "failed"
          : item.completionStatus === "pending"
            ? "pending"
            : "not_requested";
      const deliveries: AssignmentDelivery[] = clock
        ? [
            {
              id: `preview-receipt-chat-${item.id}`,
              kind: "webhook",
              status:
                pending || retryPending
                  ? "queued"
                  : receiptScenario === "chat-failure" && !clock.retryAt
                    ? "failed"
                    : "delivered",
            },
            {
              id: `preview-receipt-itsm-${item.id}`,
              kind: "itsm",
              status:
                pending || retryPending
                  ? "queued"
                  : broken
                    ? "failed"
                    : "succeeded",
            },
          ]
        : [];
      const result: AssignmentReceiptData = {
        version: item.version,
        registration: item.status,
        taskId: task?.id ?? null,
        taskTitle: task?.title ?? null,
        registeredTask: task,
        reaction: clock
          ? pending
            ? "pending"
            : "done"
          : item.completionReactionCompleted
            ? "done"
            : sourceStatus,
        reply: clock
          ? pending || sourceWaiting
            ? "pending"
            : sourceBroken
              ? "failed"
              : "done"
          : item.completionReplyCompleted
            ? "done"
            : sourceStatus,
        deliveries,
      };
      return json(result);
    }
    const projectHistory = /^\/v1\/projects\/([^/]+)\/completed-tasks$/u.exec(
      path,
    );
    if (projectHistory && method === "GET")
      return json(
        previewProjectCompletedPage(
          tasks,
          decodeURIComponent(projectHistory[1]),
          url.searchParams,
        ),
      );
    if (path === "/v1/tasks/deadline-followups") {
      const eligible =
        review === "followup" &&
        !followupQueued &&
        followupTask.status === "open" &&
        followupTask.workflowState !== "waiting";
      return json({
        items: eligible
          ? [
              {
                taskId: followupTask.id,
                version: followupTask.version,
                assignmentId: "preview-followup-assignment",
                roomName: "예시 개발 대화방",
                completionHint:
                  "거래 원장과 정산 내역을 대조해 누락 원인을 확인합니다.",
              },
            ]
          : [],
      });
    }
    if (path.endsWith("/deadline-followup") && method === "POST") {
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (
        review !== "followup" ||
        path !== `/v1/tasks/${followupTask.id}/deadline-followup` ||
        followupQueued ||
        followupTask.status !== "open" ||
        followupTask.workflowState === "waiting" ||
        body.assignmentId !== "preview-followup-assignment" ||
        body.expectedVersion !== followupTask.version
      )
        return json({ error: "stale" }, 409);
      if (!body.message?.trim() || body.message.length > 1200)
        return json({ error: "invalid" }, 400);
      followupQueued = true;
      return json({ deliveryId: "preview-followup-only" }, 202);
    }
    if (path === "/v1/tasks" && method === "POST") {
      const body = JSON.parse(String(init?.body ?? "{}"));
      const task: Task = {
        ...body,
        id: `preview-created-${tasks.length}`,
        status: "open",
        createdAt: new Date().toISOString(),
        completedAt: null,
        completionNote: null,
        version: 1,
      };
      tasks.push(task);
      return json(task, 201);
    }
    if (path === "/v1/tasks")
      return json(
        list(
          tasks.filter(
            (task) =>
              (url.searchParams.get("status") === "all" ||
                task.status === (url.searchParams.get("status") ?? "open")) &&
              (!url.searchParams.get("projectId") ||
                task.projectId === url.searchParams.get("projectId")),
          ),
        ),
      );
    if (path.startsWith("/v1/tasks/")) {
      const task = tasks.find((task) => path.split("/")[3] === task.id);
      if (!task) return json({ error: "preview_item_missing" }, 404);
      if (init?.method === "POST" && path.endsWith("/complete")) {
        task.completionNote =
          JSON.parse(String(init?.body ?? "{}")).completionNote ?? null;
        task.status = "completed";
        task.completedAt = new Date().toISOString();
        task.version += 1;
      }
      if (init?.method === "POST" && path.endsWith("/reopen")) {
        task.status = "open";
        task.completedAt = null;
        task.completionNote = null;
        task.version += 1;
      }
      if (method === "PUT") {
        const body = JSON.parse(String(init?.body ?? "{}"));
        if (body.expectedVersion !== task.version)
          return json({ error: "preview_conflict" }, 409);
        if (body.workflowState === "waiting" && !body.waitingReason?.trim())
          return json({ error: "preview_waiting_reason_required" }, 400);
        Object.assign(task, body, { version: task.version + 1 });
        if (task.status === "open") task.completedAt = null;
      }
      if (method === "DELETE") {
        task.status = "cancelled";
        task.completedAt = null;
        return new Response(null, { status: 204 });
      }
      return json(task);
    }
    if (path === "/v1/conversations") {
      if (method === "GET")
        return json(
          list(conversations.filter((item) => item.status === "active")),
        );
      if (method === "POST") {
        try {
          const body =
            init?.body !== undefined
              ? JSON.parse(String(init.body))
              : input instanceof Request
                ? await input.clone().json()
                : undefined;
          if (
            !body ||
            typeof body.clientConversationId !== "string" ||
            !["home", "chat"].includes(body.surface)
          )
            return json({ error: "preview_invalid_conversation" }, 400);
          const next: Conversation = {
            id: body.clientConversationId,
            title: typeof body.title === "string" ? body.title : null,
            surface: body.surface,
            status: "active",
            lastMessageAt: null,
            version: 1,
          };
          if (next.surface === "home") {
            for (const existing of conversations) {
              if (existing.surface !== "home" || existing.status !== "active")
                continue;
              if (
                body.preservePreviousHome &&
                (existing.lastMessageAt || existing.title)
              )
                existing.surface = "chat";
              else existing.status = "archived";
            }
          }
          conversations.push(next);
          return json(next, 201);
        } catch {
          return json({ error: "preview_invalid_conversation" }, 400);
        }
      }
    }
    const archiveRoute = /^\/v1\/conversations\/([^/]+)\/archive$/.exec(path);
    const singleConversationRoute = /^\/v1\/conversations\/([^/]+)$/.exec(path);
    if (singleConversationRoute && method === "DELETE") {
      const id = decodeURIComponent(singleConversationRoute[1]);
      const index = conversations.findIndex((item) => item.id === id);
      if (index < 0) return json({ error: "preview_item_missing" }, 404);
      const job = previewSnapshot(id).job;
      if (previewTurns.has(id) && job?.state !== "completed")
        return json({ error: "conversation.busy" }, 409);
      conversations.splice(index, 1);
      transcriptById.delete(id);
      previewTurns.delete(id);
      return new Response(null, { status: 204 });
    }
    if (archiveRoute && method === "POST") {
      const item = conversations.find(
        (item) => item.id === decodeURIComponent(archiveRoute[1]),
      );
      if (!item) return json({ error: "preview_item_missing" }, 404);
      item.status = "archived";
      item.version += 1;
      return new Response(null, { status: 204 });
    }
    if (
      conversationRoute?.[2] === "messages" &&
      !conversations.some(
        (item) => item.id === conversationRoute[1] && item.status === "active",
      )
    )
      return json({ error: "preview_item_missing" }, 404);
    if (conversationRoute?.[2] === "messages") {
      const id = conversationRoute[1];
      if (
        activityReview &&
        !previewTurns.has(id) &&
        transcriptById.get(id)?.length
      ) {
        const signal =
          init?.signal ?? (input instanceof Request ? input.signal : undefined);
        await new Promise<void>((resolve, reject) => {
          function abort() {
            clearTimeout(timer);
            reject(signal?.reason);
          }
          const timer = setTimeout(() => {
            signal?.removeEventListener("abort", abort);
            resolve();
          }, 2400);
          if (signal?.aborted) abort();
          else signal?.addEventListener("abort", abort, { once: true });
        });
      }
      return json(list(previewSnapshot(id).messages));
    }
    if (
      conversationRoute?.[2] === "jobs/latest" &&
      previewTurns.has(conversationRoute[1])
    )
      return json(previewSnapshot(conversationRoute[1]).job);
    if (
      path.endsWith("/jobs/latest") &&
      conversationRoute?.[1] !== conversation.id
    )
      return new Response(null, { status: 204 });
    if (path.endsWith("/jobs/latest"))
      return json({
        id: "preview-job",
        conversationId: conversation.id,
        state: "completed",
        createdAt: now,
        finishedAt: now,
        version: 1,
        pendingAction: null,
      });
    if (path === "/v1/agent/authentication")
      return json({ state: "ready", verificationUrl: null, userCode: null });
    if (path === "/v1/agent/models")
      return json({
        items: [],
        selectedModelId: null,
        selectedReasoningEffort: null,
      });
    if (path === "/v1/sync/stream") return previewSyncStream(init?.signal);
    if (path === "/v1/sync/changes")
      return json({
        items: [],
        nextCursor: "0",
        currentCursor: "0",
        hasMore: false,
      });
    if (path === "/v1/workspaces")
      return json(
        list([
          {
            id: "preview-workspace",
            scope: "personal",
            name: parity ? "개인" : "내 작업 공간",
            version: 1,
          },
          ...(parity
            ? [
                {
                  id: parityWorkspaceId,
                  scope: "company",
                  name: "회사",
                  version: 1,
                },
              ]
            : []),
        ]),
      );
    if (parity && path === "/v1/reports/weekly")
      return json(
        parity.report(
          url.searchParams.get("workspaceId") ?? "preview-workspace",
        ),
      );
    if (path === "/v1/reports/weekly")
      return json({
        workspaceId: "preview-workspace",
        periodStart: new Date(Date.now() - 6 * 86400000).toISOString(),
        periodEnd: now,
        createdTaskCount: tasks.length,
        completedTaskCount: tasks.filter((task) => task.status === "completed")
          .length,
        backlogStartCount: 0,
        backlogEndCount: tasks.filter((task) => task.status === "open").length,
        backlogDelta: tasks.filter((task) => task.status === "open").length,
        overdueTaskCount: tasks.filter(
          (task) =>
            task.status === "open" &&
            task.dueAt &&
            new Date(task.dueAt).getTime() < Date.now(),
        ).length,
        staleTaskCount: 1,
        unassignedTaskCount: tasks.filter((task) => !task.assigneeName).length,
        projects: [
          {
            projectId: "preview-project",
            title: "예시 프로젝트",
            managementMode: "operation",
            createdTaskCount: tasks.length,
            completedTaskCount: tasks.filter(
              (task) => task.status === "completed",
            ).length,
            backlogStartCount: 0,
            backlogEndCount: tasks.filter((task) => task.status === "open")
              .length,
            backlogDelta: tasks.filter((task) => task.status === "open").length,
            overdueTaskCount: tasks.filter(
              (task) =>
                task.status === "open" &&
                task.dueAt &&
                Date.parse(task.dueAt) < Date.now(),
            ).length,
            staleTaskCount: 1,
            unassignedTaskCount: 0,
            averageCycleTimeHours: 24,
            onTimeCompletionPercent: null,
            health: "at_risk",
          },
        ],
      } satisfies WeeklyReport);
    if (parity && path === "/v1/projects" && method === "GET") {
      const workspaceId = url.searchParams.get("workspaceId");
      return json(
        list(
          workspaceId === parityWorkspaceId
            ? parity.projects.map((project) => {
                const related = tasks.filter(
                  (task) => task.projectId === project.id,
                );
                return {
                  ...project,
                  openTaskCount: related.filter(
                    (task) => task.status === "open",
                  ).length,
                  completedTaskCount: related.filter(
                    (task) => task.status === "completed",
                  ).length,
                  totalTaskCount: related.length,
                };
              })
            : [],
        ),
      );
    }
    if (path === "/v1/projects")
      return json(
        list([
          {
            id: "preview-project",
            workspaceId: "preview-workspace",
            title: "예시 프로젝트",
            objective: "예시 일감을 확인하고 정리해요.",
            status: "active",
            managementMode: "operation",
            reportingEnabled: true,
            staleThresholdDays: 7,
            riskLevel: 0,
            nextAction: null,
            dueAt: null,
            openTaskCount: tasks.filter((task) => task.status === "open")
              .length,
            totalTaskCount: tasks.length,
            completedTaskCount: tasks.filter(
              (task) => task.status === "completed",
            ).length,
            overdueTaskCount: 1,
            unassignedTaskCount: 0,
            progressPercent: 0,
            // Match the weekly report fixture so the preview never shows two answers for one week.
            weeklyCreatedTaskCount: tasks.length,
            weeklyCompletedTaskCount: tasks.filter(
              (task) => task.status === "completed",
            ).length,
            backlogDelta: tasks.filter((task) => task.status === "open").length,
            staleTaskCount: 0,
            averageCycleTimeHours: 0,
            onTimeCompletionPercent: null,
            health: "on_track",
            version: 1,
          },
        ]),
      );
    if (/^\/v1\/projects\/[^/]+\/weekly-evidence$/.test(path)) {
      const metric = url.searchParams.get("metric");
      return json(
        list(
          tasks.filter(
            (task) =>
              (!parity || task.projectId === projectId) &&
              (metric === "completed" || metric === "on_time"
                ? task.status === "completed"
                : metric === "created"
                  ? true
                  : task.status === "open" &&
                    (metric === "overdue"
                      ? Boolean(task.dueAt) &&
                        Date.parse(task.dueAt!) < Date.now()
                      : metric === "waiting"
                        ? task.workflowState === "waiting"
                        : metric === "unassigned"
                          ? !task.assigneeName
                          : metric === "stale"
                            ? task.id === tasks[1].id
                            : true)),
          ),
        ),
      );
    }
    if (path === "/health/live")
      return json({ status: "ok", service: "api", buildSha: "design-preview" });
    if (path === "/health/ready")
      return json({
        status: "ready",
        checks: { configuration: "ok", database: "ok", migrations: "ok" },
        schemaVersion: 1,
      });
    // Never forward preview actions or credentials to a real server.
    if (method !== "GET" && method !== "HEAD")
      return json({ error: "design_preview_only" }, 400);
    return json(list([]));
  };
}
