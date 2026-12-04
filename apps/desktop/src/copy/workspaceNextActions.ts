export const workspaceNextActionCopy = {
  inflowReasons: {
    overdue: "요청 마감이 지났어요",
    today: "오늘까지 요청받은 일이에요",
    tomorrow: "내일까지 요청받은 일이에요",
    critical: "AI가 ‘가장 먼저’로 분류했어요",
  },
  openAssignment: "배정안 보기",
  projectReasons: {
    overdue: "마감이 지난 일감이에요",
    today: "오늘 마감하는 일감이에요",
    waiting: "다음 진행을 기다리는 일감이에요",
    critical: "‘가장 먼저’로 지정한 일감이에요",
  },
  openTask: "일감 확인",
  conflict: "일정이 겹쳐요",
  openConflict: "겹친 일정 확인",
  reviewMeetingActions: (count: number) =>
    `회의에서 할 일 ${count}개를 정리했어요`,
  openMeetingActions: "할 일 검토",
  recovery: (count: number) => `다시 확인할 반영 실패 ${count}건`,
  recoveryDetail: "제목과 실패 이유를 보고 필요한 것만 다시 시도해요.",
  openRecovery: "반영 실패 확인",
  chatgpt: "비서에게 요청하려면 ChatGPT 연결이 필요해요",
  openChatgpt: "ChatGPT 연결 확인",
  calendarReconnect: "Google 캘린더를 다시 연결해야 해요",
  calendar: "Google 일정을 최신 상태로 가져오지 못했어요",
  openCalendar: "캘린더 연결 확인",
  starterLabel: "지금 물어볼 만한 일",
  starterInflow: "이 요청에서 확인할 점 정리",
  starterDeadline: "마감이 가까운 일의 진행 상황 정리",
  starterInflowPrompt: (project: string, title: string) =>
    `${project ? `‘${project}’ 프로젝트의 ` : ""}새 업무 요청 ‘${title}’에서 지금 확인할 것과 배정 전에 빠진 정보를 정리해 줘. 조회만 하고 배정하거나 전송하지 마.`,
  starterDeadlinePrompt: (title: string) =>
    `일감 ‘${title}’의 기한과 현재 상태를 확인하고 다음에 할 일을 제안해 줘. 조회만 하고 일감을 바꾸거나 전송하지 마.`,
};
