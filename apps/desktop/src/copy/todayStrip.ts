export const todayStripCopy = {
  title: "오늘",
  empty: "오늘 남은 일정이 없어요",
  now: "진행 중",
  more: (count: number) => `외 ${count}개`,
  full: "일정 전체",
  entry: (time: string, title: string, live: boolean) =>
    live ? `${title}, 지금 진행 중, ${time}까지` : `${title}, ${time} 시작`,
};
