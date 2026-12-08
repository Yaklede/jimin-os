const DELIVERY_NOT_SENT = "failed";

export const projectCopy = {
  eyebrow: "업무 운영",
  title: "프로젝트",
  description: "개인과 회사의 일을 목적과 다음 행동으로 정리해요.",
  scopeLabel: "업무 범위 선택",
  goalsSummary: "목표",
  goalsSummaryDescription: (count: number) =>
    count
      ? `진행 중인 목표 ${count}개를 필요할 때 펼쳐 봐요.`
      : "목표를 추가하거나 연결해요.",
  createTitle: "새 프로젝트 만들기",
  createDescription: "목적과 바로 이어서 할 일을 함께 적어 두세요.",
  projectNameLabel: "프로젝트 이름",
  projectNameHint: "예: 월든페이 계약 등록 개선",
  objectiveLabel: "이 프로젝트에서 이루려는 일",
  objectiveHint: "완료했을 때 달라져야 하는 결과를 적어 보세요.",
  nextActionLabel: "지금 이어서 할 일",
  nextActionHint: "예: 계약 등록 화면의 흐름 정리하기",
  riskLabel: "현재 위험",
  riskLevels: ["안정적", "살펴볼 점", "일정 지연 가능", "바로 확인"],
  dueDateLabel: "마감일",
  noDueDate: "정하지 않음",
  statusLabel: "프로젝트 상태",
  currentStateLabel: "프로젝트 현재 상태",
  managementModeLabel: "관리 방식",
  managementModes: {
    completion: "완료형",
    operation: "운영형",
  },
  managementModeDescription: {
    completion: "끝나는 조건이 있는 프로젝트로 진행률을 확인해요.",
    operation: "계속 들어오는 일을 유입량과 처리량으로 확인해요.",
  },
  weeklyReportingLabel: "주간 리포트 받기",
  weeklyReportingDescription:
    "매주 처리 흐름과 다음 주 우선순위를 함께 정리해요.",
  staleThresholdLabel: "정체된 일 기준",
  staleThresholdDescription:
    "이 기간 동안 바뀌지 않은 열린 일을 따로 알려드려요.",
  staleThresholdOption: (days: number) => `${days}일 동안 변화 없음`,
  statuses: {
    active: "진행 중",
    paused: "잠시 멈춤",
    completed: "완료",
  },
  listTitle: "프로젝트 목록",
  backToList: "프로젝트 목록으로",
  manageAccounts: "계정 연결",
  overviewDisclosure: "프로젝트 요약",
  addProjectTaskAction: "할 일 추가",
  supplementaryTools: "프로젝트 운영 도구",
  manageChatConnections: "대화방 연결 관리",
  projectOtherConnections: "ITSM·웹훅·알림 설정",
  connectedChatRooms: "Google Chat 대화방",
  addChatRoom: "대화방 추가",
  projectCount: (count: number) => `${count}개`,
  openTaskCount: (count: number) => `열린 일 ${count}개`,
  projectProgress: (progress: number) => `진행률 ${progress}%`,
  progressTitle: "진행 상태",
  progressSummary: (completed: number, total: number) =>
    total
      ? `실행할 일 ${total}개 중 ${completed}개 완료`
      : "실행할 일을 정해 주세요",
  progressPercent: (progress: number) => `${progress}%`,
  overdueTaskCount: (count: number) => `기한 지난 일 ${count}개`,
  unassignedTaskCount: (count: number) => `담당자 없는 일 ${count}개`,
  projectHealth: {
    on_track: "순조롭게 진행 중",
    at_risk: "지금 확인이 필요해요",
    needs_attention: "정리가 필요한 일이 있어요",
    needs_plan: "다음 계획이 필요해요",
    ready_to_complete: "완료 여부를 확인해 주세요",
    paused: "잠시 멈춘 상태",
    completed: "완료한 프로젝트",
  },
  operationHealthTitle: "운영 상태",
  operationPeriod: "최근 7일",
  operationSummary: (open: number, backlogDelta: number) =>
    `열린 일 ${open}개 · 주간 변화 ${backlogDelta > 0 ? `+${backlogDelta}` : backlogDelta}`,
  operationMetrics: {
    open: "열린 일",
    inflow: "새로 들어온 일",
    completed: "완료한 일",
    backlog: "열린 일 변화",
    overdue: "기한 지난 일",
    stale: "정체된 일",
    unassigned: "담당자 없는 일",
    chatAttention: "확인할 Chat",
    gmailAttention: "확인할 메일",
    cycleTime: "평균 처리 시간",
    onTime: "기한 내 완료",
  },
  backlogDelta: (value: number) =>
    value > 0 ? `+${value}` : value === 0 ? "변화 없음" : `${value}`,
  cycleTime: (hours: number) => {
    if (hours <= 0) return "기록 없음";
    if (hours < 24) return `${hours}시간`;
    return `${Math.round(hours / 24)}일`;
  },
  onTimeCompletion: (value?: number) =>
    typeof value !== "number" ? "기록 없음" : `${value}%`,
  noNextAction: "다음 행동을 정해 보세요.",
  emptyTitle: "아직 프로젝트가 없어요",
  emptyDescription: "반복해서 챙길 일을 프로젝트로 묶어 보세요.",
  selectTitle: "프로젝트를 선택해 주세요",
  selectDescription: "다음 행동과 연결된 일을 한곳에서 볼 수 있어요.",
  objectiveEmpty: "이 프로젝트의 목표를 아직 적지 않았어요.",
  projectDetailLabel: "프로젝트 현재 상태",
  detailTabsLabel: "프로젝트에서 볼 내용",
  detailTabs: {
    tasks: "일감",
    weekly: "주간 리포트",
    inflow: "확인할 대화",
    integrations: "연결 관리",
    activity: "완료 기록",
  },
  detailTabsMobile: {
    tasks: "일감",
    weekly: "리포트",
    inflow: "대화",
    integrations: "연결",
    activity: "완료",
  },
  weeklyReportTitle: "이번 주 운영 리포트",
  weeklyReportEyebrow: "이번 주 흐름",
  weeklyReportSummary: (
    created: number,
    completed: number,
    backlogDelta: number,
  ) =>
    `새로 들어온 일 ${created}개 · 완료 ${completed}개 · 열린 일 변화 ${backlogDelta > 0 ? `+${backlogDelta}` : backlogDelta}`,
  weeklyProjectSummary: (completed: number, backlogDelta: number) =>
    `완료 ${completed}개 · 열린 일 변화 ${backlogDelta > 0 ? `+${backlogDelta}` : backlogDelta}`,
  weeklyReportProjectTitle: (title: string) => `${title} 주간 리포트`,
  weeklyReportDisabledTitle: "주간 리포트가 꺼져 있어요",
  weeklyReportDisabledDescription:
    "프로젝트 수정에서 주간 리포트를 켜면 처리 흐름을 정리해 드려요.",
  weeklyReportEmptyTitle: "이번 주 기록을 준비하고 있어요",
  weeklyReportEmptyDescription:
    "일을 추가하거나 완료하면 이번 주 변화와 확인할 점을 보여드려요.",
  weeklyReportLoadProblem: "주간 리포트를 불러오지 못했어요.",
  weeklyReportLoadAction: "연결 상태를 확인한 뒤 프로젝트를 다시 열어 주세요.",
  weeklyFocusTitle: "다음으로 확인할 점",
  weeklyFocusDescription: "이번 주 흐름에서 먼저 정리하면 좋은 항목이에요.",
  weeklyFocusOverdue: (count: number) =>
    `기한이 지난 일 ${count}개를 먼저 정리해요.`,
  weeklyFocusStale: (count: number) =>
    `오랫동안 바뀌지 않은 일 ${count}개를 확인해요.`,
  weeklyFocusUnassigned: (count: number) =>
    `담당자 없는 일 ${count}개를 배정해요.`,
  weeklyFocusBacklog: (count: number) =>
    `이번 주 열린 일이 ${count}개 늘었어요.`,
  weeklyFocusClear: "기한·정체·담당자 누락 없이 안정적으로 운영 중이에요.",
  weeklyOpenTasks: "열린 일 확인하기",
  weeklyHistoryTitle: "지난 주간 리포트",
  weeklyHistoryDescription: "지난 흐름과 비교해 달라진 점을 확인해요.",
  weeklyHistoryEmpty:
    "아직 비교할 지난 리포트가 없어요. 다음 주부터 변화가 쌓여요.",
  weeklyHistoryAttention: (
    overdue: number,
    stale: number,
    unassigned: number,
  ) =>
    `기한 지난 일 ${overdue}개 · 정체된 일 ${stale}개 · 담당자 없는 일 ${unassigned}개`,
  reportDocumentTitle: "보고서 초안",
  reportDocumentDescription:
    "이번 주 운영 데이터를 보고서 형태로 저장하고 검토할 수 있어요.",
  reportCreate: "보고서 작성",
  reportRefresh: "최신 지표로 다시 만들기",
  reportLoading: "보고서를 불러오고 있어요.",
  reportEmptyTitle: "아직 저장된 보고서가 없어요",
  reportEmptyDescription:
    "보고서 작성을 누르면 현재 프로젝트의 주간 흐름을 정리해요.",
  reportSummaryLabel: "요약",
  reportFocusLabel: "먼저 확인할 점",
  reportSaveDraft: "초안 저장",
  reportFinalize: "보고서 확정",
  reportHistoryLabel: "이전 보고서 보기",
  reportLoadProblem: "보고서를 불러오지 못했어요.",
  reportGenerateProblem:
    "보고서를 만들지 못했어요. 잠시 후 다시 시도해 주세요.",
  reportSaveProblem:
    "보고서 초안을 저장하지 못했어요. 최신 버전을 확인해 주세요.",
  reportFinalizeProblem:
    "보고서를 확정하지 못했어요. 최신 버전을 확인해 주세요.",
  reportStatus: {
    draft: "검토 필요",
    finalized: "확정됨",
    archived: "보관됨",
    failed: "만들지 못했어요. 다시 만들 수 있어요.",
  },
  editProject: "프로젝트 수정하기",
  openProjectOverview: "프로젝트 정보 보기",
  collapseProjectOverview: "프로젝트 정보 접기",
  editTitle: "프로젝트 수정",
  editDescription: "목표와 현재 상태, 다음 행동을 최신 내용으로 바꿔요.",
  saveChanges: "저장하기",
  deleteAction: "삭제",
  projectUpdated: "프로젝트를 최신 내용으로 바꿨어요.",
  projectUpdateNotice:
    "프로젝트를 바꾸지 못했어요. 최신 상태를 불러온 뒤 다시 시도해 주세요.",
  deleteProject: "프로젝트 삭제",
  keepProject: "프로젝트 유지",
  deleteProjectTitle: "이 프로젝트를 삭제할까요?",
  deleteProjectDescription:
    "일감은 프로젝트 연결만 해제되고, 웹훅 연결은 함께 삭제돼요. 프로젝트는 화면에서 복구할 수 없어요.",
  projectDeleteNotice:
    "프로젝트를 삭제하지 못했어요. 최신 상태를 불러온 뒤 다시 시도해 주세요.",
  completedProjectNotice:
    "완료한 프로젝트에는 새 일을 추가하지 않아요. 다시 진행하려면 프로젝트 상태를 바꿔 주세요.",
  workItemsTitle: "지금 할 일",
  completedWorkItemsTitle: "완료한 일",
  completedWorkItemsEmpty: "아직 완료한 일이 없어요.",
  completedTaskCount: (count: number) => `${count}개`,
  completedTaskMeta: (meta: string) => `완료 · ${meta}`,
  taskAssignee: (name?: string) =>
    name?.trim() ? `담당자: ${name.trim()}` : "담당자: 미정",
  reopenTask: (title: string) => `${title} 다시 진행하기`,
  workItemsEmpty: "아직 연결된 일이 없어요. 바로 이어서 할 일을 추가해 보세요.",
  workItemLabel: "프로젝트에 추가할 일",
  workItemHint: "이 프로젝트에서 바로 할 일을 적어 보세요",
  parentTaskLabel: "상위 일",
  parentTaskNone: "독립된 일로 추가",
  subtaskCount: (count: number) => `하위 일 ${count}개`,
  completeChildrenFirst: "하위 일을 모두 완료한 뒤 끝낼 수 있어요.",
  editWorkItem: (title: string) => `${title} 내용 수정`,
  workItemDetail: (title: string) => `${title} 상세 내용`,
  workItemTitleLabel: "일 이름",
  workItemTitleRequired: "일 이름을 적어 주세요.",
  workItemNotesLabel: "처리할 내용",
  workItemNotesHint: "완료 조건이나 확인할 내용을 적어 보세요.",
  workItemNotesEmpty: "아직 적어 둔 설명이 없어요.",
  workItemAssigneeLabel: "담당자",
  workItemAssigneeHint: "이 일을 맡을 사람의 이름",
  workItemAssigneeEmpty: "아직 정하지 않았어요",
  workItemDueEmpty: "기한을 정하지 않았어요",
  workItemPriorityLabel: "우선순위",
  // One priority scale everywhere: requests, plans, tasks and AI cards write and read the same value.
  taskPriorities: ["낮음", "보통", "중요", "가장 먼저"],
  stopEditingWorkItem: "수정 그만두기",
  saveWorkItem: "일 내용 저장하기",
  removeWorkItem: "목록에서 지우기",
  removingWorkItem: "지우는 중",
  keepWorkItem: "계속 보관하기",
  removeWorkItemConfirm:
    "이 일은 목록에서 사라지지만 변경 기록은 안전하게 보관해요. 지울까요?",
  taskUpdateNotice:
    "일을 바꾸지 못했어요. 최신 내용을 불러온 뒤 다시 시도해 주세요.",
  taskRemoveNotice:
    "일을 지우지 못했어요. 최신 내용을 불러온 뒤 다시 시도해 주세요.",
  inflowTitle: "확인할 대화",
  inflowNewTitle: "새 업무 요청",
  inflowExistingTitle: "기존 일감 소식",
  inflowUncertainTitle: "확인할 대화",
  inflowUncertainDescription:
    "새 업무인지 확실하지 않은 대화예요. 원문을 확인한 뒤 다시 분석하거나 업무에서 제외해 주세요.",
  inflowUncertainEmpty: "분류를 확인할 대화가 없어요.",
  inflowTabsLabel: "업무 요청 구분",
  inflowNewTabShort: "새 요청",
  inflowExistingTabShort: "기존 소식",
  inflowNewEmpty:
    "새 업무 요청이 없어요. 기존 일감 소식에서 새 답글을 확인해 보세요.",
  inflowExistingEmpty:
    "기존 일감에 새 답글이 없어요. 새 요청 탭에서 들어온 업무를 확인해 보세요.",
  inflowExistingEyebrow: "등록된 일감의 새 소식",
  inflowExistingOpen: (count: number) => `추가 대화 ${count}건 확인하기`,
  inflowExistingCollapse: "추가 대화 간단히 보기",
  inflowExistingQueueTitle: "새 답글이 온 일감",
  inflowExistingDescription:
    "등록된 일감에 새 답글이 왔어요. 내용을 확인하고 기존 일감에서 이어서 처리해 주세요.",
  inflowReviewedTitle: "확인한 대화",
  inflowReviewed: "확인함",
  inflowUnread: "새 내용 있음",
  inflowMarkSeen: "확인 처리",
  /** Neither quiet action makes a task; say what each does before it is pressed. */
  inflowQuietActionsHelp:
    "확인 처리는 일감 없이 확인한 대화로 옮겨요. 업무 아님은 사유를 정한 뒤 닫아요.",
  inflowMarkSeenSaving: "확인 처리 중…",
  inflowReviewMoved: "확인한 대화로 이동했어요.",
  inflowBulkSelect: "여러 건 선택",
  inflowBulkToolbar: "대화 여러 건 선택",
  inflowBulkSelectAll: (count: number) => `전체 ${count}건 선택`,
  inflowBulkCount: (count: number) => `${count}건 선택`,
  inflowBulkCancel: "취소",
  /** The batch form of the single "확인 처리" action, so both buttons say the same thing. */
  inflowBulkConfirm: (count: number) =>
    count ? `${count}건 확인 처리` : "확인 처리",
  inflowBulkSaving: (count: number) => `${count}건 확인 처리 중…`,
  inflowBulkSaved: (count: number) => `대화 ${count}건을 확인 처리했어요.`,
  inflowBulkRetry: (count: number) =>
    `${count}건을 확인 처리하지 못했어요. 남은 대화를 확인하고 다시 시도해 주세요.`,
  inflowBulkChanged:
    "새 내용이 있는 대화는 선택에서 제외했어요. 내용을 확인한 뒤 다시 선택해 주세요.",
  inflowReviewProblem: "확인 상태를 저장하지 못했어요. 다시 시도해 주세요.",
  inflowDismissReason: "제외 사유",
  inflowDismissReasonLabel: "제외 사유 (선택)",
  inflowDismissReasonPlaceholder:
    "예: 이미 처리했거나 다른 담당자가 진행 중인 일이에요.",
  inflowDismissReasonRequired: "답글로 남길 사유를 적어 주세요.",
  inflowDismissReplyLabel: "이 사유를 원문 대화에 답글로 남기기",
  inflowDismissSave: "업무 아님으로 저장하기",
  inflowDismissCancel: "계속 검토하기",
  inflowDismissReplySent: "원문 대화에 사유를 남겼어요.",
  inflowDismissReplyPending: "업무 아님으로 저장했어요. 답글을 보내고 있어요.",
  inflowDismissReplyRetry: "사유 답글 다시 보내기",
  inflowDescription:
    "Chat 대화를 맥락별로 묶어 보여드려요. 해야 할 행동이 있는 대화만 일감으로 정리해요.",
  inflowHomeEyebrow: "새로 들어온 업무",
  inflowHomeTitle: "새로운 업무 요청을 정리했어요",
  inflowHomeDescription:
    "Google Chat에서 AI가 찾은 업무 후보예요. 일감으로 등록할지 확인하고 담당자와 마감일을 정해 주세요.",
  inflowHomeViews: "업무 요청 보기",
  inflowHomeListView: "목록",
  inflowHomeCalendarView: "받은 날짜",
  inflowHomeCalendarHint: "받은 날짜를 선택하면 업무 요청을 볼 수 있어요.",
  inflowHomeCalendarScope:
    "아직 등록하지 않은 업무 후보를 받은 날짜 기준으로 보여줘요.",
  inflowExistingCalendarScope:
    "등록된 일감에 새로 온 답글을 받은 날짜 기준으로 보여줘요.",
  inflowHomeRequestCount: (count: number) => `업무 요청 ${count}건`,
  inflowHomeCalendarCount: (count: number) => `${count}건`,
  inflowHomeCalendarDate: (label: string, count: number) =>
    `${label}, 업무 요청 ${count}건`,
  inflowHomeDateEmpty: "이 날짜에 받은 업무 요청이 없어요",
  inflowHomeDateEmptyHelp:
    "표시가 있는 날짜를 선택하거나 목록에서 전체 요청을 확인해 보세요.",
  inflowHomeDatePending: "받은 날짜 확인 필요",
  inflowHomeJustNow: "방금",
  inflowHomeCloseDetail: "상세 닫기",
  inflowHomeScrollHint: "목록 안에서 스크롤해 더 볼 수 있어요.",
  inflowHomeReceivedOn: (label: string) => `${label} 받은 요청`,
  inflowHomeQueueTitle: "확인할 요청",
  inflowHomeWorkOverview: "지민의 요청 정리 현황",
  inflowHomeWorkCounts: {
    review: (count: number) => `배정안 확인 ${count}건`,
    working: (count: number) => `정리 중 ${count}건`,
    queued: (count: number) => `정리 대기 ${count}건`,
    attention: (count: number) => `조치 필요 ${count}건`,
  },
  inflowHomeWorkCue: {
    review: "배정안 보기",
    working: "지민이 정리 중",
    refreshing: "지민이 새 답글 정리 중",
    queued: "정리 대기",
    failed: "정리 실패 · 이유 확인",
    stale: "새 답글 미반영 · 내용 확인",
    attention: "내용 확인 필요",
    followUp: "새 답글 보기",
  },
  inflowHomePlanMissing: {
    assignee: "담당자 미정",
    deadline: "마감 미정",
    both: "담당자·마감 미정",
  },
  inflowHomeSelectedLabel: "선택한 업무",
  inflowHomeSelectedRequest: (senderName: string) =>
    senderName ? `${senderName}님의 요청` : "보낸 사람을 확인하고 있어요",
  inflowHomeOpen: (count: number) => `업무 요청 ${count}건 확인하기`,
  inflowHomeCollapse: "업무 요청 간단히 보기",
  inflowHomeShowAll: (count: number) => `업무 요청 ${count}건 모두 보기`,
  inflowHomeShowLess: "최근 5건만 보기",
  inflowConnectAccount: "회사 Google 계정 연결",
  inflowConnectAnotherAccount: "다른 회사 계정 연결",
  inflowConnectDescription:
    "개인 일정 계정과 별도로, 이 프로젝트의 Chat 공간을 볼 회사 계정을 연결해요.",
  inflowAccountLabel: "회사 계정",
  inflowSpaceLabel: "확인할 Chat 공간",
  inflowChooseAccount: "계정을 선택해 주세요",
  inflowChooseSpace: "Chat 공간을 선택해 주세요",
  inflowAddSource: "공간 연결하기",
  inflowAckLabel: "가져온 메시지에 👀 표시 남기기",
  inflowImportHistoryLabel: "최근 7일 대화도 함께 가져오기",
  inflowRefresh: "새 메시지 확인",
  inflowRemoveSource: "공간 연결 해제",
  inflowEmpty: "지금 검토할 업무 대화가 없어요.",
  inflowPendingTitle: "검토할 대화",
  inflowRecentTitle: "최근 정리한 대화",
  inflowRecentHomeEyebrow: "최근 처리 결과",
  inflowRecentHomeTitle: "Chat에도 처리 결과를 남기고 있어요",
  inflowRecentHomeDescription:
    "일감 등록과 원문 표시, 마감일 답글 상태를 함께 확인할 수 있어요.",
  inflowNoSource: "아직 확인할 Chat 공간을 연결하지 않았어요.",
  inflowPromote: "일감으로 등록하기",
  inflowRegister: "등록하기",
  inflowPromoteAndNotify: "일감으로 등록하고 알리기",
  inflowPromoting: "등록하는 중",
  inflowDismiss: "업무 아님",
  inflowAnalyzing: "대화 맥락을 읽고 업무 내용을 정리하고 있어요.",
  inflowWorkStages: ["내용 파악", "배정안 검토", "등록·반영"],
  inflowWorkPreparing: "지민이 요청을 정리하고 있어요",
  inflowWorkQueued: "요청을 정리할 차례를 기다려요",
  inflowWorkReady: "배정안을 확인해 주세요",
  inflowAnalysisHelp:
    "업무 내용을 정리하지 못했어요. 아래에서 다시 정리해 주세요.",
  inflowAnalysisRetry: "다시 정리하기",
  inflowAnalysisSummary: "AI가 정리한 요청",
  inflowPromotionNotReady:
    "최신 대화 정리가 끝난 뒤 일감으로 등록할 수 있어요. 잠시 후 다시 확인해 주세요.",
  inflowPromotionNotActionable:
    "현재 대화는 새 일감으로 분류되지 않았어요. 다시 정리하거나 업무 아님으로 닫아 주세요.",
  inflowPromotionContextMissing:
    "최신 분석 정보를 확인하지 못했어요. 대화를 다시 정리한 뒤 등록해 주세요.",
  inflowPromotionStale:
    "새 답글이 아직 정리에 반영되지 않았어요. 최신 내용으로 다시 정리해 주세요.",
  inflowEvidenceSummary: (count: number) => `분석에 참고한 원문 ${count}개`,
  inflowEvidenceDescription:
    "AI가 업무를 정리할 때 참고한 원문이에요. 할 일 내용에는 원문 전체를 자동으로 넣지 않아요.",
  inflowEvidenceUntitled: (externalId: string) => `참고 문서 ${externalId}`,
  inflowEvidenceOpen: "원문 열기",
  inflowEvidenceUnavailable: "원문이 없어요. ‘원문 열기’로 확인해 주세요.",
  inflowNewRepliesTitle: (count: number) =>
    `배정하는 동안 새 답글 ${count}개가 추가됐어요`,
  inflowNewRepliesDescription:
    "작성 중인 내용은 그대로 유지했어요. 새 답글을 확인하거나 다시 정리할 수 있어요.",
  inflowNewRepliesRefreshing:
    "작성 중인 내용은 유지한 채 새 답글을 다시 정리하고 있어요.",
  inflowNewRepliesStale:
    "새 답글을 다시 정리하지 못했어요. 작성 중인 내용은 유지했어요.",
  inflowNewRepliesOpen: "새 답글 확인",
  inflowNewRepliesApply: "새 답글 다시 정리",
  inflowNewRepliesKeepDraft: "현재 내용으로 계속",
  inflowTaskTitleLabel: "정리된 할 일",
  inflowTaskTitleHint: "대화에서 해야 할 행동이나 완료 결과를 확인해 주세요.",
  inflowTaskNotesLabel: "정리된 업무 내용",
  inflowItsmSyncLabel: "ITSM 마감일과 완료 상태도 함께 반영하기",
  inflowItsmIssueLabel: "함께 반영할 ITSM 티켓",
  inflowItsmChoose: "티켓을 선택해 주세요",
  inflowItsmChooseHelp:
    "연결할 티켓을 하나 선택하거나 ITSM 함께 반영하기를 꺼 주세요.",
  inflowItsmSyncHelp:
    "선택한 티켓의 마감일도 바꿔요. 시간은 이 앱에서 관리해요. 같은 티켓에 연결된 일감을 모두 완료하면 ITSM도 완료로 바꿔요. 처음 기한 없이 등록하면 기존 ITSM 마감일은 유지해요.",
  inflowTaskNotesHint:
    "이 내용으로 일감을 저장하고 Chat에도 공유해요. 비공개 메모와 계정 정보는 넣지 마세요.",
  inflowAssignmentPreviewTitle: "Chat 전송 내용 미리보기",
  inflowAssignmentPreviewHint:
    "원문 답글과 연결된 배정 알림에 보낼 내용이에요. 수정하면 바로 바뀌고, 등록할 때 함께 저장해요. 멘션은 알림 연결 설정에 따라 추가돼요.",
  inflowAssignmentPreviewTruncated:
    "내용이 길어 Chat에는 아래에 보이는 부분만 보내요. 전체 내용은 할 일에 저장해요. 더 짧게 정리하면 모두 보낼 수 있어요.",
  inflowAssigneeLabel: "담당자",
  inflowNoAssignee: "담당자 없이 등록",
  inflowDueAtLabel: "마감일",
  inflowRegistrationSummary: "등록할 내용",
  inflowInlineAssignment: "담당자와 마감 정하기",
  inflowAiAssignment: "AI 배정안",
  inflowAiAssignmentHint:
    "제안한 값과 근거를 확인하고, 필요한 부분을 수정한 뒤 승인해 주세요.",
  inflowAiAssignmentEdited: "직접 수정함",
  inflowAiOriginalValue: (value: string) => `AI 제안: ${value}`,
  inflowAiChatBasis: "Chat 원문",
  inflowAiItsmBasis: (id: string) => `ITSM #${id}`,
  inflowAiNoAssigneeBasis: "원문에서 담당자가 확인되지 않았어요.",
  inflowAiNoDeadlineBasis:
    "원문에서 마감 날짜와 시간을 모두 확인하지 못했어요.",
  inflowAiDateOnlyBasis:
    "원문에는 날짜만 있어요. 마감 날짜와 시간을 직접 선택해 주세요.",
  inflowAiNoPriorityBasis:
    "요청 내용을 분석한 제안이에요. 확인된 원문 인용은 없어요.",
  inflowAiLegacyBasis: "기존 분석의 제안이에요. 저장된 원문 근거는 없어요.",
  inflowApproveAssignment: "승인하고 배정하기",
  inflowApproveRegistration: "승인하고 등록하기",
  inflowAiAssignmentDetails: "제목·설명 수정",
  inflowAssignmentDetails: "제목·설명·우선순위 수정",
  inflowAssignmentNotify: (name: string) => `Chat에서 ${name}님에게 알려요.`,
  inflowAssignmentNoNotify: "담당자에게 별도 Chat 알림을 보내지 않아요.",
  inflowAssignmentOriginalReply: (source: string) =>
    `원문 대화 ‘${source}’에도 등록 결과를 남겨요.`,
  inflowAssignmentItsm: (id: string) => `ITSM #${id}에도 결과를 남겨요.`,
  inflowAssignmentNoItsm: "ITSM에는 남기지 않아요.",
  inflowRegistrationSaved: "일감을 등록했어요.",
  inflowSummaryNoAssignee: "미지정",
  inflowSummaryNoDeadline: "기한 없음",
  inflowSummaryChooseDeadline: "선택 필요",
  inflowSummaryChatLabel: "Chat 배정 알림",
  inflowSummaryChatScheduled: "전송 예정",
  inflowSummaryChatOff: "보내지 않아요",
  inflowDueAtProblem: "마감일을 선택하거나 ‘기한 없이 등록’을 선택해 주세요.",
  inflowWithoutDeadline: "기한 없이 등록",
  inflowPriorityLabel: "우선순위",
  inflowPriorityLevels: ["낮음", "보통", "중요", "가장 먼저"] as const,
  inflowSenderPending: "보낸 사람 확인 중",
  inflowAssigneeWillBeNotified: (name: string) =>
    `등록하면 ${name}님을 Google Chat에서 멘션해 알려드려요.`,
  inflowAssigneeNotificationOff:
    "별도의 담당자 배정 알림은 보내지 않아요. 프로젝트 설정에서 일감 알림 연결을 켜 주세요. 원문 대화에는 등록 결과를 남겨요.",
  inflowPromoted: "일감으로 등록했어요",
  inflowDismissed: "업무 아님으로 정리했어요",
  inflowCompletionSent: "✅ 원문 표시와 마감일 답글을 남겼어요.",
  inflowCompletionPending: "Chat에 처리 결과를 남기고 있어요.",
  inflowCompletionRetrying:
    "일감은 저장됐어요. 아래 Chat 반영 상태를 확인해 주세요.",
  inflowCompletionRetry: "Chat에 다시 반영하기",
  inflowReactionDone: "✅ 표시 완료",
  inflowReplyDone: "마감일 답글 완료",
  inflowSourceProblem:
    "Chat 공간을 연결하지 못했어요. 회사 계정과 공간을 다시 확인해 주세요.",
  inflowLoadProblem:
    "들어오는 업무를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.",
  inflowReconnectProblem:
    "회사 Google 계정 연결이 만료됐어요. 계정을 다시 연결한 뒤 새 메시지를 확인해 주세요.",
  inflowReconnectTitle: "회사 Google 계정을 다시 연결해 주세요",
  inflowReconnectAction: "회사 계정 다시 연결하기",
  inflowSyncProblem:
    "새 메시지를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.",
  inflowHistoryOpen: "펼쳐보기",
  inflowHistoryClose: "접기",
  inflowFollowUpTitle: "기존 일감에 새 답장이 왔어요",
  inflowFollowUpDescription:
    "새 일감을 만들 필요 없이, 연결된 일감에서 새 내용을 확인하면 돼요.",
  inflowFollowUpOpenTask: "기존 일감 열기",
  inflowFollowUpDone: "확인 완료",
  inflowDecisionProblem:
    "이 항목을 처리하지 못했어요. 최신 내용을 불러온 뒤 다시 시도해 주세요.",
  titleRequired: "프로젝트 이름을 적어 주세요.",
  projectSaveNotice:
    "프로젝트를 저장하지 못했어요. 입력한 내용을 확인한 뒤 다시 시도해 주세요.",
  taskSaveNotice: "일을 추가하지 못했어요. 잠시 후 다시 시도해 주세요.",
  connectionsInputTitle: "업무 자료 가져오기",
  connectionsInputDescription:
    "연결한 서비스의 자료를 읽어 업무 내용을 더 정확히 정리해요.",
  connectionsOutputTitle: "프로젝트 알림 보내기",
  connectionsOutputDescription:
    "프로젝트와 일의 변화를 연결한 서비스로 보내요.",
  itsmTitle: "ITSM 원문 확인",
  itsmDescription:
    "이 프로젝트에 들어온 대화에 ITSM 링크가 있으면 원문을 읽어 업무 내용을 정리해요.",
  itsmAvailableDescription:
    "자동 확인을 켜면 이 프로젝트에 들어오는 ITSM 이슈 링크부터 원문을 확인해요.",
  itsmConnectedDescription:
    "이 프로젝트에 새로 들어온 ITSM 이슈 링크의 원문을 확인하고 있어요.",
  itsmDiscoveringDescription:
    "새 대화에 ITSM 링크가 들어오면 연결할 프로젝트 이름을 먼저 확인해 드려요.",
  itsmConfirmationDescription:
    "찾은 프로젝트 이름을 확인하면 해당 프로젝트의 원문만 읽기 시작해요.",
  itsmNeedsSetupTitle: "ITSM 연결 준비가 필요해요. 서버 설정을 확인해 주세요.",
  itsmNeedsSetupDescription:
    "서버에서 연결을 준비한 뒤 상태를 다시 확인해 주세요.",
  itsmConnect: "자동 확인 켜기",
  itsmConnecting: "자동 확인을 켜는 중",
  itsmConnected: "연결됨",
  itsmDiscovering: "링크 기다리는 중",
  itsmDiscoveringHelp:
    "자동 확인을 켰어요. 새 ITSM 링크가 들어오면 프로젝트 이름을 알려드릴게요.",
  itsmConfirmationRequired: "확인 필요",
  itsmCandidateTitle: (projectName: string) =>
    `‘${projectName}’ 프로젝트를 찾았어요`,
  itsmCandidateDescription:
    "이 프로젝트가 맞는지 확인해 주세요. 확인 전에는 이슈 원문을 업무 정리에 사용하지 않아요.",
  itsmConfirm: "이 프로젝트로 연결하기",
  itsmConfirming: "프로젝트를 연결하는 중",
  itsmReload: "연결 상태 확인하기",
  itsmReloading: "확인하는 중",
  itsmDisconnect: "연결 해제",
  itsmDisconnecting: "연결 해제하는 중",
  itsmDisconnectConfirm:
    "연결을 해제하면 새 대화의 ITSM 링크를 원문으로 확인하지 않아요. 이미 정리한 일은 그대로 남아요.",
  itsmKeep: "계속 연결하기",
  itsmDisconnectAction: "연결 해제하기",
  itsmLoading: "ITSM 연결 상태를 확인하고 있어요.",
  itsmLoadProblem:
    "ITSM 연결 상태를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.",
  itsmConnectProblem: "ITSM을 연결하지 못했어요. 잠시 후 다시 시도해 주세요.",
  itsmConfirmProblem:
    "ITSM 프로젝트를 확인하지 못했어요. 최신 상태를 확인한 뒤 다시 시도해 주세요.",
  itsmDisconnectProblem:
    "ITSM 연결을 해제하지 못했어요. 최신 상태를 확인한 뒤 다시 시도해 주세요.",
  itsmConnectedNotice: "이 프로젝트의 ITSM 원문 자동 확인을 켰어요.",
  itsmConfirmedNotice: "확인한 ITSM 프로젝트의 원문을 읽기 시작했어요.",
  itsmDisconnectedNotice: "이 프로젝트의 ITSM 연결을 해제했어요.",
  webhookTitle: "연결된 웹훅",
  webhookDescription:
    "프로젝트와 일의 변화를 Google Chat 또는 Discord로 보내요.",
  webhookAdd: "웹훅 연결",
  webhookProviderLabel: "보낼 곳",
  webhookProvider: (provider: string) => {
    switch (provider) {
      case "google_chat":
        return "Google Chat";
      case "discord":
        return "Discord";
      default:
        return "기존 웹훅";
    }
  },
  webhookUrlLabel: "받을 주소",
  webhookUrlHint: (provider: string) =>
    provider === "discord"
      ? "https://discord.com/api/webhooks/…"
      : "https://chat.googleapis.com/v1/spaces/…/messages",
  webhookSecretDescription:
    "주소는 서버에서 암호화해 보관하며 저장한 뒤에는 다시 보여주지 않아요.",
  webhookMentionDirectoryLabel: "멘션할 사람 (JSON)",
  webhookMentionDirectoryPlaceholder:
    '{\n  "users": {\n    "홍길동": "users/123456789012345678901"\n  }\n}',
  webhookMentionDirectoryDescription:
    "이름과 Google Chat 사용자 ID를 등록해요. 메시지에 @이름 또는 @{이름}을 쓰면 해당 사용자를 멘션해요.",
  webhookMentionDirectoryProblem:
    "입력한 JSON 형식이나 users/숫자 값이 올바르지 않아요. 내용을 고친 뒤 다시 저장해 주세요.",
  webhookMentionDirectoryCount: (count: number) =>
    count > 0 ? `멘션할 사람 ${count}명` : "멘션할 사람 없음",
  webhookSecretStored: "웹훅 주소를 안전하게 보관 중",
  webhookEventsLabel: "보낼 변화",
  webhookAuthorizationLabel: "인증 헤더 (선택)",
  webhookAuthorizationHint: "예: Bearer …",
  webhookAuthorizationDescription:
    "서버에서 암호화해 보관하며 저장한 값은 다시 화면에 보여주지 않아요.",
  webhookAuthenticationStored: "인증값을 안전하게 보관 중",
  webhookStatusActive: "변화 전송 중",
  webhookStatusPaused: "변화 전송 멈춤",
  webhookMoreActions: "웹훅 관리 메뉴",
  webhookEnabledLabel: "프로젝트 변화 자동 전송",
  webhookEdit: "설정 바꾸기",
  webhookEditTitle: "웹훅 설정 바꾸기",
  webhookEditDescription:
    "보낼 변화와 연결 상태를 바꾸거나 새 웹훅 주소로 교체할 수 있어요.",
  webhookDestinationModeLabel: "웹훅 주소",
  webhookDestinationKeep: "저장한 주소 그대로 사용하기",
  webhookDestinationReplace: "새 주소로 바꾸기",
  webhookPause: "전송 멈추기",
  webhookPausing: "전송 멈추는 중",
  webhookResume: "전송 다시 시작하기",
  webhookResuming: "전송 다시 시작하는 중",
  webhookUpdated: "웹훅 설정을 바꿨어요.",
  webhookUpdateProblem:
    "웹훅 설정을 바꾸지 못했어요. 최신 내용을 불러온 뒤 다시 시도해 주세요.",
  webhookAuthorizationModeLabel: "저장된 인증값",
  webhookAuthorizationKeep: "그대로 사용하기",
  webhookAuthorizationNone: "인증값 없이 보내기",
  webhookAuthorizationReplace: "새 값으로 바꾸기",
  webhookAuthorizationRemove: "저장된 값 지우기",
  webhookAuthorizationNewLabel: "새 인증 헤더",
  webhookAuthorizationRequired: "새 인증 헤더를 입력해 주세요.",
  webhookStopEditing: "수정 그만두기",
  webhookSaveChanges: "변경 내용 저장하기",
  webhookSave: "웹훅 저장하기",
  webhookRequired: "웹훅 주소와 하나 이상의 변화를 선택해 주세요.",
  webhookSaved: "웹훅을 연결했어요.",
  webhookSaveProblem:
    "웹훅을 연결하지 못했어요. 주소와 선택 항목을 확인해 주세요.",
  webhookLoading: "웹훅 연결을 확인하고 있어요.",
  webhookLoadProblem:
    "웹훅 연결과 전송 기록을 불러오지 못했어요. 다시 시도해 주세요.",
  webhookEmpty: "아직 연결한 웹훅이 없어요.",
  webhookTest: "시험 전송",
  webhookTesting: "시험 전송 중",
  webhookTestQueued:
    "시험 전송을 시작했어요. 아래 전송 기록에서 결과를 확인해 주세요.",
  webhookTestProblem:
    "시험 전송을 시작하지 못했어요. 연결 상태를 확인해 주세요.",
  webhookDelete: "연결 해제",
  webhookDeleteConfirm:
    "이 주소로는 더 이상 프로젝트 변화를 보내지 않아요. 연결을 해제할까요?",
  webhookKeep: "계속 연결하기",
  webhookDeleteAction: "연결 해제하기",
  webhookDeleting: "연결 해제하는 중",
  webhookDeleted: "웹훅 연결을 해제했어요.",
  webhookDeleteProblem:
    "웹훅 연결을 해제하지 못했어요. 새로고침한 뒤 다시 시도해 주세요.",
  webhookHistoryTitle: "최근 전송",
  webhookEvent: (event: string) => {
    switch (event) {
      case "project.updated":
        return "프로젝트 변경";
      case "project.deleted":
        return "프로젝트 삭제";
      case "task.created":
        return "일 추가";
      case "task.updated":
        return "일 변경";
      case "task.completed":
        return "일 완료";
      case "task.deadline_followup":
        return "마감 진행 확인";
      case "task.restored":
        return "일 복구";
      case "task.deleted":
        return "일 삭제";
      case "webhook.test":
        return "시험 전송";
      case "chat.message":
        return "비서 메시지";
      default:
        return "프로젝트 변화";
    }
  },
  webhookDeliveryStatus: (status: string) => {
    switch (status) {
      case "delivered":
        return "전송 완료";
      case "skipped":
        return "상태가 바뀌어 보내지 않음";
      case DELIVERY_NOT_SENT:
        return "전송 실패 · 연결 확인";
      case "retry_wait":
        return "다시 시도 예정";
      case "sending":
        return "전송 중";
      default:
        return "전송 대기";
    }
  },
  webhookDeliveryMeta: (attemptCount: number, responseCode?: number) =>
    responseCode
      ? `응답 ${responseCode} · ${attemptCount}회 시도`
      : `${attemptCount}회 시도`,
  webhookRetry: "다시 보내기",
  webhookRetrying: "다시 보내는 중",
  webhookRetryQueued:
    "다시 보내기 시작했어요. 전송 기록에서 결과를 확인해 주세요.",
  webhookRetryProblem:
    "다시 보내지 못했어요. 웹훅 설정과 최신 전송 상태를 확인해 주세요.",
} as const;
