export const mobileAssistantHomeCopy = {
  greeting: "무엇을 도와드릴까요?",
  name: "지민",
  inputHint: "지민에게 물어보기",
  shortcuts: "비서 바로가기",
  new: "새 요청",
  today: "오늘 할 일",
  completion: "완료 보고",
  scheduled: "예약 업무",
  fold: "닫기",
  closeMore: "닫기",
  suggestedPlan: "배정안 보기",
  readyExample: "바로 승인 가능",
  judgmentExample: "판단 필요",
  /** A value to pick reads "선택 필요"; a basis or a new reply to read stays "확인 필요". */
  needsField: (field: string, read = false) =>
    `${field} ${read ? "확인" : "선택"} 필요`,
  reviewExample: "요청 검토하기",
  showFullList: "전체 목록 보기",
  backToBrief: "요약만 보기",
  newSummary: (ready: number, decision: number) =>
    `승인 가능 ${ready}건 · 판단 필요 ${decision}건`,
  todaySummary: (count: number) =>
    count ? `오늘 마감인 일이 ${count}건 있어요.` : "오늘 마감인 일이 없어요.",
  newTitle: (count?: number) =>
    typeof count !== "number"
      ? "새 요청"
      : count
        ? `새 요청 ${count}건`
        : "새 요청 없음",
  completionTitle: (count?: string) =>
    count ? `완료 보고 ${count}건` : "완료 보고",
  todayTitle: "오늘 할 일",
  scheduleTitle: "예약 업무",
  reading: "업무를 불러오고 있어요",
  reflecting: "변경을 반영하고 있어요",
  groupLabel: "요청 종류",
  reportLabel: "비서의 업무 보고",
  existingTitle: (count: number) => `기존 일감 소식 ${count}건`,
  uncertainTitle: (count: number) => `확인할 대화 ${count}건`,
  mail: "들어온 메일",
  weekly: "이번 주 운영 리포트",
  decisions: "결정할 일",
  chat: "지민과 대화",
  resumeChat: "대화 이어보기",
  linkedTask: "연결된 일감",
  backToRequest: "요청으로 돌아가기",
  taskLoadError:
    "일감을 불러오지 못했어요. 연결을 확인한 뒤 다시 시도해 주세요.",
  retry: "다시 시도",
  reload: "다시 불러오기",
  readingLinked: "연결된 일감을 불러오고 있어요",
  noAssignee: "담당자 미정",
  editTask: "일감 수정",
  completeTask: "완료하기",
  taskDone: "완료한 일감",
  completing: "완료 상태를 반영하고 있어요",
  loadingTasks: "할 일을 불러오고 있어요",
  savingReview: "완료 보고를 반영하고 있어요",
  urgent: "긴급 오류 확인",
  owner: "담당자 선택 필요",
  action: {
    new: "검토하기",
    today: "보기",
    completion: "확인하기",
    scheduled: "열기",
  },
};
