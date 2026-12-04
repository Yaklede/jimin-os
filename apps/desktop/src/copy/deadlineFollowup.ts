export const deadlineFollowupCopy = {
  title: "진행 확인 초안",
  show: (count: number) => `진행 확인 ${count}건만 보기`,
  field: "보낼 내용",
  send: "배정 대화에 보내기",
  sending: "전송 요청 중…",
  queued: "배정 대화에 전송을 요청했어요.",
  changed: "일감이나 알림 상태가 바뀌어서 새로 보내지 않았어요.",
  expired:
    "일감 상태가 바뀌어서 이 초안은 보내지 않아요. 작성한 내용은 닫기 전까지 남겨둘게요.",
  requestProblem: "전송 요청을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.",
  loadProblem:
    "진행 확인 제안을 불러오지 못했어요. 다시 불러오기를 눌러 주세요.",
  reason: (late: boolean) =>
    late
      ? "마감이 지났고 아직 완료 보고가 없어요."
      : "마감까지 24시간 이내인데 아직 완료 보고가 없어요.",
  destination: (room: string) => `받는 곳: ${room} · 원래 배정 글의 답글`,
  draft: (
    assignees: string,
    title: string,
    when: string,
    late: boolean,
    criterion: string,
  ) =>
    [
      `${assignees
        .split(",")
        .map((name) => name.trim())
        .filter(Boolean)
        .map((name) => name + "님")
        .join(", ")}, ‘${title}’ 진행 상황을 알려주시겠어요?`,
      criterion && `배정할 때 정한 완료 기준: ${criterion}`,
      late
        ? `${when} 마감 건이라, 남은 작업이 있다면 예상 완료 시각도 부탁드려요.`
        : `마감은 ${when}이에요. 일정 조정이 필요하면 함께 알려주세요.`,
    ]
      .filter(Boolean)
      .join("\n"),
};
