import { ChevronRight, ListTodo } from "lucide-react";

import type { ScheduleEntry } from "../api/planning";
import { todayStripCopy as c } from "../copy/todayStrip";
import "./todayStrip.css";

const SHOWN = 4;
const time = new Intl.DateTimeFormat("ko-KR", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** What is left of today, read from the server's schedule: running first, then in order. */
export function todaysRemaining(entries: readonly ScheduleEntry[], now: Date) {
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return entries.filter((entry) => {
    const starts = new Date(entry.startsAt).getTime();
    const ends = new Date(entry.endsAt).getTime();
    return ends > now.getTime() && starts < end.getTime();
  });
}

/**
 * One line across the top of the AI desk: the rest of today's schedule, so the day stays in view
 * while requests are handled below it. The full calendar is one step away.
 */
export function TodayStrip({
  entries,
  now,
  onOpenEntry,
  onOpenPlanning,
  tasks,
}: {
  entries: readonly ScheduleEntry[];
  now: Date;
  onOpenEntry(entry: ScheduleEntry): void;
  onOpenPlanning(): void;
  /** Today's to-dos sit with today's schedule: a shortcut to the task view, filtered to today. */
  tasks?: { label: string; open?: boolean; onOpen(): void };
}) {
  const shown = entries.slice(0, SHOWN);
  const rest = entries.length - shown.length;
  return (
    <section className="today-strip" aria-labelledby="today-strip-title">
      <h2 id="today-strip-title" className="today-strip__title">
        {c.title}
      </h2>
      {shown.length ? (
        <ol className="today-strip__entries">
          {shown.map((entry) => {
            const live = new Date(entry.startsAt).getTime() <= now.getTime();
            const at = time.format(
              new Date(live ? entry.endsAt : entry.startsAt),
            );
            return (
              <li key={entry.id}>
                <button
                  type="button"
                  className="today-strip__entry focus-visible-control"
                  data-live={live || undefined}
                  aria-label={c.entry(at, entry.title, live)}
                  onClick={() => onOpenEntry(entry)}
                >
                  <span className="today-strip__time">
                    {live ? c.now : time.format(new Date(entry.startsAt))}
                  </span>
                  <span className="today-strip__name">{entry.title}</span>
                </button>
              </li>
            );
          })}
          {rest > 0 && <li className="today-strip__rest">{c.more(rest)}</li>}
        </ol>
      ) : (
        <p className="today-strip__empty">{c.empty}</p>
      )}
      {tasks && (
        <button
          type="button"
          className="today-strip__tasks focus-visible-control"
          aria-pressed={tasks.open}
          onClick={tasks.onOpen}
        >
          <ListTodo aria-hidden="true" />
          {tasks.label}
        </button>
      )}
      <button
        type="button"
        className="today-strip__full focus-visible-control"
        onClick={onOpenPlanning}
      >
        {c.full}
        <ChevronRight aria-hidden="true" />
      </button>
    </section>
  );
}
