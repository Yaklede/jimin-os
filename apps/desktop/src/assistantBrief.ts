import type { ProjectInflowItem } from "./api/googleChat";
import type { homeAssignmentDecision } from "./homeAssignmentDecision";
import { homeInflowByReceivedDate } from "./home-inflow-dates";

type Decision = ReturnType<typeof homeAssignmentDecision>;

/** What the assistant puts in front of the user, in the order it should be handled. */
export type AssistantCardKind = "urgent" | "ready" | "owner" | "judgment";
export type AssistantCard = {
  kind: AssistantCardKind;
  item: ProjectInflowItem;
  decision: Decision;
};

export type AssistantBrief = {
  cards: AssistantCard[];
  /** New requests that need nothing from the user right now. */
  quietCount: number;
  newCount: number;
  counts: Record<AssistantCardKind, number>;
};

const LIMIT: Record<Exclude<AssistantCardKind, "urgent">, number> = {
  ready: 2,
  owner: 1,
  judgment: 1,
};
const MAX_CARDS = 4;

export function buildAssistantBrief(
  newRequests: readonly ProjectInflowItem[],
  urgent: ProjectInflowItem | undefined,
  classify: (item: ProjectInflowItem) => Decision,
): AssistantBrief {
  const ordered = homeInflowByReceivedDate([...newRequests]);
  const buckets: Record<AssistantCardKind, AssistantCard[]> = {
    urgent: [],
    ready: [],
    owner: [],
    judgment: [],
  };
  for (const item of ordered) {
    const decision = classify(item);
    if (urgent && item.id === urgent.id) {
      buckets.urgent.push({ kind: "urgent", item, decision });
      continue;
    }
    if (!decision) continue;
    const kind: AssistantCardKind =
      decision.kind === "ready"
        ? "ready"
        : decision.missing.length === 1 &&
            decision.missing[0] === "assignee" &&
            item.assigneeOptions?.length
          ? "owner"
          : "judgment";
    buckets[kind].push({ kind, item, decision });
  }
  const counts = {
    urgent: buckets.urgent.length,
    ready: buckets.ready.length,
    owner: buckets.owner.length,
    judgment: buckets.judgment.length,
  };
  const cards = [
    ...buckets.urgent.slice(0, 1),
    ...buckets.ready.slice(0, LIMIT.ready),
    ...buckets.owner.slice(0, LIMIT.owner),
    ...buckets.judgment.slice(0, LIMIT.judgment),
  ].slice(0, MAX_CARDS);
  return {
    cards,
    counts,
    newCount: newRequests.length,
    quietCount: Math.max(0, newRequests.length - cards.length),
  };
}

/** The day a deadline quote names ("2026-12-09", "12월 9일"), for display only. */
export function quotedDeadlineDay(quote: string) {
  const iso = quote.match(/(\d{4})[-./]\s*(\d{1,2})[-./]\s*(\d{1,2})/);
  const korean = quote.match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
  const [month, day] = iso
    ? [Number(iso[2]), Number(iso[3])]
    : korean
      ? [Number(korean[1]), Number(korean[2])]
      : [];
  if (!month || !day || month > 12 || day > 31) return undefined;
  return `${month}월 ${day}일`;
}
