import type { Task } from "./api/planning";

export type MobileTaskFilter = "today" | "overdue" | "all";
export type MobileTaskGrouping = "latest" | "assignee" | "date";

export function taskAssignees(value: Task["assigneeName"]): string[] {
  return [
    ...new Set(
      (value ?? "")
        .split(",")
        .map((name) => name.trim())
        .filter(Boolean),
    ),
  ];
}

export function seoulTaskDay(value: string | Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(value));
}

export function filterMobileTasks(
  tasks: Task[],
  filter: MobileTaskFilter,
  now: Date,
  order: "deadline" | "latest" = "deadline",
): Task[] {
  const today = seoulTaskDay(now);
  return tasks
    .filter(
      (task) =>
        task.status === "open" &&
        (filter === "all" ||
          (filter === "today" &&
            Boolean(task.dueAt) &&
            seoulTaskDay(task.dueAt!) === today) ||
          (filter === "overdue" &&
            Boolean(task.dueAt) &&
            new Date(task.dueAt!).getTime() < now.getTime())),
    )
    .sort(
      (a, b) =>
        (order === "latest" ? registrationTime(b) - registrationTime(a) : 0) ||
        (a.dueAt ? new Date(a.dueAt).getTime() : Infinity) -
          (b.dueAt ? new Date(b.dueAt).getTime() : Infinity) ||
        b.priority - a.priority ||
        a.title.localeCompare(b.title, "ko"),
    );
}

function registrationTime(task: Task): number {
  const time = task.createdAt ? Date.parse(task.createdAt) : NaN;
  return Number.isFinite(time) ? time : -Infinity;
}

export function groupMobileTasks(tasks: Task[], grouping: MobileTaskGrouping) {
  if (grouping === "latest") return tasks.length ? [["", tasks] as const] : [];
  const groups = new Map<string, Task[]>();
  for (const task of tasks) {
    const labels =
      grouping === "assignee"
        ? taskAssignees(task.assigneeName)
        : task.dueAt
          ? [seoulTaskDay(task.dueAt)]
          : ["기한 없음"];
    for (const label of labels.length ? labels : ["담당자 미정"]) {
      groups.set(label, [...(groups.get(label) ?? []), task]);
    }
  }
  return [...groups].sort(([a], [b]) =>
    a === "담당자 미정" || a === "기한 없음"
      ? 1
      : b === "담당자 미정" || b === "기한 없음"
        ? -1
        : a.localeCompare(b, "ko"),
  );
}

export function mergeMobileTasks(
  all: Task[],
  recent: Task[],
  authoritative = false,
) {
  // Home and all-task snapshots can arrive in either order. Use the newest version.
  const tasks = new Map(all.map((task) => [task.id, task]));
  for (const task of recent) {
    // A successful all-open response excludes completed/deleted tasks. A stale
    // home snapshot must not add those IDs back; newly created work is reloaded.
    if (authoritative && !tasks.has(task.id)) continue;
    if ((tasks.get(task.id)?.version ?? -1) <= task.version)
      tasks.set(task.id, task);
  }
  return [...tasks.values()];
}
