import { TaskSelectionControl } from "./TaskSelectionControl";
import {
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  Cloud,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";

import {
  type PlanningSnapshot,
  type ScheduleEntry,
  type Task,
} from "../api/planning";
import { type GoogleCalendarConnection } from "../api/calendar";
import { copy } from "../copy";
import { workspaceNextActionCopy as nextActionCopy } from "../copy/workspaceNextActions";
import { assignmentReceiptCopy } from "../copy/assignmentReceipt";
import {
  prepareAlternativeScheduleSlot,
  prepareScheduleConflict,
  type ScheduleSlot,
} from "../workspaceNextActions";
import {
  focusWorkspaceActionTarget,
  WorkspaceNextAction,
} from "./WorkspaceNextAction";
import {
  planningViewRange,
  samePlanningDay,
  scheduleOverlapsPlanningDay,
  shiftPlanningViewRange,
  type PlanningRangeMode,
  type PlanningViewRange,
} from "../planningRange";
import { PlanningCalendar } from "./planning-calendar";
import { taskDueState } from "../planningDue";
import {
  SkeletonBlock,
  SkeletonGroup,
  useDelayedSkeleton,
} from "./ContentSkeleton";
import { LinkifiedText } from "./ExternalTextLink";
import { TaskTicketPrompt } from "./TicketPromptDraft";
import { EmptySurface } from "./HomeWorkspace";
import { type ScheduleProjectReference } from "./scheduleLinkage";
import {
  PlanningCreateDialog,
  type PlanningCreateKind,
  type PlanningScheduleCreateInput,
  type PlanningTaskCreateInput,
} from "./PlanningCreateDialog";
import { Spinner } from "./Spinner";

type PlanningWorkspaceProps = {
  keyboardFocusRequest?: number;
  onKeyboardFocusHandled?(id: number): void;
  onExternalCreateHandled?(id: number): void;
  externalCreateRequest?: { id: number; kind: PlanningCreateKind };
  snapshot: PlanningSnapshot | undefined;
  projects: ScheduleProjectReference[];
  range: PlanningViewRange;
  calendarConnection?: GoogleCalendarConnection;
  loading: boolean;
  error: string | undefined;
  highlightedScheduleId?: string;
  highlightedTaskId?: string;
  onCompleteTask(task: Task): Promise<void>;
  onRestoreTask(task: Task): Promise<void>;
  onCreateTask(input: PlanningTaskCreateInput): Promise<void>;
  onCreateSchedule(input: PlanningScheduleCreateInput): Promise<void>;
  onEditTask(task: Task): void;
  onEditSchedule(entry: ScheduleEntry, proposed?: ScheduleSlot): void;
  onRangeChange(range: PlanningViewRange): Promise<void>;
  onSyncCalendar?(): Promise<void>;
};

export function PlanningWorkspace({
  keyboardFocusRequest,
  onKeyboardFocusHandled,
  externalCreateRequest,
  onExternalCreateHandled,
  snapshot,
  projects,
  range,
  calendarConnection,
  loading,
  error,
  highlightedScheduleId,
  highlightedTaskId,
  onCompleteTask,
  onRestoreTask,
  onCreateTask,
  onCreateSchedule,
  onEditTask,
  onEditSchedule,
  onRangeChange,
  onSyncCalendar,
}: PlanningWorkspaceProps) {
  const [pendingTask, setPendingTask] = useState<{
    id: string;
    action: "complete" | "restore";
  }>();
  const [createKind, setCreateKind] = useState<PlanningCreateKind>();
  useEffect(() => {
    if (externalCreateRequest) {
      setCreateKind(externalCreateRequest.kind);
      onExternalCreateHandled?.(externalCreateRequest.id);
    }
  }, [externalCreateRequest?.id, onExternalCreateHandled]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const activeRangeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const target = activeRangeButton.current;
    if (!keyboardFocusRequest || loading || !target) return;
    target.focus();
    if (document.activeElement === target)
      onKeyboardFocusHandled?.(keyboardFocusRequest);
  }, [keyboardFocusRequest, loading, onKeyboardFocusHandled]);
  const [completedOpen, setCompletedOpen] = useState(false);
  const highlightedScheduleRef = useRef<HTMLLIElement | null>(null);
  const highlightedTaskRef = useRef<HTMLLIElement | null>(null);
  const initialLoading = loading && snapshot === undefined;
  const skeletonVisible = useDelayedSkeleton(initialLoading);
  const showingSkeleton = initialLoading || skeletonVisible;
  const now = Date.now();
  const calendarVisible = range.mode !== "day";
  const visibleTasks =
    snapshot?.tasks.filter(
      (task) =>
        !calendarVisible ||
        !task.dueAt ||
        samePlanningDay(new Date(task.dueAt), range.anchor),
    ) ?? [];
  const undatedTaskCount = visibleTasks.filter((task) => !task.dueAt).length;
  const visibleSchedule =
    snapshot?.schedule.filter(
      (entry) =>
        !calendarVisible || scheduleOverlapsPlanningDay(entry, range.anchor),
    ) ?? [];
  const plannerRef = useRef<HTMLElement>(null);
  const scheduleConflict = prepareScheduleConflict(visibleSchedule, now);
  const alternativeSlot =
    scheduleConflict &&
    prepareAlternativeScheduleSlot(
      visibleSchedule,
      scheduleConflict.target,
      now,
    );
  const upcomingSchedule = visibleSchedule.filter(
    (entry) => new Date(entry.endsAt).getTime() >= now,
  );
  const pastSchedule = visibleSchedule
    .filter((entry) => new Date(entry.endsAt).getTime() < now)
    .reverse();
  const tasksById = new Map(
    [...(snapshot?.tasks ?? []), ...(snapshot?.completedTasks ?? [])].map(
      (task) => [task.id, task],
    ),
  );

  useEffect(() => {
    if (!highlightedScheduleId) return;
    const element = highlightedScheduleRef.current;
    if (!element) return;
    element.scrollIntoView({
      block: "nearest",
      inline: "nearest",
      behavior: preferredScrollBehavior(),
    });
    element.focus({ preventScroll: true });
  }, [highlightedScheduleId, snapshot?.schedule]);

  useEffect(() => {
    if (!highlightedTaskId) return;
    const element = highlightedTaskRef.current;
    if (!element) return;
    element.scrollIntoView({
      block: "nearest",
      inline: "nearest",
      behavior: preferredScrollBehavior(),
    });
    element.focus({ preventScroll: true });
  }, [highlightedTaskId, snapshot?.tasks]);

  useEffect(() => {
    if (
      highlightedScheduleId &&
      pastSchedule.some((entry) => entry.id === highlightedScheduleId)
    ) {
      setHistoryOpen(true);
    }
  }, [highlightedScheduleId, snapshot?.schedule]);

  useEffect(() => {
    if (
      highlightedTaskId &&
      snapshot?.completedTasks.some((task) => task.id === highlightedTaskId)
    ) {
      setCompletedOpen(true);
    }
  }, [highlightedTaskId, snapshot?.completedTasks]);

  async function complete(task: Task) {
    if (pendingTask) return;
    setPendingTask({ id: task.id, action: "complete" });
    try {
      await onCompleteTask(task);
    } finally {
      setPendingTask(undefined);
    }
  }

  async function restore(task: Task) {
    if (pendingTask) return;
    setPendingTask({ id: task.id, action: "restore" });
    try {
      await onRestoreTask(task);
    } finally {
      setPendingTask(undefined);
    }
  }

  return (
    <section
      ref={plannerRef}
      className="planning-page"
      aria-busy={loading}
      data-refreshing={loading && snapshot !== undefined}
    >
      <header className="page-heading planning-page__heading">
        <p>{todayLabel()}</p>
        <h1>{copy.schedule.title}</h1>
        <span>{copy.schedule.description}</span>
        <div
          className="planning-page__create-actions"
          aria-label={copy.schedule.createActions}
        >
          <button
            className="secondary-button focus-visible-control"
            type="button"
            disabled={loading}
            onClick={() => setCreateKind("task")}
          >
            <Plus aria-hidden="true" />
            {copy.actions.addTask}
          </button>
          <button
            className="secondary-button focus-visible-control"
            type="button"
            disabled={loading}
            onClick={() => setCreateKind("schedule")}
          >
            <CalendarPlus aria-hidden="true" />
            {copy.actions.addSchedule}
          </button>
        </div>
      </header>
      {error && (
        <p className="inline-alert" role="alert">
          {error}
        </p>
      )}

      <section
        className="planning-toolbar"
        aria-label={copy.schedule.rangeControls}
      >
        <div
          className="planning-range-tabs"
          role="group"
          aria-label={copy.schedule.rangeMode}
        >
          {(["day", "week", "month"] as const).map((mode) => (
            <button
              className="focus-visible-control"
              ref={range.mode === mode ? activeRangeButton : undefined}
              type="button"
              data-active={range.mode === mode}
              aria-pressed={range.mode === mode}
              disabled={loading}
              onClick={() =>
                void onRangeChange(planningViewRange(mode, range.anchor))
              }
              key={mode}
            >
              {rangeModeLabel(mode)}
            </button>
          ))}
        </div>
        <div className="planning-range-navigation">
          <button
            className="icon-button focus-visible-control"
            type="button"
            onClick={() =>
              void onRangeChange(shiftPlanningViewRange(range, -1))
            }
            disabled={loading}
            aria-label={copy.schedule.previousRange}
          >
            <ChevronLeft aria-hidden="true" />
          </button>
          <strong aria-live="polite">{rangeLabel(range)}</strong>
          <button
            className="icon-button focus-visible-control"
            type="button"
            onClick={() => void onRangeChange(shiftPlanningViewRange(range, 1))}
            disabled={loading}
            aria-label={copy.schedule.nextRange}
          >
            <ChevronRight aria-hidden="true" />
          </button>
        </div>
        <div className="planning-toolbar__actions">
          <button
            className="text-button focus-visible-control"
            type="button"
            onClick={() => void onRangeChange(planningViewRange(range.mode))}
            disabled={loading}
          >
            {copy.schedule.goToday}
          </button>
          {calendarConnection?.status === "active" && (
            <div className="planning-sync-state">
              <Cloud aria-hidden="true" />
              <span>
                {calendarSyncLabel(calendarConnection.lastSuccessfulSyncAt)}
              </span>
              {onSyncCalendar && (
                <button
                  className="icon-button focus-visible-control"
                  type="button"
                  onClick={() => void onSyncCalendar()}
                  disabled={loading}
                  aria-label={copy.schedule.syncNow}
                >
                  <RefreshCw aria-hidden="true" />
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      {!showingSkeleton && scheduleConflict && (
        <WorkspaceNextAction
          kind="schedule"
          icon={CalendarClock}
          reason={`${nextActionCopy.conflict} · ${formatTime(new Date(scheduleConflict.startsAt).toISOString())}–${formatTime(new Date(scheduleConflict.endsAt).toISOString())}`}
          detail={
            alternativeSlot
              ? `${scheduleConflict.first.title} / ${scheduleConflict.second.title} · 제안 ${formatTime(alternativeSlot.startsAt)}–${formatTime(alternativeSlot.endsAt)}`
              : `${scheduleConflict.first.title} / ${scheduleConflict.second.title}`
          }
          action={
            alternativeSlot
              ? assignmentReceiptCopy.scheduleDraft
              : nextActionCopy.openConflict
          }
          disabled={loading}
          onOpen={() => {
            const entry = scheduleConflict.target;
            if (entry.editable) onEditSchedule(entry, alternativeSlot);
            else
              focusWorkspaceActionTarget(
                plannerRef.current?.querySelector<HTMLElement>(
                  `[data-schedule-id="${CSS.escape(entry.id)}"]`,
                ),
              );
          }}
        />
      )}

      {calendarVisible && (
        <>
          <PlanningCalendar
            range={range}
            snapshot={snapshot}
            loading={loading}
            onOpenSchedule={onEditSchedule}
            onOpenTask={onEditTask}
            onSelectDate={(date) =>
              void onRangeChange(planningViewRange(range.mode, date))
            }
          />
          <h2 className="planning-selected-date" aria-live="polite">
            {copy.schedule.selectedDate(
              new Intl.DateTimeFormat("ko-KR", {
                month: "long",
                day: "numeric",
                weekday: "short",
              }).format(range.anchor),
            )}
          </h2>
        </>
      )}
      <section className="planning-tasks" aria-labelledby="planning-task-title">
        <div className="planning-section-heading">
          <div>
            <h2 id="planning-task-title">{copy.tasks.title}</h2>
            {calendarVisible && !showingSkeleton && undatedTaskCount > 0 && (
              <p className="planning-section-heading__note">
                {copy.tasks.dayBreakdown(
                  visibleTasks.length - undatedTaskCount,
                  undatedTaskCount,
                )}
              </p>
            )}
          </div>
          <span>
            {showingSkeleton ? (
              <CountSkeleton visible={skeletonVisible} />
            ) : (
              copy.home.taskCount(visibleTasks.length)
            )}
          </span>
        </div>
        <div
          className="planning-surface"
          data-empty={!showingSkeleton && !visibleTasks.length}
        >
          {showingSkeleton ? (
            <PlanningTaskSkeleton rows={4} visible={skeletonVisible} />
          ) : visibleTasks.length ? (
            <ul className="planning-task-list">
              {visibleTasks.map((task) => (
                <li
                  className="planning-entity-row planning-entity-row--task"
                  key={task.id}
                  ref={
                    task.id === highlightedTaskId
                      ? highlightedTaskRef
                      : undefined
                  }
                  data-highlighted={task.id === highlightedTaskId}
                  data-pending={pendingTask?.id === task.id}
                  tabIndex={task.id === highlightedTaskId ? -1 : undefined}
                >
                  <TaskSelectionControl
                    title={task.title}
                    className="planning-task-list__complete focus-visible-control"
                    disabled={Boolean(pendingTask)}
                    busy={
                      pendingTask?.id === task.id &&
                      pendingTask.action === "complete"
                    }
                    onComplete={() => complete(task)}
                  />
                  <div>
                    <strong>{task.title}</strong>
                    {task.notes && (
                      <p>
                        <LinkifiedText text={task.notes} />
                      </p>
                    )}
                    <TaskTicketPrompt task={task} collapsed />
                  </div>
                  {task.dueAt && (
                    <time
                      dateTime={task.dueAt}
                      data-due-state={taskDueState(task)}
                    >
                      {taskDueLabel(task)}
                    </time>
                  )}
                  <button
                    className="planning-row-edit focus-visible-control"
                    type="button"
                    onClick={() => onEditTask(task)}
                    disabled={Boolean(pendingTask)}
                    aria-label={copy.home.editTask(task.title)}
                  >
                    <Pencil aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <EmptySurface
              title={copy.home.taskEmptyTitle}
              description={copy.tasks.empty}
            />
          )}
        </div>
      </section>

      <section
        className="planning-schedule"
        aria-labelledby="planning-schedule-title"
      >
        <div className="planning-section-heading">
          <div>
            <CalendarDays aria-hidden="true" />
            <h2 id="planning-schedule-title">{copy.schedule.upcomingTitle}</h2>
          </div>
          <span>
            {showingSkeleton ? (
              <CountSkeleton visible={skeletonVisible} />
            ) : (
              copy.home.scheduleCount(upcomingSchedule.length)
            )}
          </span>
        </div>
        <div
          className="planning-surface"
          data-empty={!showingSkeleton && upcomingSchedule.length === 0}
        >
          {showingSkeleton ? (
            <ScheduleTimelineSkeleton rows={3} visible={skeletonVisible} />
          ) : upcomingSchedule.length ? (
            <ol className="planning-timeline">
              {upcomingSchedule.map((entry) => (
                <ScheduleRow
                  entry={entry}
                  linkedTask={
                    entry.taskId ? tasksById.get(entry.taskId) : undefined
                  }
                  highlighted={entry.id === highlightedScheduleId}
                  elementRef={
                    entry.id === highlightedScheduleId
                      ? highlightedScheduleRef
                      : undefined
                  }
                  onEdit={onEditSchedule}
                  key={entry.id}
                />
              ))}
            </ol>
          ) : (
            <EmptySurface
              title={
                calendarVisible
                  ? copy.schedule.selectedDateEmptyTitle
                  : copy.home.scheduleEmptyTitle
              }
              description={
                calendarVisible
                  ? copy.schedule.selectedDateEmpty
                  : copy.schedule.upcomingEmpty
              }
            />
          )}
        </div>
      </section>

      <div className="planning-archive-grid">
        <details
          className="planning-archive"
          open={historyOpen}
          onToggle={(event) => setHistoryOpen(event.currentTarget.open)}
        >
          <summary className="planning-archive__summary focus-visible-control">
            <span className="planning-archive__copy">
              <strong>{copy.schedule.historyTitle}</strong>
              <span>{copy.schedule.historyCollapsed}</span>
            </span>
            <span className="planning-archive__count">
              {showingSkeleton ? (
                <CountSkeleton visible={skeletonVisible} />
              ) : (
                copy.home.scheduleCount(pastSchedule.length)
              )}
            </span>
            <ChevronDown
              className="planning-archive__chevron"
              aria-hidden="true"
            />
          </summary>
          <div
            className="planning-surface"
            data-empty={!showingSkeleton && pastSchedule.length === 0}
          >
            {showingSkeleton ? (
              <ScheduleTimelineSkeleton rows={2} visible={skeletonVisible} />
            ) : pastSchedule.length ? (
              <ol className="planning-timeline planning-timeline--history">
                {pastSchedule.map((entry) => (
                  <ScheduleRow
                    entry={entry}
                    linkedTask={
                      entry.taskId ? tasksById.get(entry.taskId) : undefined
                    }
                    highlighted={entry.id === highlightedScheduleId}
                    elementRef={
                      entry.id === highlightedScheduleId
                        ? highlightedScheduleRef
                        : undefined
                    }
                    onEdit={onEditSchedule}
                    key={entry.id}
                  />
                ))}
              </ol>
            ) : (
              <EmptySurface
                title={copy.schedule.historyTitle}
                description={copy.schedule.historyEmpty}
              />
            )}
          </div>
        </details>

        <details
          className="planning-archive"
          open={completedOpen}
          onToggle={(event) => setCompletedOpen(event.currentTarget.open)}
        >
          <summary className="planning-archive__summary focus-visible-control">
            <span className="planning-archive__copy">
              <strong>{copy.tasks.completedTitle}</strong>
              <span>{copy.tasks.completedCollapsed}</span>
            </span>
            <span className="planning-archive__count">
              {showingSkeleton ? (
                <CountSkeleton visible={skeletonVisible} />
              ) : (
                copy.home.taskCount(snapshot?.completedTasks.length ?? 0)
              )}
            </span>
            <ChevronDown
              className="planning-archive__chevron"
              aria-hidden="true"
            />
          </summary>
          <div
            className="planning-surface"
            data-empty={!showingSkeleton && !snapshot?.completedTasks.length}
          >
            {showingSkeleton ? (
              <PlanningTaskSkeleton rows={2} visible={skeletonVisible} />
            ) : snapshot?.completedTasks.length ? (
              <ul className="planning-task-list planning-task-list--completed">
                {snapshot.completedTasks.map((task) => (
                  <li
                    className="planning-entity-row planning-entity-row--completed"
                    key={task.id}
                    ref={
                      task.id === highlightedTaskId
                        ? highlightedTaskRef
                        : undefined
                    }
                    data-highlighted={task.id === highlightedTaskId}
                    data-pending={pendingTask?.id === task.id}
                    tabIndex={task.id === highlightedTaskId ? -1 : undefined}
                  >
                    <button
                      className="planning-task-list__restore focus-visible-control"
                      type="button"
                      onClick={() => void restore(task)}
                      disabled={Boolean(pendingTask)}
                      aria-label={copy.tasks.restoreTask(task.title)}
                    >
                      {pendingTask?.id === task.id &&
                      pendingTask.action === "restore" ? (
                        <Spinner />
                      ) : (
                        <RotateCcw aria-hidden="true" />
                      )}
                    </button>
                    <div>
                      <strong>{task.title}</strong>
                      <span className="task-status-badge">완료됨</span>
                      {task.notes && (
                        <p>
                          <LinkifiedText text={task.notes} />
                        </p>
                      )}
                      <TaskTicketPrompt task={task} collapsed />
                    </div>
                    {task.completedAt && (
                      <time dateTime={task.completedAt}>
                        {copy.tasks.completedAt(
                          completedAtLabel(task.completedAt),
                        )}
                      </time>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <EmptySurface
                title={copy.tasks.completedEmptyTitle}
                description={copy.tasks.completedEmptyDescription}
              />
            )}
          </div>
        </details>
      </div>
      <PlanningCreateDialog
        kind={createKind}
        linkableTasks={snapshot?.tasks ?? []}
        projects={projects}
        onClose={() => setCreateKind(undefined)}
        onCreateTask={onCreateTask}
        onCreateSchedule={onCreateSchedule}
      />
    </section>
  );
}

function CountSkeleton({ visible }: { visible: boolean }) {
  return (
    <SkeletonGroup
      className="skeleton-count"
      label={copy.home.loadingShort}
      visible={visible}
    >
      <SkeletonBlock />
    </SkeletonGroup>
  );
}

function ScheduleTimelineSkeleton({
  rows,
  visible,
}: {
  rows: number;
  visible: boolean;
}) {
  return (
    <SkeletonGroup
      className="planning-timeline-skeleton"
      label={copy.home.loadingShort}
      visible={visible}
    >
      {Array.from({ length: rows }, (_, index) => (
        <span className="planning-timeline-skeleton__row" key={index}>
          <span className="skeleton-time-stack">
            <SkeletonBlock className="skeleton--timeline-day" />
            <SkeletonBlock className="skeleton--timeline-time" />
          </span>
          <SkeletonBlock className="skeleton--timeline-dot" />
          <span className="skeleton-copy-stack">
            <SkeletonBlock className="skeleton--title" />
            <SkeletonBlock className="skeleton--caption" />
          </span>
          <SkeletonBlock className="skeleton--row-action" />
        </span>
      ))}
    </SkeletonGroup>
  );
}

function PlanningTaskSkeleton({
  rows,
  visible,
}: {
  rows: number;
  visible: boolean;
}) {
  return (
    <SkeletonGroup
      className="planning-task-skeleton"
      label={copy.home.loadingShort}
      visible={visible}
    >
      {Array.from({ length: rows }, (_, index) => (
        <span className="planning-task-skeleton__row" key={index}>
          <SkeletonBlock className="skeleton--task-control" />
          <span className="skeleton-copy-stack">
            <SkeletonBlock className="skeleton--title" />
            <SkeletonBlock className="skeleton--caption" />
          </span>
          <SkeletonBlock className="skeleton--task-date" />
          <SkeletonBlock className="skeleton--row-action" />
        </span>
      ))}
    </SkeletonGroup>
  );
}

function ScheduleRow({
  entry,
  linkedTask,
  highlighted,
  elementRef,
  onEdit,
}: {
  entry: ScheduleEntry;
  linkedTask?: Task;
  highlighted: boolean;
  elementRef?: RefObject<HTMLLIElement | null>;
  onEdit(entry: ScheduleEntry): void;
}) {
  return (
    <li
      className="planning-entity-row planning-entity-row--schedule"
      data-schedule-id={entry.id}
      ref={elementRef}
      data-highlighted={highlighted}
      tabIndex={-1}
    >
      <time dateTime={entry.startsAt}>
        <span>{scheduleDayLabel(entry.startsAt)}</span>
        <strong>{formatTime(entry.startsAt)}</strong>
      </time>
      <span aria-hidden="true" />
      <div>
        <strong>{entry.title}</strong>
        <p>
          {entry.notes ||
            `${formatTime(entry.startsAt)}–${formatTime(entry.endsAt)}`}
        </p>
        {linkedTask && (
          <span className="planning-row-context">
            {copy.schedule.linkedTask(linkedTask.title)}
          </span>
        )}
      </div>
      {entry.editable ? (
        <button
          className="planning-row-edit focus-visible-control"
          type="button"
          onClick={() => onEdit(entry)}
          aria-label={copy.schedule.editSchedule(entry.title)}
        >
          <Pencil aria-hidden="true" />
        </button>
      ) : (
        <span
          className="planning-row-source"
          title={copy.schedule.readOnlyCalendar}
        >
          <Cloud aria-hidden="true" />
          <span className="sr-only">
            {entry.source === "google_calendar"
              ? copy.schedule.readOnlyCalendar
              : copy.schedule.connectedCalendar}
          </span>
        </span>
      )}
    </li>
  );
}

function todayLabel() {
  return new Intl.DateTimeFormat("ko-KR", {
    month: "long",
    day: "numeric",
    weekday: "long",
  }).format(new Date());
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

function scheduleDayLabel(value: string) {
  const date = new Date(value);
  const today = new Date();
  const startOfToday = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate(),
  );
  const startOfDate = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
  );
  const difference = Math.round(
    (startOfDate.getTime() - startOfToday.getTime()) / 86_400_000,
  );
  if (difference === 0) return copy.schedule.todayLabel;
  if (difference === 1) return copy.schedule.tomorrowLabel;
  return new Intl.DateTimeFormat("ko-KR", {
    month: "numeric",
    day: "numeric",
    weekday: "short",
  }).format(date);
}

function dueLabel(value: string) {
  return new Intl.DateTimeFormat("ko-KR", {
    month: "numeric",
    day: "numeric",
  }).format(new Date(value));
}

function taskDueLabel(task: Task): string {
  const state = taskDueState(task);
  if (state === "overdue") return copy.home.overdue;
  if (state === "today") return copy.home.dueToday;
  if (state === "tomorrow") return copy.home.dueTomorrow;
  return task.dueAt ? dueLabel(task.dueAt) : "";
}

function completedAtLabel(value: string) {
  return new Intl.DateTimeFormat("ko-KR", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function rangeModeLabel(mode: PlanningRangeMode): string {
  if (mode === "day") return copy.schedule.dayRange;
  if (mode === "week") return copy.schedule.weekRange;
  return copy.schedule.monthRange;
}

function rangeLabel(range: PlanningViewRange): string {
  if (range.mode === "day") {
    return new Intl.DateTimeFormat("ko-KR", {
      year: "numeric",
      month: "long",
      day: "numeric",
      weekday: "short",
    }).format(range.from);
  }
  if (range.mode === "month") {
    return new Intl.DateTimeFormat("ko-KR", {
      year: "numeric",
      month: "long",
    }).format(range.from);
  }
  const inclusiveEnd = new Date(range.to.getTime() - 1);
  const short = new Intl.DateTimeFormat("ko-KR", {
    month: "numeric",
    day: "numeric",
  });
  return `${short.format(range.from)}–${short.format(inclusiveEnd)}`;
}

function calendarSyncLabel(value: string | null): string {
  if (!value) return copy.schedule.syncWaiting;
  return copy.schedule.lastSynced(
    new Intl.DateTimeFormat("ko-KR", {
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(value)),
  );
}

function preferredScrollBehavior(): ScrollBehavior {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ? "auto"
    : "smooth";
}
