import {
  projectInflowPromotionReadiness,
  type ProjectInflowItem,
} from "./api/googleChat";
import type { HomeSnapshot } from "./api/home";
import type { ScheduleEntry, Task } from "./api/planning";
import { workspaceNextActionCopy as text } from "./copy/workspaceNextActions";
import { taskDueState } from "./planningDue";
import { isAllDaySchedule } from "./planning-week-layout";

export function prepareInflowReview(
  items: readonly ProjectInflowItem[],
  now: Date,
) {
  const ordered = items
    .flatMap((item) => {
      if (
        item.status !== "pending" ||
        item.reviewed ||
        item.promotedTaskId ||
        !projectInflowPromotionReadiness(item).canPromote
      )
        return [];

      const received = timestamp(item.receivedAt, NaN);
      if (!Number.isFinite(received)) return [];
      const due = taskDueState({ dueAt: item.suggestedDueAt }, now);
      const critical = item.suggestedPriority === 3;
      const reason: keyof typeof text.inflowReasons | undefined =
        due === "overdue" || due === "today" || due === "tomorrow"
          ? due
          : critical
            ? "critical"
            : undefined;
      if (!reason) return [];
      const rank = { overdue: 0, today: 1, critical: 2, tomorrow: 3 }[reason];
      const date = timestamp(item.suggestedDueAt, Infinity);
      return [{ item, reason, rank, date, received }];
    })
    .sort(
      (a, b) => a.rank - b.rank || a.date - b.date || b.received - a.received,
    );
  return ordered[0];
}

export function prepareProjectTaskReview(tasks: readonly Task[], now: Date) {
  return tasks
    .flatMap((task) => {
      if (task.status !== "open") return [];
      const due = taskDueState(task, now);
      const reason: keyof typeof text.projectReasons | undefined =
        due === "overdue"
          ? "overdue"
          : task.workflowState === "waiting" &&
              (due === "today" || due === "tomorrow")
            ? "waiting"
            : due === "today"
              ? "today"
              : task.workflowState === "waiting"
                ? "waiting"
                : task.priority === 3
                  ? "critical"
                  : undefined;
      if (!reason) return [];
      const rank = {
        overdue: 0,
        today: 2,
        waiting: due === "today" || due === "tomorrow" ? 1 : 4,
        critical: 3,
      }[reason];
      return [{ task, reason, rank, date: timestamp(task.dueAt, Infinity) }];
    })
    .sort(
      (a, b) =>
        a.rank - b.rank || a.date - b.date || b.task.priority - a.task.priority,
    )[0];
}

export function prepareScheduleConflict(
  entries: readonly ScheduleEntry[],
  nowMs: number,
) {
  const timeline = entries
    .flatMap((entry) => {
      const start = timestamp(entry.startsAt, NaN);
      const end = timestamp(entry.endsAt, NaN);
      return entry.status === "confirmed" &&
        Number.isFinite(start) &&
        end > Math.max(nowMs, start) &&
        !isAllDaySchedule(entry)
        ? [{ entry, start, end }]
        : [];
    })
    .sort((a, b) => a.start - b.start);

  for (let i = 0; i < timeline.length; i++) {
    const first = timeline[i];
    for (let j = i + 1; j < timeline.length; j++) {
      const second = timeline[j];
      if (second.start >= first.end) break;
      if (first.entry.id === second.entry.id) continue;
      return {
        first: first.entry,
        second: second.entry,
        startsAt: second.start,
        endsAt: Math.min(first.end, second.end),
        target: second.entry.editable
          ? second.entry
          : first.entry.editable
            ? first.entry
            : second.entry,
      };
    }
  }
  return undefined;
}

export type ScheduleSlot = { startsAt: string; endsAt: string };

// Use only the loaded day. Keep the duration and do not move events already in progress.
export function prepareAlternativeScheduleSlot(
  entries: readonly ScheduleEntry[],
  target: ScheduleEntry,
  nowMs: number,
): ScheduleSlot | undefined {
  const start = Date.parse(target.startsAt);
  const end = Date.parse(target.endsAt);
  const duration = end - start;
  if (
    !target.editable ||
    !Number.isFinite(duration) ||
    duration <= 0 ||
    start <= nowMs
  )
    return undefined;
  const dayEnd = new Date(start);
  dayEnd.setHours(24, 0, 0, 0);
  const roundUp = (value: number) => Math.ceil(value / 900_000) * 900_000;
  let candidate = roundUp(start);
  const others = entries
    .filter(
      (entry) =>
        entry.id !== target.id &&
        entry.status === "confirmed" &&
        !isAllDaySchedule(entry),
    )
    .map((entry) => ({
      start: Date.parse(entry.startsAt),
      end: Date.parse(entry.endsAt),
    }))
    .filter((entry) => entry.end > entry.start)
    .sort((a, b) => a.start - b.start);
  for (const entry of others) {
    if (entry.start >= candidate + duration) break;
    if (entry.end > candidate) candidate = roundUp(entry.end);
  }
  if (candidate <= start || candidate + duration > +dayEnd) return undefined;
  return {
    startsAt: new Date(candidate).toISOString(),
    endsAt: new Date(candidate + duration).toISOString(),
  };
}

export function prepareConversationStarters(
  snapshot: HomeSnapshot | undefined,
  now: Date,
) {
  if (!snapshot) return [];
  const starters: {
    id: string;
    label: string;
    detail: string;
    prompt: string;
  }[] = [];
  const inflow = prepareInflowReview(snapshot.inflow, now);
  if (inflow) {
    const { item } = inflow;
    starters.push({
      id: "inflow",
      label: text.starterInflow,
      detail: item.suggestedTaskTitle,
      prompt: text.starterInflowPrompt(
        item.projectName,
        item.suggestedTaskTitle,
      ),
    });
  }
  const task = prepareProjectTaskReview(snapshot.dueTasks, now);
  if (task) {
    starters.push({
      id: "deadline",
      label: text.starterDeadline,
      detail: task.task.title,
      prompt: text.starterDeadlinePrompt(task.task.title),
    });
  }
  return starters;
}

function timestamp(value: string | null, fallback: number) {
  const time = value ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? time : fallback;
}
