import { mobileAssistantHomeCopy as mobileText } from "../copy/mobileAssistantHome";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import {
  Check,
  ChevronDown,
  Pencil,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";
import type { ProjectInflowItem } from "../api/googleChat";
import type {
  DeadlineFollowup,
  DeadlineFollowupActions,
  Task,
} from "../api/planning";
import {
  DeadlineFollowupEditor,
  useDeadlineFollowups,
} from "./DeadlineFollowup";
import { deadlineFollowupCopy } from "../copy/deadlineFollowup";
import {
  filterMobileTasks,
  groupMobileTasks,
  mergeMobileTasks,
  taskAssignees,
  type MobileTaskFilter,
  type MobileTaskGrouping,
} from "../mobileTaskView";
import { AssistantWorking } from "./AssistantActivity";
import { LinkifiedText } from "./ExternalTextLink";
import { TaskTicketPrompt } from "./TicketPromptDraft";
import { workspaceActionCopy as text } from "../copy/workspaceActions";
import "./homeTaskQueue.css";
import { Spinner } from "./Spinner";

type Props = {
  inlineReport?: boolean;
  sectionRef?: Ref<HTMLElement>;
  todayRequest?: number;
  /** Bumped by the home's "기한 지난 할 일" notice to show only overdue tasks. */
  overdueRequest?: number;
  onTodayCountChange?(count: number): void;
  tasks: Task[];
  registeredTasks?: Task[];
  onRegistrationListed?(id: string): void;
  recentInflow?: readonly ProjectInflowItem[];
  loading?: boolean;
  onLoadAll(): Promise<Task[]>;
  followups?: DeadlineFollowupActions;
  onComplete(task: Task): Promise<void>;
  onEdit(task: Task): void;
  /** Trailing controls that share the tools row, such as the desk's other destinations. */
  toolbarEnd?: ReactNode;
};

export function MobileTaskQueue({
  sectionRef,
  inlineReport = false,
  todayRequest = 0,
  overdueRequest = 0,
  onTodayCountChange,
  tasks,
  registeredTasks,
  onRegistrationListed,
  recentInflow,
  loading,
  onLoadAll,
  followups,
  onComplete,
  onEdit,
  toolbarEnd,
}: Props) {
  const [filter, setFilter] = useState<MobileTaskFilter>("all");
  const [grouping, setGrouping] = useState<MobileTaskGrouping>("latest");
  const [allTasks, setAllTasks] = useState<Task[]>([]);
  const [fetching, setFetching] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<string>();
  const [pending, setPending] = useState<string>();
  const [workflowFilter, setWorkflowFilter] = useState("all");
  const [now, setNow] = useState(() => new Date());
  const [filtersOpen, setFiltersOpen] = useState(false);
  const checkIns = useDeadlineFollowups(followups);
  const [openedCheckIn, setOpenedCheckIn] = useState<DeadlineFollowup>();
  const [onlyCheckIns, setOnlyCheckIns] = useState(false);
  const [checkInNotice, setCheckInNotice] = useState<{
    id: string;
    message: string;
  }>();
  const checkInById = useMemo(
    () => new Map(checkIns.items.map((item) => [item.taskId, item])),
    [checkIns.items],
  );
  useLayoutEffect(() => {
    if (todayRequest > 0) {
      setOnlyCheckIns(false);
      setFilter("today");
      setWorkflowFilter("all");
      setFiltersOpen(false);
    }
  }, [todayRequest]);
  useLayoutEffect(() => {
    if (overdueRequest > 0) {
      setOnlyCheckIns(false);
      setFilter("overdue");
      setWorkflowFilter("all");
      setFiltersOpen(false);
      // Land on the list the notice promised, after the panel that holds it is shown.
      requestAnimationFrame(() => heading.current?.focus());
    }
  }, [overdueRequest]);
  const generation = useRef(0);
  const mounted = useRef(true);
  const heading = useRef<HTMLHeadingElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  const completionFocus = useRef<HTMLElement | null>(null);
  const handledTodayRequest = useRef(0);
  const loadRef = useRef(onLoadAll);
  loadRef.current = onLoadAll;
  async function reload() {
    const request = ++generation.current;
    setFetching(true);
    setError("");
    try {
      const next = await loadRef.current();
      if (request !== generation.current) return;
      setAllTasks(next);
      setLoaded(true);
      for (const registered of registeredTasks ?? []) {
        if (
          next.some(
            (task) =>
              task.id === registered.id && task.version >= registered.version,
          )
        )
          onRegistrationListed?.(registered.id);
      }
      return next;
    } catch {
      if (request === generation.current)
        setError("전체 일감을 불러오지 못했어요. 다시 불러와 주세요.");
    } finally {
      if (request === generation.current) setFetching(false);
    }
  }
  useEffect(() => {
    mounted.current = true;
    void reload();
    const interval = window.setInterval(() => setNow(new Date()), 60_000);
    return () => {
      mounted.current = false;
      generation.current++;
      window.clearInterval(interval);
    };
  }, []);
  const previousTasks = useRef(tasks);
  const previousRegistration = useRef(registeredTasks);
  useEffect(() => {
    const newRegistration = registeredTasks?.some(
      ({ id }) => !previousRegistration.current?.some((task) => task.id === id),
    );
    previousRegistration.current = registeredTasks;
    if (previousTasks.current !== tasks || newRegistration) {
      previousTasks.current = tasks;
      void reload();
    }
  }, [registeredTasks, tasks]);
  const merged = useMemo(() => {
    const snapshot = mergeMobileTasks(allTasks, tasks, loaded);
    return registeredTasks?.length
      ? mergeMobileTasks(snapshot, registeredTasks)
      : snapshot;
  }, [allTasks, tasks, loaded, registeredTasks]);
  useEffect(() => {
    if (onTodayCountChange && loaded)
      onTodayCountChange(filterMobileTasks(merged, "today", now).length);
  }, [merged, now, loaded, onTodayCountChange]);
  const eligibleTasks = useMemo(
    () =>
      merged.filter(
        (task) =>
          checkInById.get(task.id)?.version === task.version &&
          task.status === "open" &&
          task.workflowState !== "waiting" &&
          task.dueAt &&
          task.assigneeName,
      ),
    [merged, checkInById],
  );
  const checking = onlyCheckIns && eligibleTasks.length > 0;
  useEffect(() => {
    if (!eligibleTasks.length) setOnlyCheckIns(false);
  }, [eligibleTasks.length]);
  const visible = checking
    ? filterMobileTasks(eligibleTasks, "all", now, "latest")
    : filterMobileTasks(merged, filter, now, "latest").filter(
        (task) =>
          workflowFilter === "all" ||
          (task.workflowState ?? "not_started") === workflowFilter,
      );
  const groups = groupMobileTasks(visible, grouping);
  const sharedVisibleCount = visible.filter(
    (task) => taskAssignees(task.assigneeName).length > 1,
  ).length;
  const filterActive =
    !checking && (filter !== "all" || workflowFilter !== "all");
  useEffect(() => {
    if (
      inlineReport ||
      !todayRequest ||
      handledTodayRequest.current === todayRequest ||
      filter !== "today" ||
      workflowFilter !== "all" ||
      filtersOpen ||
      (!visible.length && (fetching || loading))
    )
      return;
    const target =
      rows.current?.querySelector<HTMLButtonElement>(
        ".mobile-task-row__open",
      ) ?? heading.current;
    if (!target || target.closest("[hidden]")) return;
    handledTodayRequest.current = todayRequest;
    target.scrollIntoView({
      block: "center",
      inline: "nearest",
      behavior: "instant",
    });
    target.focus({ preventScroll: true });
  }, [
    todayRequest,
    inlineReport,
    filter,
    workflowFilter,
    filtersOpen,
    fetching,
    loading,
    visible.length,
  ]);
  useEffect(() => {
    if (pending || !completionFocus.current) return;
    const target = completionFocus.current;
    completionFocus.current = null;
    if (target.isConnected) target.focus({ preventScroll: true });
    else heading.current?.focus({ preventScroll: true });
  }, [pending]);

  async function complete(task: Task, trigger: HTMLButtonElement) {
    if (pending) return;
    setPending(task.id);
    setError("");
    try {
      await onComplete(task);
      if (!mounted.current) return;
      const updated = await reload();
      if (!mounted.current) return;
      if (
        updated &&
        !updated.some((item) => item.id === task.id && item.status === "open")
      ) {
        setExpanded(undefined);
        completionFocus.current = heading.current;
      } else completionFocus.current = trigger;
    } catch {
      if (mounted.current) {
        completionFocus.current = trigger;
        setError("완료 상태를 저장하지 못했어요. 다시 시도해 주세요.");
      }
    } finally {
      if (mounted.current) setPending(undefined);
    }
  }
  return (
    <section
      ref={sectionRef}
      id="home-today-task-list"
      tabIndex={-1}
      className="mobile-task-queue home-direct-tasks"
      aria-labelledby="mobile-task-queue-title"
    >
      {inlineReport && (pending || fetching || loading) && (
        <AssistantWorking
          label={pending ? mobileText.completing : mobileText.loadingTasks}
        />
      )}
      <header className="mobile-task-queue__heading">
        <h2 ref={heading} tabIndex={-1} id="mobile-task-queue-title">
          할 일{" "}
          <small>{fetching && !loaded ? "" : `${visible.length}개`}</small>
        </h2>
        {eligibleTasks.length > 0 && (
          <button
            className="text-button focus-visible-control deadline-followup-jump"
            type="button"
            aria-pressed={checking}
            onClick={() => setOnlyCheckIns(!checking)}
          >
            {deadlineFollowupCopy.show(eligibleTasks.length)}
          </button>
        )}
      </header>
      <div className="home-direct-tasks__tools">
        <div
          className="mobile-task-queue__grouping"
          role="group"
          aria-label="일감 보기 기준"
        >
          {(
            [
              ["latest", text.taskNewestFirst],
              ["assignee", "담당자별"],
              ["date", "일자별"],
            ] as const
          ).map(([value, label]) => (
            <button
              type="button"
              key={value}
              className="focus-visible-control"
              aria-pressed={grouping === value}
              onClick={(event) => {
                setGrouping(value);
                // Where the queue scrolls in its own panel (the desk), a new arrangement starts
                // from its top, not from wherever the last one was left.
                const panel =
                  event.currentTarget.closest<HTMLElement>(".home-focus-panel");
                if (
                  panel &&
                  panel.scrollTop > 0 &&
                  getComputedStyle(panel).overflowY === "auto"
                )
                  panel.scrollTop = 0;
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="home-direct-tasks__scope-tools">
          <button
            className="home-direct-tasks__today focus-visible-control"
            type="button"
            aria-pressed={
              !checking && filter === "today" && workflowFilter === "all"
            }
            onClick={() => {
              setOnlyCheckIns(false);
              setFilter("today");
              setWorkflowFilter("all");
            }}
          >
            오늘
          </button>
          <button
            className="home-direct-tasks__filters focus-visible-control"
            type="button"
            aria-expanded={filtersOpen}
            aria-controls="home-task-filter-controls"
            data-filter-active={filterActive}
            onClick={() => setFiltersOpen((current) => !current)}
          >
            <SlidersHorizontal aria-hidden="true" />
            {text.taskFilters}
            {filterActive && (
              <span className="sr-only">{text.taskFilterActive}</span>
            )}
          </button>
        </div>
        {toolbarEnd}
      </div>
      <div
        className="home-direct-tasks__filter-body"
        id="home-task-filter-controls"
        hidden={!filtersOpen}
      >
        <div
          className="mobile-task-queue__filters"
          role="group"
          aria-label="일감 범위"
        >
          {(
            [
              ["today", "오늘"],
              ["overdue", "기한 지남"],
              ["all", "전체"],
            ] as const
          ).map(([value, label]) => (
            <button
              className="focus-visible-control"
              type="button"
              key={value}
              aria-pressed={filter === value}
              onClick={() => {
                setOnlyCheckIns(false);
                setFilter(value);
              }}
            >
              {label}{" "}
              <span>
                {loaded ? filterMobileTasks(merged, value, now).length : "—"}
              </span>
            </button>
          ))}
        </div>
        <label className="home-direct-tasks__workflow">
          진행 상태
          <select
            aria-label="진행 상태"
            value={workflowFilter}
            onChange={(event) => {
              setOnlyCheckIns(false);
              setWorkflowFilter(event.target.value);
            }}
          >
            <option value="all">모든 상태</option>
            <option value="not_started">진행 전</option>
            <option value="in_progress">진행 중</option>
            <option value="waiting">대기 중</option>
          </select>
        </label>
        <button
          type="button"
          className="text-button focus-visible-control"
          disabled={fetching}
          onClick={() => {
            void reload();
            void checkIns.refresh();
          }}
        >
          {fetching ? <Spinner /> : <RefreshCw aria-hidden="true" />} 다시
          불러오기
        </button>
        {checkIns.unavailable && (
          <p role="status">{deadlineFollowupCopy.loadProblem}</p>
        )}
      </div>
      <p className="sr-only" role="status">
        {fetching || loading
          ? "일감을 확인하고 있어요."
          : `${visible.length}개 · ${checking ? deadlineFollowupCopy.title : filter === "today" ? "오늘 마감인 일" : filter === "overdue" ? "마감 시각이 지난 일" : "완료하지 않은 모든 일"}`}
      </p>
      {error && (
        <p className="inline-alert" role="alert">
          {error}{" "}
          {!fetching && (
            <button
              className="text-button focus-visible-control"
              type="button"
              onClick={() => void reload()}
            >
              다시 불러오기
            </button>
          )}
        </p>
      )}
      {filterActive && (
        <p className="home-direct-tasks__active-scope">
          {text.taskFilterLabel(
            [
              filter === "today"
                ? "오늘"
                : filter === "overdue"
                  ? "기한 지남"
                  : "전체",
              workflowFilter === "not_started"
                ? "진행 전"
                : workflowFilter === "in_progress"
                  ? "진행 중"
                  : workflowFilter === "waiting"
                    ? "대기 중"
                    : "",
            ]
              .filter(Boolean)
              .join(" · "),
          )}
        </p>
      )}
      {grouping === "assignee" && sharedVisibleCount > 0 && (
        <p className="home-direct-tasks__active-scope">
          {text.sharedGroupingNote(sharedVisibleCount)}
        </p>
      )}
      <div className="home-direct-tasks__groups" ref={rows}>
        {groups.map(([label, items]) => (
          <section
            className="mobile-task-group"
            key={label}
            aria-label={label || undefined}
          >
            {label && (
              <h3>
                {grouping === "date" && label !== "기한 없음"
                  ? new Intl.DateTimeFormat("ko-KR", {
                      timeZone: "Asia/Seoul",
                      month: "long",
                      day: "numeric",
                      weekday: "short",
                    }).format(new Date(`${label}T00:00:00+09:00`))
                  : label}
                <span>{items.length}개</span>
              </h3>
            )}
            <ul>
              {items.map((task) => {
                const shared = taskAssignees(task.assigneeName).length > 1;
                const candidate = checkInById.get(task.id);
                const checkIn =
                  candidate?.version === task.version &&
                  task.status === "open" &&
                  task.workflowState !== "waiting" &&
                  task.dueAt &&
                  task.assigneeName
                    ? candidate
                    : undefined;
                const rowId = `mobile-task-${encodeURIComponent(label)}-${task.id}`;
                const editorItem =
                  openedCheckIn?.taskId === task.id ? openedCheckIn : checkIn;
                return (
                  <li key={task.id}>
                    <div
                      className="mobile-task-row"
                      onKeyDown={(event) => {
                        if (
                          event.isDefaultPrevented() ||
                          event.nativeEvent.isComposing ||
                          event.altKey ||
                          event.ctrlKey ||
                          event.metaKey ||
                          event.shiftKey
                        ) {
                          return;
                        }
                        const from = event.target;
                        if (!(from instanceof HTMLButtonElement)) return;
                        const nextSelector =
                          event.key === "ArrowRight" &&
                          from.matches(".mobile-task-row__complete")
                            ? ".mobile-task-row__open"
                            : event.key === "ArrowLeft" &&
                                from.matches(".mobile-task-row__open")
                              ? ".mobile-task-row__complete"
                              : null;
                        if (!nextSelector) return;
                        const next =
                          event.currentTarget.querySelector<HTMLButtonElement>(
                            nextSelector,
                          );
                        if (!next || next.disabled) return;
                        event.preventDefault();
                        next.focus();
                      }}
                    >
                      <button
                        type="button"
                        className="mobile-task-row__complete focus-visible-control"
                        aria-label={`${task.title} 완료하기`}
                        disabled={Boolean(pending)}
                        onClick={(event) =>
                          void complete(task, event.currentTarget)
                        }
                      >
                        {pending === task.id ? (
                          <Spinner />
                        ) : (
                          <span
                            className="mobile-task-row__circle"
                            aria-hidden="true"
                          />
                        )}
                      </button>
                      <button
                        type="button"
                        className="mobile-task-row__open focus-visible-control"
                        aria-expanded={expanded === `${label}:${task.id}`}
                        aria-controls={`mobile-task-${encodeURIComponent(label)}-${task.id}`}
                        onClick={() => {
                          setOpenedCheckIn(checkIn);
                          setExpanded(
                            expanded === `${label}:${task.id}`
                              ? undefined
                              : `${label}:${task.id}`,
                          );
                        }}
                      >
                        <strong>{task.title}</strong>
                        <span>
                          {/* Everything the group heading doesn't already say: under 담당자별 the
                              owner, under 일자별 the day, so only the time is left to add. */}
                          {[
                            workflowLabel(task),
                            grouping !== "assignee" &&
                              (task.assigneeName || "담당자 미정"),
                            grouping !== "date"
                              ? dueLabel(task.dueAt)
                              : task.dueAt && dueTimeLabel(task.dueAt),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                          {task.parentTaskId ? " · 하위 일감" : ""}
                          {task.dueAt &&
                            new Date(task.dueAt).getTime() < now.getTime() && (
                              <span className="mobile-task-row__overdue">
                                {" "}
                                · {text.overdue}
                              </span>
                            )}
                          {checkIn && (
                            <span className="deadline-followup-hint">
                              {" "}
                              · {deadlineFollowupCopy.title}
                            </span>
                          )}
                          {shared && (
                            <span className="home-direct-tasks__shared">
                              {text.sharedTask}
                            </span>
                          )}
                        </span>
                        <ChevronDown aria-hidden="true" />
                      </button>
                    </div>
                    {expanded === `${label}:${task.id}` && (
                      <div
                        className="mobile-task-detail"
                        id={`mobile-task-${encodeURIComponent(label)}-${task.id}`}
                      >
                        {shared && <p>{text.sharedTaskHint}</p>}
                        {editorItem && followups && (
                          <DeadlineFollowupEditor
                            key={
                              editorItem.assignmentId + ":" + editorItem.version
                            }
                            current={
                              checkIn?.version === editorItem.version &&
                              checkIn?.assignmentId === editorItem.assignmentId
                            }
                            item={editorItem}
                            task={task}
                            actions={followups}
                            onFinish={(message) => {
                              if (!mounted.current) return;
                              const detail = document.getElementById(rowId);
                              if (
                                detail &&
                                (detail.contains(document.activeElement) ||
                                  document.activeElement === document.body)
                              ) {
                                detail.previousElementSibling
                                  ?.querySelector<HTMLButtonElement>(
                                    ".mobile-task-row__open",
                                  )
                                  ?.focus({ preventScroll: true });
                              }
                              checkIns.withdraw(task.id);
                              setOpenedCheckIn((previous) =>
                                previous?.taskId === task.id
                                  ? undefined
                                  : previous,
                              );
                              setCheckInNotice({ id: task.id, message });
                              void checkIns.refresh();
                            }}
                          />
                        )}
                        {checkInNotice?.id === task.id && (
                          <p role="status">{checkInNotice.message}</p>
                        )}
                        {task.workflowState === "waiting" &&
                          task.waitingReason && (
                            <p className="home-direct-tasks__waiting">
                              대기 사유: {task.waitingReason}
                            </p>
                          )}
                        {task.notes ? (
                          <div className="mobile-task-detail__notes">
                            <LinkifiedText text={task.notes} />
                          </div>
                        ) : (
                          <p>설명이 없어요. 수정에서 추가할 수 있어요.</p>
                        )}
                        <div className="mobile-task-detail__actions">
                          <button
                            type="button"
                            className="secondary-button focus-visible-control"
                            onClick={() => onEdit(task)}
                          >
                            <Pencil aria-hidden="true" />
                            수정하기
                          </button>
                          <button
                            type="button"
                            className="primary-button focus-visible-control"
                            disabled={Boolean(pending)}
                            onClick={(event) =>
                              void complete(task, event.currentTarget)
                            }
                          >
                            <Check aria-hidden="true" />
                            {pending === task.id ? "저장 중" : "완료하기"}
                          </button>
                        </div>
                        <TaskTicketPrompt
                          task={task}
                          linkedItem={recentInflow?.find(
                            (item) => item.promotedTaskId === task.id,
                          )}
                          revealSavedDraft
                        />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      {loaded && !fetching && !visible.length && (
        <p className="mobile-task-queue__empty">
          {workflowFilter !== "all"
            ? text.taskFilterEmpty
            : filter === "today"
              ? "오늘 마감인 일이 없어요. 전체에서 다른 일을 확인해 보세요."
              : filter === "overdue"
                ? "기한이 지난 일이 없어요."
                : "남은 일이 없어요."}
        </p>
      )}
    </section>
  );
}

function dueTimeLabel(dueAt: string) {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(dueAt));
}

function dueLabel(dueAt: string | null) {
  return dueAt
    ? new Intl.DateTimeFormat("ko-KR", {
        timeZone: "Asia/Seoul",
        // "12월 8일 오전 10:52", the same words the cards and requests use.
        month: "long",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }).format(new Date(dueAt))
    : "기한 없음";
}

function workflowLabel(task: Task): string {
  if (task.status === "completed") return "완료";
  return task.workflowState === "waiting"
    ? "대기 중"
    : task.workflowState === "in_progress"
      ? "진행 중"
      : "진행 전";
}
