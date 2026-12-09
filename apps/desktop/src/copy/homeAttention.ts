export const homeAttentionCopy = {
  label: "놓치면 안 되는 일",
  /** The folded button on the AI desk: the count is of kinds, each listed when it opens. */
  foldedLabel: "확인 필요",
  folded: (kinds: number) => `확인 필요 ${kinds}가지`,
  /** Mutes one kind until more of it happens; the hint says when it comes back. */
  mute: (title: string) => `${title} 알림 끄기`,
  muteHint: "새로 생기면 다시 알려드려요",
  deliveryDetail:
    "Redmine·Chat에 반영하지 못했어요. 기록에서 다시 시도할 수 있어요.",
  overdue: (count: number) => `기한 지난 할 일 ${count}개 보기`,
  overdueDetail: (title: string, more: number) =>
    more > 0 ? `${title} 외 ${more}개` : title,
  connection: (names: readonly string[]) => `${names.join("·")} 연결 확인하기`,
  /** Short pill labels under the AI briefing; they repeat the briefing's own words. */
  short: {
    delivery: (count: number) => `반영 실패 ${count}건`,
    connection: (count: number) => `끊긴 연결 ${count}곳`,
    overdue: (count: number) => `기한 지난 할 일 ${count}개`,
  },
  connectionDetail:
    "새 일정이나 메일을 가져오지 못하고 있어요. 설정에서 다시 확인해 주세요.",
};
