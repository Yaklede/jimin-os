import type { AssistantCardKind } from "../assistantBrief";

// Same scale and words as the request plan and the task list.
const priority = ["낮음", "보통", "중요", "가장 먼저"];

export const assistantBriefCopy = {
  label: "지민의 업무 브리핑",
  who: "지민",
  briefAt: (time: string) => `${time} 브리핑`,
  greeting: (hour: number) =>
    hour < 12
      ? "좋은 아침이에요."
      : hour < 18
        ? "좋은 오후예요."
        : "오늘도 수고했어요.",
  /** Returned as segments so counts can be emphasized without HTML strings. */
  summary(
    counts: Record<AssistantCardKind, number>,
    newCount: number,
    completion: number,
  ): { text: string; strong?: boolean }[] {
    const parts: { text: string; strong?: boolean }[] = [];
    const ready: [number, string][] = [
      [counts.urgent, `급한 버그 ${counts.urgent}건`],
      [counts.ready, `바로 승인할 요청 ${counts.ready}건`],
      [counts.owner, `담당자만 정하면 되는 요청 ${counts.owner}건`],
    ];
    const chosen = ready.filter(([n]) => n > 0);
    // "새 요청 21건 중 21건은…" reads oddly when every request needs a look.
    if (newCount && !chosen.length && counts.judgment === newCount) {
      parts.push(
        { text: "새 요청 " },
        { text: `${newCount}건`, strong: true },
        { text: " 모두 원문을 함께 보고 정해야 해요." },
      );
    } else {
      if (newCount) parts.push({ text: `새 요청 ${newCount}건 중 ` });
      chosen.forEach(([, label], i) => {
        parts.push({ text: label, strong: true });
        parts.push({
          text: i === chosen.length - 1 ? "은 배정안까지 준비해뒀어요." : ", ",
        });
      });
      if (counts.judgment) {
        parts.push({ text: chosen.length ? " " : "" });
        parts.push({ text: `${counts.judgment}건`, strong: true });
        parts.push({ text: "은 원문을 함께 보고 정해야 해요." });
      } else if (newCount && !chosen.length) {
        parts.push({ text: "지금 급한 건 없어요." });
      }
    }
    if (completion) {
      if (parts.length) parts.push({ text: " " });
      parts.push({ text: `완료 보고 ${completion}건`, strong: true });
      parts.push({ text: "은 확인만 하면 끝나요." });
    }
    if (!parts.length)
      parts.push({
        text: "지금 처리할 일은 없어요. 새 요청이 오면 먼저 알려드릴게요.",
      });
    return parts;
  },
  fold: {
    title: "지민 브리핑",
    todo: (n: number) => (n ? `처리할 것 ${n}건` : "처리할 것 없음"),
    /** Failed writes, lost connections and overdue tasks: problems, not requests to review. */
    attention: (n: number) => `문제 ${n}`,
    open: "브리핑 펼치기",
    close: "접기",
  },
  section: "지금 처리할 것",
  list: {
    hide: "목록 접기",
    show: "목록 펼치기",
  },
  sectionCount: (n: number) => (n ? `${n}건` : "없음"),
  kind: {
    urgent: "급한 버그",
    ready: "바로 승인 가능",
    owner: "담당자 선택 필요",
    judgment: "판단 필요",
  } satisfies Record<AssistantCardKind, string>,
  say: {
    urgent: (ready: boolean) =>
      ready
        ? "운영 영향이 확인된 요청이에요. 배정안 그대로 바로 넘길 수 있어요."
        : "운영 영향이 확인된 요청이에요. 담당자만 정하면 바로 배정할게요.",
    ready:
      "원문에 담당자·우선순위·마감 근거가 모두 있어요. 그대로 배정안을 만들었어요.",
    owner: "원문에 담당자가 없어요. 누구에게 맡길지만 골라 주세요.",
    judgment: (fields: string) =>
      `${fields} 근거를 원문에서 찾지 못했어요. 열어서 함께 정해요.`,
    /** The source names a deadline day but no time, so the plan leaves the time open. */
    dateOnly: "마감은 원문에 날짜만 있어요. 시간만 정하면 배정할 수 있어요.",
    judgmentDateOnly: (fields: string) =>
      `${fields} 근거를 원문에서 찾지 못했고, 마감은 날짜만 있어요. 열어서 함께 정해요.`,
  },
  field: { assignee: "담당자", priority: "우선순위", deadline: "마감" },
  choose: "선택 필요",
  /** A phone row has no field labels, so a missing value names its field. */
  missing: { assignee: "담당자 미정", deadline: "마감 미정" },
  noDeadline: "마감 없음",
  dateOnly: (day?: string) => (day ? `${day} · 시간 미정` : "시간 선택 필요"),
  ai: "AI",
  aiHint: "원문에서 근거를 찾지 못해 지민이 제안한 값이에요",
  priority: (value: number | null | undefined) =>
    typeof value === "number" ? (priority[value] ?? "선택 필요") : "선택 필요",
  pick: "담당자 선택",
  approve: "승인하고 배정하기",
  /** The phone row has room for the verb only; the full action stays in its accessible name. */
  approveShort: "승인",
  assignShort: (name: string) => `${name}님 배정`,
  assignTo: (name: string) => `${name}님에게 배정하기`,
  chooseFirst: "담당자를 골라 주세요",
  review: "열어서 정하기",
  evidence: "원문·근거 보기",
  holding: (name?: string) =>
    name
      ? `잠시 뒤 ${name}님에게 배정해요 · 되돌릴 수 있어요`
      : "잠시 뒤 배정해요 · 되돌릴 수 있어요",
  working: (name: string | undefined, notify: boolean) =>
    name
      ? notify
        ? `${name}님에게 배정하고 알리고 있어요`
        : `${name}님에게 배정하고 있어요`
      : "배정하고 있어요",
  /** Before approval: every place the approval writes to, in one line. */
  writes: (parts: readonly string[]) => `승인하면 ${parts.join(" · ")}`,
  writeNotify: (name: string) => `${name}님에게 Chat 알림`,
  writeNoNotify: "Chat 알림 없음",
  writeReply: "원문 대화에 답글",
  writeItsm: (id: string) => `ITSM #${id} 반영`,
  failed: "배정하지 못했어요. 원문에서 다시 확인해 주세요.",
  completionTitle: (count: string) => `완료 보고 ${count}건이 기다리고 있어요`,
  completionSay:
    "담당자가 결과를 남겼어요. 확인하면 CS·Redmine에 완료 처리할게요.",
  completionOpen: "보고 확인하기",
  quiet: (count: number) =>
    `나머지 요청 ${count}건은 전체 요청에서 볼 수 있어요.`,
  allDone: "지금 처리할 건 모두 끝났어요.",
  openAll: "전체 요청 보기",
  sender: (name: string | null, time?: string) =>
    [name, time].filter(Boolean).join(" · "),
  chips: {
    today: (n: number) => `오늘 할 일 ${n}`,
    schedule: "일정",
    scheduled: "예약 업무",
    completion: "완료 보고",
  },
  canvasClose: "업무 패널 닫기",
  canvasTitles: {
    request: "요청 검토",
    requests: "요청함",
    today: "오늘 할 일",
    schedule: "일정",
    mail: "들어온 메일",
    reports: "이번 주 운영 리포트",
    decisions: "결정할 일",
  },
  chat: {
    title: "지민과 대화",
    history: "지난 대화",
    close: "대화 닫고 브리핑 보기",
  },
  /** The desk's one line above the day: counts only, each a word the request list also uses. */
  desk: {
    label: "오늘 요약",
    urgent: (n: number) => `급한 버그 ${n}건`,
    ready: (n: number) => `승인 가능 ${n}건`,
    views: "업무 보기",
    /** The desk's main switch: which work fills the surface. */
    focusRequests: "요청함",
    focusTasks: "할 일",
    taskInProgress: (n: number) => `진행 중 ${n}개`,
  },
  canvasLabel: "업무 상세",
};
