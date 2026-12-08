export const completionReviewCopy = {
  tab: "완료 보고",
  title: "완료 확인 대기",
  help: "담당자의 완료 보고를 확인해 주세요. 확인한 뒤 CS·Redmine을 완료 처리해요.",
  note: "담당자의 완료 메모",
  noNote: "완료 메모를 남기지 않았어요.",
  task: "현재 일감 내용",
  changed:
    "완료 보고 이후 일감이 바뀌었어요. 현재 내용을 확인한 뒤 결정해 주세요.",
  newer: "확인하는 동안 내용이 바뀌었어요. 최신 내용을 다시 확인해 주세요.",
  readLatest: "새 내용 확인",
  approve: "완료 확인",
  reject: "재작업 요청",
  reason: "재작업 요청 사유",
  reasonHelp: "담당자에게 전달할 내용을 적어 주세요.",
  processing: "반영하고 있어요",
  failed: "완료 확인 목록을 불러오지 못했어요. 다시 불러와 주세요.",
  saveNotice:
    "결정을 저장하지 못했어요. 입력한 내용을 확인하고 다시 시도해 주세요.",
  conflict:
    "일감이나 완료 보고가 바뀌었어요. 새로 불러온 내용을 확인한 뒤 다시 결정해 주세요.",
  blocked:
    "완료를 반영하지 못했어요. 일감과 진행 중인 하위 일감을 확인한 뒤 다시 시도해 주세요.",
  retry: "다시 불러오기",
  more: "이전 완료 보고 더 보기",
  expand: "전체 확인하기",
  collapse: "간략히 보기",
  approved: "완료를 확인했어요. CS·Redmine 반영을 진행해요.",
  rejected: "재작업을 요청했어요. 일감은 열린 상태로 유지해요.",
  loading: "완료 보고를 불러오고 있어요.",
  empty: "확인할 완료 보고가 없어요.",
  select: (title: string) => `${title} 완료 보고 선택`,
  /** Selects the reports on screen (three until the list is expanded), never hidden ones. */
  selectVisible: (count: number) => `함께 확인할 ${count}건 선택`,
  selectionCount: (count: number) => `${count}건 선택`,
  clearSelection: "취소",
  confirmSelected: (count: number) => `${count}건 완료 확인`,
  confirming: (done: number, total: number) =>
    `완료 확인 중 · ${done}/${total}`,
  batchResult: (approved: number, remaining: number) =>
    remaining
      ? `${approved}건을 확인했어요. 처리하지 못한 ${remaining}건은 목록에서 확인한 뒤 다시 시도해 주세요.`
      : `${approved}건의 완료를 확인했어요. CS·Redmine 반영을 진행해요.`,
  needsIndividualReview:
    "보고 이후 바뀐 일감은 내용을 열어 따로 확인해 주세요.",
  selectionChanged:
    "선택한 일감이 바뀌었어요. 최신 내용을 확인한 뒤 다시 선택해 주세요.",
};
