import { requestStudioCopy as studio } from "../copy/requestStudio";
import { useMobileLayout } from "../useMobileLayout";
import { flushSync } from "react-dom";
import { MobileTaskQueue } from "./MobileTaskQueue";
import { useSheetDragToClose } from "./useSheetDragToClose";
import {
  appleKeyboard,
  shortcutLabel,
  type Shortcut,
} from "../keyboardShortcuts";
import type { HomeAppearance } from "../homeAppearance";
import { homeAppearanceCopy as modeText } from "../copy/homeAppearance";
import { TaskSelectionControl } from "./TaskSelectionControl";
import {
  AlertTriangle,
  X,
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Cloud,
  Ellipsis,
  Clock3,
  ListTodo,
  MessageSquare,
  Mic,
  Pencil,
  Sparkles,
} from "lucide-react";
import {
  type Dispatch,
  Fragment,
  type ReactNode,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type { AgentJob, ConversationMessage } from "../api/agent";
import { type HomeSnapshot, type Recommendation } from "../api/home";
import {
  type DeadlineFollowupActions,
  type ScheduleEntry,
  type Task,
} from "../api/planning";
import {
  type Project,
  type WeeklyProjectReport,
  type WeeklyReport,
} from "../api/projects";
import { type ProjectInflowItem } from "../api/googleChat";
import { type GmailInflowCandidate } from "../api/gmailInflow";
import { copy } from "../copy";
import { workspaceActionCopy } from "../copy/workspaceActions";
import { workspaceNextActionCopy } from "../copy/workspaceNextActions";
import { homeWorkBriefCopy as workBriefText } from "../copy/homeWorkBrief";
import { selectHomeUrgentBug } from "../homeWorkBrief";
import { homeInflowByReceivedDate } from "../home-inflow-dates";
import { registerMobileBackHandler } from "../mobileBack";
import {
  homeBriefPeriodForHour,
  type HomeBriefPeriod,
} from "../homeBriefPeriod";
import { upcomingHomeSchedules } from "../homeSchedule";
import {
  deadlineAttentionTasks,
  taskDueState,
  type TaskDueState,
} from "../planningDue";
import {
  SkeletonBlock,
  SkeletonGroup,
  useDelayedSkeleton,
} from "./ContentSkeleton";
import { LinkifiedText } from "./ExternalTextLink";
import { AssistantWorking } from "./AssistantActivity";
import { HomeChatEntry, type HomeChatDraft } from "./HomeChatEntry";
import {
  HomeInflowReview,
  isNewHomeInflow,
  type HomeAssignmentFeedback,
  type HomeBriefReviewRequest,
  type MarkInflowsSeen,
} from "./HomeInflowReview";
import { AssistantBriefFeed } from "./AssistantBriefFeed";
import { buildAssistantBrief } from "../assistantBrief";
import { assistantBriefCopy as briefText } from "../copy/assistantBrief";
import {
  MobileAssistantHeader,
  MobileAssistantShortcuts,
  type AssistantShortcut,
} from "./MobileAssistantStart";
import { mobileAssistantHomeCopy as mobileText } from "../copy/mobileAssistantHome";
import {
  GmailInflowReview,
  type PromoteGmailInflowInput,
} from "./GmailInflowReview";
import {
  savedHomeAssignmentDecision,
  type PromoteInflowInput,
} from "./ProjectInflowPanel";
import { filterMobileTasks } from "../mobileTaskView";
import { HomeAttention } from "./HomeAttention";
import { TodayStrip, todaysRemaining } from "./TodayStrip";
import { focusWorkspaceActionTarget } from "./WorkspaceNextAction";
import "./homeWorkBrief.css";
import "./homeFocusWorkspace.css";
import "./mobileAssistantHome.css";
import { Spinner } from "./Spinner";

type HomeWorkView =
  "requests" | "today" | "schedule" | "mail" | "reports" | "decisions";
/** Left to right as the desk offers them: a swap slides the way the user travels along this line. */
const deskViewOrder: readonly HomeWorkView[] = [
  "requests",
  "today",
  "schedule",
  "mail",
  "reports",
  "decisions",
];

type HomeWorkspaceProps = {
  appearance?: HomeAppearance;
  onToggleAppearance?(): void;
  modeShortcut?: Shortcut | null;
  composerRef?: RefObject<HTMLInputElement | null>;
  connectionNotice?: ReactNode;
  /** Names of connections that stopped syncing (e.g. Google Calendar, Gmail). */
  connectionIssues?: readonly string[];
  onRequestOpenHandled?(id: number): void;
  requestOpenRequest?: number;
  todayOpenRequest?: number;
  inlineConversation?: ReactNode;
  onInlineChatSelected?(selected: boolean): void;
  onCloseInlineConversation?(): void;
  scheduledOpenRequest?: number;
  scheduledWork?: (inline?: boolean, active?: boolean) => ReactNode;
  completionReviews?: (
    onPendingCountChange: (label: string | undefined) => void,
    inline?: boolean,
  ) => ReactNode;
  highlightedCompletionReviewId?: string;
  deliveryFailureCount: number;
  onOpenDeliveryHistory(): void;
  suppressDecisionSuggestions?: boolean;
  onLoadAllTasks?(): Promise<Task[]>;
  followups?: DeadlineFollowupActions;
  registeredTasks?: Task[];
  onRegistrationListed?(id: string): void;
  snapshot: HomeSnapshot | undefined;
  loading: boolean;
  error: string | undefined;
  assistantReady: boolean;
  homeChatDraft: HomeChatDraft;
  setHomeChatDraft: Dispatch<SetStateAction<HomeChatDraft>>;
  onOpenConversationHistory(): void;
  onOpenAssistant(): void;
  onOpenPlanning(): void;
  onSendAssistant(text: string, clientMessageId: string): Promise<boolean>;
  onCompleteTask(task: Task): Promise<void>;
  onLoadAssistantTask(task: Pick<Task, "id" | "projectId">): Promise<Task>;
  onEditTask(task: Task): void;
  onEditSchedule(entry: ScheduleEntry): void;
  onOpenPlanningTask(task: Task): void | Promise<void>;
  onOpenTask(task: Pick<Task, "id" | "projectId">): void | Promise<void>;
  onOpenProject(
    project: Pick<Project, "id" | "workspaceId">,
  ): void | Promise<void>;
  onOpenSchedule(
    entry: Pick<ScheduleEntry, "id" | "startsAt">,
  ): void | Promise<void>;
  onOpenDecisionInbox(): void;
  onOpenMeetings(): void;
  onOpenSettings(): void;
  onDecideRecommendation(
    recommendation: Recommendation,
    decision: "approve" | "defer",
  ): Promise<boolean>;
  inflowSaving: boolean;
  assignmentFeedback?: HomeAssignmentFeedback;
  onPromoteInflow(
    item: ProjectInflowItem,
    input: PromoteInflowInput,
  ): Promise<void>;
  onDismissInflow(
    item: ProjectInflowItem,
    input?: { reason?: string; replyToSource?: boolean; markSeen?: boolean },
  ): Promise<void>;
  onRetryInflowAnalysis(item: ProjectInflowItem): Promise<void>;
  onMarkInflowsSeen?: MarkInflowsSeen;
  onReviewInflowChange?(item: ProjectInflowItem): void;
  gmailInflowItems: GmailInflowCandidate[];
  gmailInflowProjects: Project[];
  gmailInflowLoading: boolean;
  gmailInflowLoadingMore: boolean;
  gmailInflowLoadMoreError: boolean;
  gmailInflowHasMore: boolean;
  gmailInflowError: string | undefined;
  gmailInflowSavingId: string | undefined;
  onReloadGmailInflow(): void | Promise<void>;
  onLoadMoreGmailInflow(): void | Promise<void>;
  onPromoteGmailInflow(
    candidate: GmailInflowCandidate,
    input: PromoteGmailInflowInput,
  ): Promise<void>;
  onDismissGmailInflow(candidate: GmailInflowCandidate): Promise<void>;
  onDeferGmailInflow(
    candidate: GmailInflowCandidate,
    revisitAt: string,
  ): Promise<void>;
  onRetryGmailInflowAnalysis(candidate: GmailInflowCandidate): Promise<void>;
};

export function HomeWorkspace({
  appearance = "classic",
  onToggleAppearance,
  modeShortcut,
  composerRef,
  connectionNotice,
  connectionIssues = [],
  onOpenSettings,
  requestOpenRequest,
  todayOpenRequest,
  onRequestOpenHandled,
  scheduledWork,
  scheduledOpenRequest,
  inlineConversation,
  onInlineChatSelected,
  onCloseInlineConversation,
  completionReviews,
  highlightedCompletionReviewId,
  deliveryFailureCount,
  onOpenDeliveryHistory,
  suppressDecisionSuggestions = false,
  onLoadAllTasks,
  followups,
  registeredTasks,
  onRegistrationListed,
  snapshot,
  loading,
  error,
  assistantReady,
  homeChatDraft,
  setHomeChatDraft,
  onOpenConversationHistory,
  onOpenAssistant,
  onOpenPlanning,
  onSendAssistant,
  onCompleteTask,
  onLoadAssistantTask,
  onEditTask,
  onEditSchedule,
  onOpenPlanningTask,
  onOpenTask,
  onOpenProject,
  onOpenSchedule,
  onDecideRecommendation,
  inflowSaving,
  assignmentFeedback,
  onPromoteInflow,
  onDismissInflow,
  onMarkInflowsSeen,
  onRetryInflowAnalysis,
  onReviewInflowChange,
  gmailInflowItems,
  gmailInflowProjects,
  gmailInflowLoading,
  gmailInflowLoadingMore,
  gmailInflowLoadMoreError,
  gmailInflowHasMore,
  gmailInflowError,
  gmailInflowSavingId,
  onReloadGmailInflow,
  onLoadMoreGmailInflow,
  onPromoteGmailInflow,
  onDismissGmailInflow,
  onDeferGmailInflow,
  onRetryGmailInflowAnalysis,
}: HomeWorkspaceProps) {
  const focused = appearance === "assistant";
  const shortcutHint = modeShortcut
    ? shortcutLabel(modeShortcut, appleKeyboard())
    : undefined;
  const [completionReviewCountLabel, setCompletionReviewCountLabel] =
    useState<string>();
  const mobile = useMobileLayout();
  const mobileAssistant = mobile && focused;
  const [phoneReport, setPhoneReport] = useState<
    AssistantShortcut | "chat" | Exclude<HomeWorkView, "today" | "requests">
  >();
  // On the phone the chip row folds while the reader scrolls down a list and comes back on
  // the way up, so the fixed controls above the composer don't crowd out the content.
  const [chipsTucked, setChipsTucked] = useState(false);
  useEffect(() => {
    setChipsTucked(false);
    if (!mobileAssistant) return;
    const last = new WeakMap<object, number>();
    let tucked = false;
    let settleUntil = 0;
    const onScroll = (event: Event) => {
      const target =
        event.target === document ? document.scrollingElement : event.target;
      if (
        !(target instanceof HTMLElement) ||
        target.closest(".home-focus-bar, .home-assistant-entry")
      )
        return;
      const top = target.scrollTop;
      const anchor = last.get(target);
      // Touch scrolling arrives a few pixels at a time, so distance is measured from where the
      // current direction began. Folding the row resizes the list and can nudge its scroll
      // position; that echo is ignored so the row doesn't flap.
      if (anchor === undefined || performance.now() < settleUntil) {
        last.set(target, top);
        return;
      }
      const delta = top - anchor;
      if (tucked ? delta > 0 : delta < 0) {
        last.set(target, top);
        return;
      }
      const next =
        !tucked && delta >= 16 && top > 48
          ? true
          : tucked && (delta <= -24 || top <= 8)
            ? false
            : tucked;
      if (next === tucked) return;
      last.set(target, top);
      tucked = next;
      settleUntil = performance.now() + 400;
      setChipsTucked(next);
    };
    document.addEventListener("scroll", onScroll, {
      capture: true,
      passive: true,
    });
    return () =>
      document.removeEventListener("scroll", onScroll, { capture: true });
  }, [mobileAssistant, phoneReport]);
  const mobileStart = mobileAssistant && !phoneReport;
  const hasChat = Boolean(inlineConversation);
  // On the desk the conversation replaces the briefing column whenever one is open.
  const deskChat = focused && !mobileAssistant && hasChat;
  useLayoutEffect(() => {
    onInlineChatSelected?.(
      (mobileAssistant && phoneReport === "chat") || deskChat,
    );
  }, [onInlineChatSelected, mobileAssistant, phoneReport, deskChat]);
  useLayoutEffect(() => {
    if (hasChat) setPhoneReport("chat");
    else
      setPhoneReport((previous) =>
        previous === "chat" ? undefined : previous,
      );
  }, [hasChat]);
  const linkedRead = useRef(0);
  const [linked, setLinked] = useState<{
    id: string;
    task?: Task;
    failed?: boolean;
  }>();
  const latestLinkedTask =
    linked?.task &&
    [
      linked.task,
      ...(snapshot?.tasks ?? []),
      ...(registeredTasks ?? []),
    ].reduce(
      (latest, entry) =>
        entry.id === latest.id && entry.version > latest.version
          ? entry
          : latest,
      linked.task,
    );
  function clearLinkedTask() {
    ++linkedRead.current;
    setLinked(undefined);
  }
  async function readLinkedTask(id: string) {
    const sequence = ++linkedRead.current;
    setLinked({ id });
    try {
      const task = await onLoadAssistantTask({ id, projectId: null });
      if (sequence === linkedRead.current) setLinked({ id, task });
    } catch {
      if (sequence === linkedRead.current) setLinked({ id, failed: true });
    }
  }
  useEffect(
    () => () => {
      ++linkedRead.current;
    },
    [],
  );
  const reportBody = useRef<HTMLDivElement>(null);
  const reportSheet = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (reportBody.current) reportBody.current.scrollTop = 0;
  }, [phoneReport]);
  const [phoneGroup, setPhoneGroup] = useState<{
    kind: "new" | "existing" | "uncertain";
    count: number;
  }>({ kind: "new", count: 0 });
  const changePhoneGroup = useCallback(
    (kind: "new" | "existing" | "uncertain", count: number) =>
      setPhoneGroup((old) =>
        old.kind === kind && old.count === count ? old : { kind, count },
      ),
    [],
  );
  // The new-request chip opens the full list; the two-item summary is one tap away ("요약만 보기").
  const [phoneListOpen, setPhoneListOpen] = useState(true);
  const [phoneTabRequest, setPhoneTabRequest] = useState<{
    tab: "new" | "completion";
    sequence: number;
  }>();
  const [queueTodayCount, setQueueTodayCount] = useState<number>();
  const phoneReturnId = useRef("mobile-assistant-new");
  const restorePhoneFocus = useRef(false);
  const [completingTaskId, setCompletingTaskId] = useState<string>();
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([]);
  const [highlightedHomeTaskId, setHighlightedHomeTaskId] = useState<string>();
  const [overviewFocusTarget, setOverviewFocusTarget] = useState<"tasks">();
  const [requestedView, setWorkView] = useState<HomeWorkView>("requests");
  const modeSwitchRef = useRef<HTMLButtonElement>(null);
  const previousAppearance = useRef(appearance);
  useLayoutEffect(() => {
    if (previousAppearance.current === appearance) return;
    previousAppearance.current = appearance;
    if (mobileAssistant) setPhoneReport(undefined);
    const current = document.activeElement;
    if (!current || current === document.body || current.closest("[hidden]")) {
      modeSwitchRef.current?.focus({ preventScroll: true });
    }
  }, [appearance, mobileAssistant]);
  const activatedToday = useRef(false);
  const [scheduleNow, setScheduleNow] = useState(() => new Date());
  const [todayRequest, setTodayRequest] = useState(0);
  const [overdueRequest, setOverdueRequest] = useState(0);
  const handledTodayOpen = useRef<number>(0);
  useEffect(() => {
    if (!todayOpenRequest || handledTodayOpen.current === todayOpenRequest)
      return;
    handledTodayOpen.current = todayOpenRequest;
    setPhoneReport("today");
    setDeskCanvas(true);
    activatedToday.current = true;
    setWorkView("today");
    setTodayRequest((previous) => previous + 1);
    setHighlightedHomeTaskId(undefined);
    setOverviewFocusTarget(undefined);
    onRequestOpenHandled?.(todayOpenRequest);
  }, [todayOpenRequest, onRequestOpenHandled]);
  const [recommendationAnnouncement, setRecommendationAnnouncement] =
    useState("");
  const highlightedHomeTaskRef = useRef<HTMLLIElement | null>(null);
  const taskSectionRef = useRef<HTMLElement | null>(null);
  const fallbackInput = useRef<HTMLInputElement>(null);
  const briefQuestionInput = composerRef ?? fallbackInput;
  const moreRef = useRef<HTMLDetailsElement>(null);
  const moreSummaryRef = useRef<HTMLElement>(null);
  const [briefReviewRequest, setBriefReviewRequest] =
    useState<HomeBriefReviewRequest>();
  const [reviewing, setReviewing] = useState(false);
  // The desk keeps its work area open: the request list is the home, not a panel opened from it.
  const [deskCanvas, setDeskCanvas] = useState(true);
  useLayoutEffect(() => {
    if (requestOpenRequest || highlightedCompletionReviewId) {
      setPhoneListOpen(true);
      setPhoneTabRequest(undefined);
      setWorkView("requests");
      setPhoneReport(highlightedCompletionReviewId ? "completion" : "new");
      setDeskCanvas(true);
    }
  }, [requestOpenRequest, highlightedCompletionReviewId]);
  useEffect(() => {
    if (!mobileAssistant || !scheduledOpenRequest) return;
    setPhoneReport("scheduled");
    phoneReturnId.current = "mobile-assistant-scheduled";
    onRequestOpenHandled?.(scheduledOpenRequest);
  }, [mobileAssistant, scheduledOpenRequest, onRequestOpenHandled]);
  useLayoutEffect(() => {
    if (!mobileStart || !restorePhoneFocus.current) return;
    restorePhoneFocus.current = false;
    (
      document.getElementById(phoneReturnId.current) ??
      document.getElementById("mobile-assistant-new")
    )?.focus({ preventScroll: true });
  }, [mobileStart]);

  useSheetDragToClose(
    reportSheet,
    Boolean(mobileAssistant && phoneReport),
    () => returnToPhoneStart(),
  );
  function returnToPhoneStart() {
    clearLinkedTask();
    restorePhoneFocus.current = true;
    if (phoneReport === "chat") onCloseInlineConversation?.();
    setPhoneReport(undefined);
    setWorkView("requests");
    setBriefReviewRequest(undefined);
  }
  function openPhoneWork(key: AssistantShortcut) {
    clearLinkedTask();
    if (key === "new") setPhoneListOpen(true);
    phoneReturnId.current = `mobile-assistant-${key}`;
    setPhoneReport(key);
    setBriefReviewRequest(undefined);
    if (key === "scheduled") return;
    if (key === "today") {
      setWorkView("today");
      setTodayRequest((n) => n + 1);
      if (!onLoadAllTasks) setOverviewFocusTarget("tasks");
    } else {
      setWorkView("requests");
      setPhoneTabRequest((last) => ({
        tab: key,
        sequence: (last?.sequence ?? 0) + 1,
      }));
    }
  }
  function openPhoneItem(itemId: string, returnId: string) {
    clearLinkedTask();
    setPhoneListOpen(true);
    setPhoneTabRequest(undefined);
    setPhoneReport("new");
    setWorkView("requests");
    phoneReturnId.current = returnId;
    setBriefReviewRequest({ itemId });
  }
  function openDeskItem(item: ProjectInflowItem) {
    clearLinkedTask();
    setDeskCanvas(true);
    setWorkView("requests");
    setBriefReviewRequest({ itemId: item.id });
  }
  function openDeskTab(tab: "new" | "completion") {
    clearLinkedTask();
    setDeskCanvas(true);
    setWorkView("requests");
    setBriefReviewRequest(undefined);
    setPhoneTabRequest((last) => ({
      tab,
      sequence: (last?.sequence ?? 0) + 1,
    }));
  }
  function closeDeskCanvas() {
    // Nothing to close on the desk any more: leaving a view goes back to the request list.
    swapDeskView(
      "requests",
      () => setBriefReviewRequest(undefined),
      focusRequestList,
    );
  }
  // Back on the request list, focus lands where the work is: the open request's row, else its tab.
  function focusRequestList() {
    const list = document.getElementById("home-focus-requests");
    (
      list?.querySelector<HTMLElement>(
        '.home-inflow-review__queue-item[aria-pressed="true"]',
      ) ??
      list?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]') ??
      document.getElementById("home-assistant-command")
    )?.focus({ preventScroll: true });
  }
  /**
   * The desk swaps one view for another in place: only the work surface moves, in the direction of
   * travel, while the summary, alerts and the day strip stay still. Without View Transitions, or
   * with reduced motion, the swap is instant. `afterSwap` runs once the new view is in the page.
   */
  function swapDeskView(
    next: HomeWorkView,
    update?: () => void,
    afterSwap?: () => void,
  ) {
    const run = () => {
      setWorkView(next);
      update?.();
    };
    const start = (
      document as Document & {
        startViewTransition?(update: () => void): {
          ready: Promise<void>;
          updateCallbackDone: Promise<void>;
          finished: Promise<void>;
        };
      }
    ).startViewTransition;
    if (
      !focused ||
      mobile ||
      next === workView ||
      !start ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      run();
      if (afterSwap) requestAnimationFrame(afterSwap);
      return;
    }
    const root = document.documentElement;
    root.dataset.deskSwap =
      deskViewOrder.indexOf(next) > deskViewOrder.indexOf(workView)
        ? "forward"
        : "back";
    const transition = start.call(document, () => flushSync(run));
    transition.ready.catch(() => undefined);
    void transition.updateCallbackDone.then(() => afterSwap?.());
    void transition.finished
      .catch(() => undefined)
      .then(() => {
        delete root.dataset.deskSwap;
      });
  }
  const initialLoading = loading && snapshot === undefined;
  const skeletonVisible = useDelayedSkeleton(initialLoading);
  const showingSkeleton = initialLoading || skeletonVisible;
  const upcomingSchedule = useMemo(
    () => upcomingHomeSchedules(snapshot?.schedule ?? [], scheduleNow),
    [scheduleNow, snapshot?.schedule],
  );
  const nextSchedule = upcomingSchedule[0];
  const todayEntries = useMemo(
    () => todaysRemaining(upcomingSchedule, scheduleNow),
    [upcomingSchedule, scheduleNow],
  );
  const verifiedIncident = useMemo(
    () =>
      error || !snapshot ? undefined : selectHomeUrgentBug(snapshot.inflow),
    [error, snapshot],
  );
  const newPhoneRequests = useMemo(
    () =>
      mobileAssistant ? snapshot?.inflow.filter(isNewHomeInflow) : undefined,
    [mobileAssistant, snapshot?.inflow],
  );
  const phonePlanBrief = useMemo(() => {
    if (!newPhoneRequests?.length || error || reviewing) return undefined;
    // Use the queue’s received order and reread any edited draft when returning from review.
    const ordered = homeInflowByReceivedDate(newPhoneRequests);
    const decisions = ordered.map(savedHomeAssignmentDecision);
    const ready = decisions.filter((d) => d?.kind === "ready").length;
    const judgment = decisions.filter((d) => d?.kind === "judgment").length;
    if (!ready && !judgment) return undefined;
    const examples = (["ready", "judgment"] as const).flatMap((kind) => {
      const i = decisions.findIndex((d) => d?.kind === kind);
      if (i < 0) return [];
      const field = decisions[i]?.missing[0];
      return [
        {
          kind,
          item: ordered[i],
          description:
            kind === "ready"
              ? mobileText.readyExample
              : field
                ? mobileText.needsField(
                    studio.fields[field],
                    field === "basis" || field === "replies",
                  )
                : mobileText.judgmentExample,
        },
      ];
    });
    return { summary: mobileText.newSummary(ready, judgment), examples };
  }, [newPhoneRequests, error, reviewing]);
  const offerRequestBrief =
    mobileAssistant &&
    phoneReport === "new" &&
    phoneGroup.kind === "new" &&
    Boolean(phonePlanBrief) &&
    !reviewing &&
    !assignmentFeedback &&
    !linked;
  const phoneBriefOnly = offerRequestBrief && !phoneListOpen;
  const assistantBrief = useMemo(() => {
    if (!focused || !snapshot || error) return undefined;
    return buildAssistantBrief(
      snapshot.inflow.filter(isNewHomeInflow),
      verifiedIncident,
      savedHomeAssignmentDecision,
    );
    // Reread saved drafts whenever a review closes or the canvas changes what is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    focused,
    snapshot,
    error,
    verifiedIncident,
    reviewing,
    deskCanvas,
    phoneReport,
  ]);
  const hour = scheduleNow.getHours();
  const greeting =
    hour < 12
      ? copy.home.morningGreeting
      : hour < 18
        ? copy.home.afternoonGreeting
        : copy.home.eveningGreeting;
  const scheduleCount = upcomingSchedule.length;
  const taskCount = snapshot?.tasks.length ?? 0;
  // The 할 일 view's summary: how the work is moving, since today's and overdue counts already
  // show in the day strip and the alerts.
  const taskProgress = useMemo(() => {
    const open = (snapshot?.tasks ?? []).filter(
      (task) => task.status === "open",
    );
    return {
      inProgress: open.filter((task) => task.workflowState === "in_progress")
        .length,
    };
  }, [snapshot?.tasks]);
  const todayTasks = useMemo(
    () =>
      filterMobileTasks(
        [
          ...new Map(
            [...(snapshot?.tasks ?? []), ...(snapshot?.dueTasks ?? [])].map(
              (task) => [task.id, task] as const,
            ),
          ).values(),
        ],
        "today",
        scheduleNow,
      ),
    [snapshot?.tasks, snapshot?.dueTasks, scheduleNow],
  );
  const overdueTasks = useMemo(
    () =>
      filterMobileTasks(
        [
          ...new Map(
            [...(snapshot?.tasks ?? []), ...(snapshot?.dueTasks ?? [])].map(
              (task) => [task.id, task] as const,
            ),
          ).values(),
        ],
        "overdue",
        scheduleNow,
      ),
    [snapshot?.tasks, snapshot?.dueTasks, scheduleNow],
  );
  const briefPeriod = homeBriefPeriodForHour(scheduleNow.getHours());
  const dueTasks = useMemo(
    () => deadlineAttentionTasks(snapshot?.dueTasks ?? []),
    [snapshot?.dueTasks],
  );
  const weeklyPriorityTasks = useMemo(
    () => selectWeeklyPriorityTasks(snapshot?.weeklyReports ?? [], dueTasks),
    [dueTasks, snapshot?.weeklyReports],
  );
  const remainingDueTasks = useMemo(() => {
    const priorityTaskIds = new Set(weeklyPriorityTasks.map((task) => task.id));
    return dueTasks.filter((task) => !priorityTaskIds.has(task.id));
  }, [dueTasks, weeklyPriorityTasks]);
  const showTaskPanel = showingSkeleton || taskCount > 0;
  const showReports = Boolean(snapshot?.weeklyReports.length);
  const showDecisions =
    !suppressDecisionSuggestions && Boolean(snapshot?.recommendations.length);
  const workView =
    mobileStart ||
    (requestedView === "decisions" && !showDecisions) ||
    (requestedView === "reports" && !showReports)
      ? "requests"
      : requestedView;
  useEffect(() => {
    if (!focused) return;
    return registerMobileBackHandler(() => {
      if (!modeSwitchRef.current?.getClientRects().length) return false;
      if (moreRef.current?.open) {
        moreRef.current.open = false;
        moreSummaryRef.current?.focus({ preventScroll: true });
        return true;
      }
      if (mobileAssistant) {
        if (mobileStart) return false;
        if (linked) {
          clearLinkedTask();
          return true;
        }
        returnToPhoneStart();
        return true;
      }
      if (workView === "requests") return false;
      setWorkView("requests");
      return true;
    }, 20);
  }, [
    focused,
    workView,
    mobileAssistant,
    mobileStart,
    linked,
    phoneReport,
    onCloseInlineConversation,
  ]);

  function openAssistantInput() {
    focusWorkspaceActionTarget(briefQuestionInput.current);
  }

  function selectAdditionalView(view: HomeWorkView) {
    clearLinkedTask();
    if (moreRef.current) moreRef.current.open = false;
    if (mobileAssistant && view !== "today" && view !== "requests") {
      phoneReturnId.current = "mobile-assistant-more";
      setPhoneReport(view);
    }
    swapDeskView(view);
    moreSummaryRef.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    setScheduleNow(new Date());
  }, [snapshot?.schedule]);

  useEffect(() => {
    const nextEnd = upcomingSchedule.reduce<number | undefined>(
      (nearest, entry) => {
        const endsAt = new Date(entry.endsAt).getTime();
        if (!Number.isFinite(endsAt)) return nearest;
        return nearest === undefined ? endsAt : Math.min(nearest, endsAt);
      },
      undefined,
    );
    if (nextEnd === undefined) return;
    const timeout = window.setTimeout(
      () => setScheduleNow(new Date()),
      Math.max(50, nextEnd - scheduleNow.getTime() + 50),
    );
    return () => window.clearTimeout(timeout);
  }, [scheduleNow, upcomingSchedule]);

  useEffect(() => {
    if (!overviewFocusTarget || workView !== "today") return;
    const element = highlightedHomeTaskRef.current ?? taskSectionRef.current;
    if (!element) return;
    element.scrollIntoView({ block: "start" });
    element.focus({ preventScroll: true });
    setOverviewFocusTarget(undefined);
  }, [overviewFocusTarget, workView]);

  useEffect(() => {
    const available = new Set(snapshot?.tasks.map((task) => task.id) ?? []);
    setSelectedTaskIds((ids) => ids.filter((id) => available.has(id)));
  }, [snapshot?.tasks]);

  async function completeSelectedTasks() {
    if (completingTaskId) return;
    const tasks =
      snapshot?.tasks.filter((task) => selectedTaskIds.includes(task.id)) ?? [];
    try {
      for (const task of tasks) {
        setCompletingTaskId(task.id);
        await onCompleteTask(task);
      }
    } finally {
      setCompletingTaskId(undefined);
    }
  }

  async function complete(task: Task) {
    if (completingTaskId) return;
    setCompletingTaskId(task.id);
    try {
      await onCompleteTask(task);
    } finally {
      setCompletingTaskId(undefined);
    }
  }

  const modeSwitch = onToggleAppearance ? (
    <button
      ref={modeSwitchRef}
      type="button"
      role="switch"
      aria-label={modeText.switchLabel}
      aria-checked={focused}
      className="home-appearance-switch focus-visible-control"
      aria-keyshortcuts={
        modeShortcut
          ? shortcutLabel(modeShortcut, appleKeyboard(), true)
          : undefined
      }
      title={
        shortcutHint ? `${modeText.toggle} · ${shortcutHint}` : modeText.toggle
      }
      onClick={onToggleAppearance}
    >
      <span className="home-appearance-switch__track" aria-hidden="true">
        <span />
      </span>
      <span className="home-appearance-switch__label">
        {modeText.switchLabel}
      </span>
      {focused && (
        <span aria-hidden="true" className="home-appearance-switch__short">
          {studio.shortMode}
        </span>
      )}
    </button>
  ) : null;
  const schedulePane = (
    <section
      id="home-focus-schedule"
      className={
        mobile && !focused
          ? "home-focus-panel mobile-home-next"
          : "home-focus-panel home-next-schedule"
      }
      aria-labelledby="next-schedule-title"
      hidden={
        focused ? workView !== "schedule" : !nextSchedule && !showingSkeleton
      }
    >
      <div className="home-section-heading">
        <h2 id="next-schedule-title">다음 일정</h2>
        {nextSchedule && (!mobile || focused) && (
          <span>{relativeScheduleTime(nextSchedule.startsAt)}</span>
        )}
      </div>
      <div className="home-schedule-surface">
        {showingSkeleton ? (
          <ScheduleSkeleton visible={skeletonVisible} />
        ) : nextSchedule ? (
          <ScheduleHighlight
            entry={nextSchedule}
            onOpen={() => void onOpenSchedule(nextSchedule)}
            onEdit={
              nextSchedule.source === "manual"
                ? () => onEditSchedule(nextSchedule)
                : undefined
            }
          />
        ) : (
          <p className="home-focus-empty">{modeText.scheduleEmpty}</p>
        )}
      </div>
      {focused && (
        <button
          type="button"
          className="secondary-button home-focus-planning focus-visible-control"
          onClick={onOpenPlanning}
        >
          {modeText.fullSchedule} <ChevronRight aria-hidden="true" />
        </button>
      )}
    </section>
  );
  const composer = (
    <div
      key="composer"
      id="home-focus-assistant"
      className="home-focus-panel home-assistant-entry"
      hidden={mobileAssistant && phoneReport === "chat"}
      onKeyDown={(event) => {
        if (
          !focused ||
          event.target !== briefQuestionInput.current ||
          event.key !== "Escape" ||
          event.nativeEvent.isComposing ||
          event.defaultPrevented
        )
          return;
        event.preventDefault();
        if (mobileAssistant) {
          document
            .getElementById(phoneReturnId.current)
            ?.focus({ preventScroll: true });
          return;
        }
        const page = event.currentTarget.closest(".home-page");
        focusWorkspaceActionTarget(
          page?.querySelector<HTMLElement>(
            ".assistant-desk__focus-option[data-view=today][aria-pressed=true], .home-focus-bar summary[data-selected], .home-inflow-review__queue-item[aria-pressed=true]",
          ) ?? page?.querySelector<HTMLElement>(".assistant-card"),
        );
      }}
    >
      <HomeChatEntry
        inputRef={briefQuestionInput}
        phoneStart={mobileAssistant}
        ready={assistantReady}
        draft={homeChatDraft}
        setDraft={setHomeChatDraft}
        onOpenHistory={onOpenConversationHistory}
        onSend={
          mobileAssistant
            ? async (value, id) => {
                const accepted = await onSendAssistant(value, id);
                if (accepted) setPhoneReport("chat");
                return accepted;
              }
            : onSendAssistant
        }
      />
    </div>
  );
  // Opened from a briefing card, the canvas shows that one request: no queue tabs, no way back to a list.
  const deskRequestOnly =
    focused &&
    !mobile &&
    deskCanvas &&
    workView === "requests" &&
    Boolean(briefReviewRequest);
  // After the undo window, the AI home reports an approval as one line in its briefing, unless the
  // request list is open in the canvas, which shows the result itself.
  const briefingLine =
    focused &&
    !mobile &&
    assignmentFeedback?.line &&
    !(deskCanvas && workView === "requests")
      ? assignmentFeedback
      : undefined;
  const destinations = (
    <div
      key="destinations"
      className="home-focus-bar"
      role="group"
      aria-label={mobileAssistant ? mobileText.shortcuts : modeText.views}
    >
      <div className="home-focus-bar__views">
        {mobileAssistant ? (
          <MobileAssistantShortcuts
            selected={phoneReport}
            hasScheduled={Boolean(scheduledWork)}
            counts={{
              new: newPhoneRequests?.length,
              today:
                queueTodayCount ?? (snapshot ? todayTasks.length : undefined),
              completion: completionReviewCountLabel,
            }}
            onOpen={openPhoneWork}
          />
        ) : null}
        {!mobileAssistant && scheduledWork && (
          <div className="home-inline-scheduled">{scheduledWork()}</div>
        )}
      </div>
      <div className="home-focus-bar__actions">
        <details
          className="home-focus-bar__more"
          ref={moreRef}
          // On the phone the menu is an action sheet: a tap on its scrim lands on <details> itself.
          onClick={(event) => {
            if (event.target === event.currentTarget)
              event.currentTarget.open = false;
          }}
          onBlur={(event) => {
            if (
              event.relatedTarget &&
              !event.currentTarget.contains(event.relatedTarget)
            )
              event.currentTarget.open = false;
          }}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || !event.currentTarget.open) return;
            event.preventDefault();
            event.currentTarget.open = false;
            moreSummaryRef.current?.focus({ preventScroll: true });
          }}
        >
          <summary
            id={mobileAssistant ? "mobile-assistant-more" : undefined}
            ref={moreSummaryRef}
            className="home-focus-bar__control focus-visible-control"
            data-selected={
              ["mail", "reports", "decisions"].includes(workView) || undefined
            }
          >
            <span>{modeText.more}</span>
            <ChevronDown aria-hidden="true" />
            <Ellipsis className="home-more-compact" aria-hidden="true" />
          </summary>
          <div className="home-focus-bar__more-items">
            {mobileAssistant && hasChat && phoneReport !== "chat" && (
              <button
                type="button"
                className="home-focus-bar__control focus-visible-control"
                onClick={() => {
                  if (moreRef.current) moreRef.current.open = false;
                  setPhoneReport("chat");
                }}
              >
                {mobileText.resumeChat}
              </button>
            )}
            {mobileAssistant && (
              <button
                type="button"
                className="home-focus-bar__control focus-visible-control"
                onClick={() => selectAdditionalView("schedule")}
              >
                {modeText.schedule}
              </button>
            )}
            <button
              type="button"
              className="home-focus-bar__control focus-visible-control"
              aria-pressed={workView === "mail"}
              aria-controls="home-focus-mail"
              onClick={() => selectAdditionalView("mail")}
            >
              들어온 메일 · {gmailInflowItems.length}개
            </button>
            {showReports && (
              <button
                type="button"
                className="home-focus-bar__control focus-visible-control"
                aria-pressed={workView === "reports"}
                aria-controls="home-focus-reports"
                onClick={() => selectAdditionalView("reports")}
              >
                이번 주 운영 리포트
              </button>
            )}
            {showDecisions && (
              <button
                type="button"
                className="home-focus-bar__control focus-visible-control"
                aria-pressed={workView === "decisions"}
                aria-controls="home-focus-decisions"
                onClick={() => selectAdditionalView("decisions")}
              >
                결정할 일
              </button>
            )}
            {mobileAssistant && (
              <button
                type="button"
                className="home-focus-bar__control home-focus-bar__more-close focus-visible-control"
                onClick={() => {
                  if (moreRef.current) moreRef.current.open = false;
                  moreSummaryRef.current?.focus({ preventScroll: true });
                }}
              >
                {mobileText.closeMore}
              </button>
            )}
          </div>
        </details>
      </div>
    </div>
  );
  const requestPane = (
    <div
      key="requests"
      id="home-focus-requests"
      className="home-focus-panel home-inflow-primary"
      hidden={
        mobileAssistant
          ? phoneReport !== "new" && phoneReport !== "completion"
          : focused && workView !== "requests"
      }
    >
      {mobileAssistant && (loading || inflowSaving) && (
        <AssistantWorking
          label={inflowSaving ? mobileText.reflecting : mobileText.reading}
        />
      )}
      {showingSkeleton && !mobileAssistant ? (
        <SkeletonGroup
          className="home-focus-loading"
          label={copy.home.loadingShort}
          visible={skeletonVisible}
        >
          <SkeletonBlock />
          <SkeletonBlock />
          <SkeletonBlock />
        </SkeletonGroup>
      ) : (
        (snapshot || completionReviews) && (
          <HomeInflowReview
            inlineListDisclosure={
              offerRequestBrief
                ? {
                    open: phoneListOpen,
                    toggle: () => setPhoneListOpen((value) => !value),
                  }
                : undefined
            }
            onInlineGroupChange={mobileAssistant ? changePhoneGroup : undefined}
            inlineReport={
              mobileAssistant
                ? phoneReport === "completion"
                  ? "completion"
                  : "new"
                : undefined
            }
            planFirst={focused}
            selectFirst={focused && !mobile}
            pinnedItemId={focused ? verifiedIncident?.id : undefined}
            toolbarEnd={
              focused && !mobile && workView === "requests"
                ? destinations
                : undefined
            }
            requestOnly={deskRequestOnly}
            lineInBriefing={Boolean(briefingLine)}
            onReviewingChange={setReviewing}
            hasRequestSnapshot={Boolean(snapshot) && !error}
            briefReviewRequest={briefReviewRequest}
            openTabRequest={phoneTabRequest}
            focusRequest={
              !mobileStart && (!focused || workView === "requests")
                ? requestOpenRequest
                : undefined
            }
            onFocusHandled={onRequestOpenHandled}
            initialView="list"
            items={snapshot?.inflow ?? []}
            completionReviews={completionReviews?.(
              setCompletionReviewCountLabel,
              mobileAssistant,
            )}
            completionReviewCountLabel={completionReviewCountLabel}
            highlightedCompletionReviewId={highlightedCompletionReviewId}
            saving={inflowSaving}
            assignmentFeedback={assignmentFeedback}
            onPromote={onPromoteInflow}
            onDismiss={onDismissInflow}
            onMarkSeenMany={onMarkInflowsSeen}
            onRetryAnalysis={onRetryInflowAnalysis}
            onOpenDeliveryHistory={onOpenDeliveryHistory}
            onReviewChange={onReviewInflowChange}
            onOpenTask={async (taskId) => {
              if (mobileAssistant) return readLinkedTask(taskId);
              const task = await onLoadAssistantTask({
                id: taskId,
                projectId: null,
              });
              await onOpenTask(task);
              if (!task.projectId) {
                setWorkView("today");
                setHighlightedHomeTaskId(task.id);
                setOverviewFocusTarget("tasks");
              }
            }}
          />
        )
      )}
    </div>
  );
  const taskPane = (
    <div
      key="today"
      id="home-focus-today"
      className="home-focus-panel"
      hidden={
        mobileAssistant
          ? phoneReport !== "today"
          : focused && workView !== "today"
      }
    >
      {onLoadAllTasks && (
        <MobileTaskQueue
          inlineReport={mobileAssistant}
          sectionRef={taskSectionRef}
          todayRequest={todayRequest}
          overdueRequest={overdueRequest}
          onTodayCountChange={mobileAssistant ? setQueueTodayCount : undefined}
          tasks={snapshot?.tasks ?? []}
          registeredTasks={registeredTasks}
          onRegistrationListed={onRegistrationListed}
          recentInflow={snapshot?.recentInflow}
          loading={loading}
          onLoadAll={onLoadAllTasks}
          followups={followups}
          onComplete={onCompleteTask}
          onEdit={onEditTask}
          toolbarEnd={
            focused && !mobile && workView === "today"
              ? destinations
              : undefined
          }
        />
      )}

      {!mobile &&
        !onLoadAllTasks &&
        !showingSkeleton &&
        remainingDueTasks.length > 0 && (
          <DeadlineBrief
            tasks={remainingDueTasks}
            completingTaskId={completingTaskId}
            onCompleteTask={complete}
            onEditTask={onEditTask}
            onOpenTask={onOpenPlanningTask}
          />
        )}

      {!onLoadAllTasks && showTaskPanel && (
        <section
          className="home-tasks"
          aria-labelledby="today-task-title"
          ref={taskSectionRef}
          tabIndex={-1}
        >
          <div className="home-section-heading">
            <h2 id="today-task-title">{copy.home.taskTitle}</h2>
            <span>
              {showingSkeleton ? (
                <SkeletonGroup
                  className="skeleton-count"
                  label={copy.home.loadingShort}
                  visible={skeletonVisible}
                >
                  <SkeletonBlock />
                </SkeletonGroup>
              ) : (
                copy.home.taskCount(taskCount)
              )}
            </span>
          </div>
          <div className="home-task-surface">
            {showingSkeleton ? (
              <TaskListSkeleton rows={4} visible={skeletonVisible} />
            ) : snapshot?.tasks.length ? (
              <ul className="home-task-list">
                {snapshot.tasks.map((task, index) => (
                  <li
                    key={task.id}
                    data-mobile-overflow={index >= 3}
                    ref={
                      highlightedHomeTaskId === task.id
                        ? highlightedHomeTaskRef
                        : undefined
                    }
                    data-highlighted={highlightedHomeTaskId === task.id}
                    data-selected={selectedTaskIds.includes(task.id)}
                    tabIndex={
                      highlightedHomeTaskId === task.id ? -1 : undefined
                    }
                  >
                    <button
                      className="home-task-list__complete focus-visible-control"
                      type="button"
                      role="checkbox"
                      aria-checked={selectedTaskIds.includes(task.id)}
                      onClick={() =>
                        setSelectedTaskIds((ids) =>
                          ids.includes(task.id)
                            ? ids.filter((id) => id !== task.id)
                            : [...ids, task.id],
                        )
                      }
                      disabled={Boolean(completingTaskId)}
                      aria-label={`${task.title} 선택`}
                    >
                      {completingTaskId === task.id ? (
                        <Spinner />
                      ) : selectedTaskIds.includes(task.id) ? (
                        <CheckCircle2 aria-hidden="true" />
                      ) : (
                        <Circle aria-hidden="true" />
                      )}
                    </button>
                    <button
                      className="home-task-list__open focus-visible-control"
                      type="button"
                      onClick={() => void onOpenPlanningTask(task)}
                      disabled={Boolean(completingTaskId)}
                      aria-label={copy.home.openTaskInSchedule(task.title)}
                    >
                      <span className="home-task-list__content">
                        <strong>{task.title} </strong>
                        <small data-assigned={Boolean(task.assigneeName)}>
                          {copy.projects.taskAssignee(
                            task.assigneeName ?? undefined,
                          )}
                        </small>
                      </span>
                      {task.dueAt && (
                        <time
                          dateTime={task.dueAt}
                          data-due-state={taskDueState(task)}
                        >
                          {taskDueLabel(task)}
                        </time>
                      )}
                    </button>
                    <button
                      className="home-task-list__edit focus-visible-control"
                      type="button"
                      onClick={() => onEditTask(task)}
                      disabled={Boolean(completingTaskId)}
                      aria-label={copy.home.editTask(task.title)}
                    >
                      <Pencil aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {selectedTaskIds.length > 0 && (
              <div className="home-task-selection">
                <span role="status">{selectedTaskIds.length}개 선택됨</span>
                <button
                  className="primary-button focus-visible-control"
                  type="button"
                  disabled={Boolean(completingTaskId)}
                  onClick={() => void completeSelectedTasks()}
                >
                  {completingTaskId ? "완료 처리 중…" : "선택한 할 일 완료하기"}
                </button>
              </div>
            )}
            {!showingSkeleton && taskCount > 3 && (
              <button
                className="home-tasks__mobile-more focus-visible-control"
                type="button"
                onClick={onOpenPlanning}
              >
                {copy.home.showMoreTasks(taskCount - 3)}
                <ChevronRight aria-hidden="true" />
              </button>
            )}
          </div>
        </section>
      )}
    </div>
  );

  const attentionProps = {
    deliveryFailures: deliveryFailureCount,
    overdueTasks,
    connectionIssues,
    onOpenDelivery: onOpenDeliveryHistory,
    onOpenSettings,
    onOpenOverdue: () => {
      if (mobileAssistant) openPhoneWork("today");
      else if (focused) {
        setDeskCanvas(true);
        setWorkView("today");
        setBriefReviewRequest(undefined);
      }
      setHighlightedHomeTaskId(undefined);
      setOverdueRequest((n) => n + 1);
    },
  };
  // Both homes show the same one-line pills; only the urgent request keeps a full card.
  const deliveryAttention = (
    <HomeAttention key="attention" {...attentionProps} compact />
  );
  const feedAttention = deliveryAttention;
  const secondaryPanes = (
    <Fragment key="secondary">
      {(focused || mobile) && schedulePane}

      <div
        id="home-focus-mail"
        className="home-focus-panel"
        hidden={focused && workView !== "mail"}
      >
        <HomeDisclosure
          collapsible={!focused}
          title={`들어온 메일 · ${gmailInflowItems.length}개`}
        >
          <GmailInflowReview
            items={gmailInflowItems}
            projects={gmailInflowProjects}
            loading={gmailInflowLoading}
            loadingMore={gmailInflowLoadingMore}
            loadMoreError={gmailInflowLoadMoreError}
            hasMore={gmailInflowHasMore}
            error={gmailInflowError}
            savingId={gmailInflowSavingId}
            onReload={onReloadGmailInflow}
            onLoadMore={onLoadMoreGmailInflow}
            onPromote={onPromoteGmailInflow}
            onDismiss={onDismissGmailInflow}
            onDefer={onDeferGmailInflow}
            onRetryAnalysis={onRetryGmailInflowAnalysis}
            onOpenTask={async (taskId) => {
              if (mobileAssistant) return readLinkedTask(taskId);
              const task = await onLoadAssistantTask({
                id: taskId,
                projectId: null,
              });
              await onOpenTask(task);
              if (!task.projectId) {
                setWorkView("today");
                setHighlightedHomeTaskId(task.id);
                setOverviewFocusTarget("tasks");
              }
            }}
          />
        </HomeDisclosure>
      </div>
      {showReports && (
        <div
          id="home-focus-reports"
          className="home-focus-panel"
          hidden={focused && workView !== "reports"}
        >
          <HomeDisclosure collapsible={!focused} title="이번 주 운영 리포트">
            <WeeklyOperationsBrief
              reports={snapshot?.weeklyReports ?? []}
              priorityTasks={weeklyPriorityTasks}
              completingTaskId={completingTaskId}
              onCompleteTask={complete}
              onEditTask={onEditTask}
              onOpenTask={onOpenPlanningTask}
              onOpenProject={onOpenProject}
            />
          </HomeDisclosure>
        </div>
      )}
      {showDecisions && (
        <div
          id="home-focus-decisions"
          className="home-focus-panel"
          hidden={focused && workView !== "decisions"}
        >
          <HomeDisclosure collapsible={!focused && mobile} title="결정할 일">
            <NowBrief
              recommendations={snapshot?.recommendations ?? []}
              period={briefPeriod}
              onDecide={onDecideRecommendation}
              onOpenTask={onOpenTask}
              onOpenProject={onOpenProject}
              onAnnounce={setRecommendationAnnouncement}
            />
          </HomeDisclosure>
        </div>
      )}
      {!focused && !mobile && !onLoadAllTasks && (
        <>
          <button
            type="button"
            className="home-briefing focus-visible-control"
            onClick={onOpenPlanning}
            aria-label={copy.home.openPlanning}
          >
            {showingSkeleton ? (
              <HomeBriefingSkeleton visible={skeletonVisible} />
            ) : (
              <>
                <span className="home-briefing__symbol" aria-hidden="true">
                  <Sparkles />
                </span>
                <span className="home-briefing__copy">
                  <strong>
                    {briefingHeading(nextSchedule, scheduleCount)}
                  </strong>
                  <span>{briefingSummary(scheduleCount, taskCount)}</span>
                </span>
                <ChevronRight aria-hidden="true" />
              </>
            )}
          </button>
          <button
            type="button"
            className="home-voice-callout focus-visible-control"
            onClick={onOpenAssistant}
          >
            <span className="home-voice-callout__icon" aria-hidden="true">
              <Mic />
            </span>
            <span>
              <strong>{copy.home.askAssistant}</strong>
              <span>{copy.home.description}</span>
            </span>
            <ChevronRight aria-hidden="true" />
          </button>
        </>
      )}
      {!focused && !mobile && schedulePane}
    </Fragment>
  );

  const urgentBug =
    focused && (reviewing || workView !== "requests")
      ? undefined
      : verifiedIncident;
  const incidentActions = urgentBug && (
    <div className="home-work-brief__actions">
      <button
        type="button"
        className="primary-button focus-visible-control"
        disabled={inflowSaving}
        onClick={() => {
          setWorkView("requests");
          setBriefReviewRequest({ itemId: urgentBug.id });
        }}
      >
        {workBriefText.review} <ChevronRight aria-hidden="true" />
      </button>
      {assistantReady && (
        <button
          type="button"
          className="home-work-brief__question focus-visible-control"
          disabled={homeChatDraft.sending}
          onClick={() => {
            if (focused) {
              setWorkView("requests");
              setBriefReviewRequest({ itemId: urgentBug.id, question: true });
              return;
            }
            const { projectName, suggestedTaskTitle } = urgentBug;
            setHomeChatDraft((draft) =>
              draft.text.trim() || draft.sending
                ? draft
                : {
                    text: workspaceNextActionCopy.starterInflowPrompt(
                      projectName,
                      suggestedTaskTitle,
                    ),
                  },
            );
            openAssistantInput();
          }}
        >
          <MessageSquare aria-hidden="true" />
          {focused
            ? studio.ask
            : homeChatDraft.text.trim()
              ? workBriefText.openDraft
              : workBriefText.draft}
        </button>
      )}
    </div>
  );
  return (
    <section
      className={
        focused
          ? "home-page home-page--focused"
          : "home-page home-page--classic"
      }
      data-home-appearance={appearance}
      data-mobile-assistant={mobileAssistant ? "start" : undefined}
      data-mobile-report={mobileAssistant ? phoneReport : undefined}
      data-chips-tucked={(mobileAssistant && chipsTucked) || undefined}
      data-overview-panels={
        Number(Boolean(nextSchedule) || showingSkeleton) + Number(showTaskPanel)
      }
      data-assistant-state={
        focused && !mobileStart && reviewing && workView === "requests"
          ? "review"
          : "overview"
      }
      aria-busy={loading}
    >
      {mobileAssistant ? (
        <MobileAssistantHeader
          onHistory={onOpenConversationHistory}
          mode={modeSwitch}
        />
      ) : (
        <header
          className={
            !focused && urgentBug
              ? "home-greeting home-work-brief"
              : "home-greeting"
          }
          data-home-brief={urgentBug && !focused ? "urgent-bug" : "greeting"}
        >
          {/* The switch sits in the same corner in both homes, so toggling never moves it. */}
          <div className="home-pagebar">
            {/* The page heading is always 나의 하루; the classic greeting or urgent title sits under it. */}
            <p className="home-pagebar__label" aria-hidden="true">
              {copy.navigation.home}
            </p>
            {modeSwitch}
          </div>
          <div className="home-work-brief__message">
            <div className="home-appearance-heading">
              {focused ? (
                <h1 id="home-overview-title" className="sr-only" tabIndex={-1}>
                  {copy.navigation.home}
                </h1>
              ) : (
                <>
                  <h1 className="sr-only">{copy.navigation.home}</h1>
                  <h2 id="home-overview-title" tabIndex={-1}>
                    {urgentBug?.suggestedTaskTitle ?? greeting}
                  </h2>
                </>
              )}
            </div>
            {!focused &&
              (urgentBug ? (
                <>
                  <p className="home-work-brief__reason">
                    <strong>{workBriefText.reason}</strong> ·{" "}
                    {urgentBug.urgentBugEvidence?.productionImpact.quote}
                  </p>
                  {incidentActions}
                </>
              ) : (
                <p>{copy.home.title}</p>
              ))}
          </div>
          <div className="home-quick-actions">
            {!focused && scheduledWork && (
              <div className="home-scheduled-work">{scheduledWork()}</div>
            )}
            {!focused && snapshot && onLoadAllTasks && (
              <button
                type="button"
                className="home-today-shortcut focus-visible-control"
                aria-controls="home-today-task-list"
                onClick={() => {
                  setTodayRequest((previous) => previous + 1);
                  setHighlightedHomeTaskId(undefined);
                  setOverviewFocusTarget(undefined);
                }}
              >
                <ListTodo aria-hidden="true" />
                <span>
                  <strong>
                    {workspaceActionCopy.todayTasks(todayTasks.length)}
                  </strong>
                  <small>
                    {todayTasks[0]?.title ?? workspaceActionCopy.noTodayTasks}
                  </small>
                </span>
                <ChevronRight aria-hidden="true" />
              </button>
            )}
          </div>
          {!focused && deliveryAttention}
        </header>
      )}

      {connectionNotice}

      {error && (
        <p className="inline-alert" role="alert">
          {error}
        </p>
      )}
      <p className="sr-only" aria-live="polite">
        {recommendationAnnouncement}
      </p>

      {mobileAssistant ? (
        <>
          {/* The home stays where it was under a sheet: closing the sheet returns to the same place. */}
          <div
            className="mobile-assistant-feed"
            inert={!mobileStart}
            aria-hidden={!mobileStart || undefined}
          >
            <AssistantBriefFeed
              mode="phone"
              brief={assistantBrief}
              loading={loading && !snapshot}
              now={scheduleNow}
              completionCount={completionReviewCountLabel}
              onPromote={onPromoteInflow}
              heldItemId={
                assignmentFeedback?.holding
                  ? assignmentFeedback.item.id
                  : undefined
              }
              onOpen={(item) => openPhoneItem(item.id, "mobile-assistant-new")}
              onOpenAll={() => {
                openPhoneWork("new");
                setPhoneListOpen(true);
              }}
              onOpenCompletion={() => openPhoneWork("completion")}
              attention={feedAttention}
              attentionCount={
                deliveryFailureCount +
                connectionIssues.length +
                overdueTasks.length
              }
            />
          </div>
          {!mobileStart && (
            <div
              className="mobile-report-scrim"
              aria-hidden="true"
              onClick={returnToPhoneStart}
            />
          )}
          <section
            id="mobile-assistant-report"
            ref={reportSheet}
            role="dialog"
            aria-modal={phoneReport ? true : undefined}
            aria-labelledby={
              phoneReport ? "mobile-assistant-report-title" : undefined
            }
            aria-label={phoneReport ? undefined : mobileText.reportLabel}
            hidden={mobileStart}
          >
            <span className="mobile-report-grip" aria-hidden="true" />
            <div className="mobile-report-body" ref={reportBody}>
              {phoneReport && (
                <div
                  key={`intro-${phoneReport}`}
                  className="mobile-report-intro"
                >
                  <span className="mobile-report-reveal" aria-hidden="true" />
                  <div>
                    <h2 id="mobile-assistant-report-title" aria-live="polite">
                      {phoneReport === "new" && reviewing
                        ? briefText.canvasTitles.request
                        : phoneReport === "new"
                          ? phoneGroup.kind === "existing"
                            ? mobileText.existingTitle(phoneGroup.count)
                            : phoneGroup.kind === "uncertain"
                              ? mobileText.uncertainTitle(phoneGroup.count)
                              : mobileText.newTitle(newPhoneRequests?.length)
                          : phoneReport === "today"
                            ? mobileText.todayTitle
                            : phoneReport === "completion"
                              ? mobileText.completionTitle(
                                  completionReviewCountLabel,
                                )
                              : phoneReport === "chat"
                                ? mobileText.chat
                                : phoneReport === "scheduled"
                                  ? mobileText.scheduleTitle
                                  : phoneReport === "schedule"
                                    ? modeText.schedule
                                    : phoneReport === "mail"
                                      ? mobileText.mail
                                      : phoneReport === "reports"
                                        ? mobileText.weekly
                                        : mobileText.decisions}
                    </h2>
                    {phoneReport === "new" &&
                      phoneGroup.kind === "new" &&
                      !reviewing &&
                      phonePlanBrief && <p>{phonePlanBrief.summary}</p>}
                    {phoneReport === "today" &&
                      (queueTodayCount != null || snapshot) && (
                        <p>
                          {mobileText.todaySummary(
                            queueTodayCount ?? todayTasks.length,
                          )}
                        </p>
                      )}
                  </div>
                  {phoneBriefOnly && phonePlanBrief && (
                    <div className="mobile-report-picks">
                      {phonePlanBrief.examples.map(
                        ({ kind, item, description }) => (
                          <button
                            key={kind}
                            type="button"
                            className="mobile-report-suggestion focus-visible-control"
                            onClick={() =>
                              openPhoneItem(item.id, "mobile-assistant-new")
                            }
                          >
                            <span>
                              <small>{description}</small>
                              <strong>
                                {item.suggestedTaskTitle ||
                                  item.analysisSummary ||
                                  item.sourceName}
                              </strong>
                            </span>
                            <span className="sr-only">
                              {kind === "ready"
                                ? mobileText.suggestedPlan
                                : mobileText.reviewExample}
                            </span>
                            <ChevronRight aria-hidden="true" />
                          </button>
                        ),
                      )}
                    </div>
                  )}
                  <button
                    type="button"
                    className="mobile-report-fold focus-visible-control"
                    onClick={returnToPhoneStart}
                    aria-label={mobileText.fold}
                    title={mobileText.fold}
                  >
                    <X aria-hidden="true" />
                  </button>
                </div>
              )}
              <div
                className="mobile-conversation-report"
                hidden={phoneReport !== "chat"}
              >
                {inlineConversation}
              </div>
              {linked && (
                <section
                  className="mobile-linked-task"
                  aria-label={mobileText.linkedTask}
                >
                  <button
                    type="button"
                    className="text-button focus-visible-control"
                    onClick={clearLinkedTask}
                  >
                    {mobileText.backToRequest}
                  </button>
                  {linked.failed ? (
                    <p role="alert">
                      {mobileText.taskLoadError}{" "}
                      <button
                        type="button"
                        onClick={() => void readLinkedTask(linked.id)}
                      >
                        {mobileText.retry}
                      </button>
                    </p>
                  ) : !latestLinkedTask ? (
                    <AssistantWorking label={mobileText.readingLinked} />
                  ) : (
                    <>
                      <h3>{latestLinkedTask.title}</h3>
                      <p>
                        {latestLinkedTask.assigneeName || mobileText.noAssignee}
                        {latestLinkedTask.dueAt &&
                          ` · ${new Date(latestLinkedTask.dueAt).toLocaleString("ko-KR")}`}
                      </p>
                      {latestLinkedTask.notes && (
                        <p>
                          <LinkifiedText text={latestLinkedTask.notes} />
                        </p>
                      )}
                      {latestLinkedTask.status === "completed" && (
                        <p role="status">{mobileText.taskDone}</p>
                      )}
                      {completingTaskId === linked.id && (
                        <AssistantWorking label={mobileText.completing} />
                      )}
                      <div className="mobile-linked-task__actions">
                        <button
                          className="secondary-button focus-visible-control"
                          type="button"
                          disabled={Boolean(completingTaskId)}
                          onClick={() => onEditTask(latestLinkedTask)}
                        >
                          {mobileText.editTask}
                        </button>
                        {latestLinkedTask.status === "open" && (
                          <button
                            className="primary-button focus-visible-control"
                            type="button"
                            disabled={Boolean(completingTaskId)}
                            onClick={async () => {
                              const sequence = linkedRead.current;
                              await complete(latestLinkedTask);
                              if (sequence === linkedRead.current)
                                await readLinkedTask(latestLinkedTask.id);
                            }}
                          >
                            {mobileText.completeTask}
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </section>
              )}
              <div hidden={Boolean(linked)}>{requestPane}</div>
              {taskPane}
              <div
                className="mobile-scheduled-report"
                hidden={phoneReport !== "scheduled"}
              >
                {scheduledWork?.(true, phoneReport === "scheduled")}
              </div>
              <div
                hidden={
                  !phoneReport ||
                  ["new", "today", "completion", "scheduled", "chat"].includes(
                    phoneReport,
                  )
                }
              >
                {secondaryPanes}
              </div>
            </div>
          </section>
          <div className="mobile-assistant-dock" inert={!mobileStart}>
            {destinations}
            {composer}
          </div>
        </>
      ) : (
        // One tree for both desktop homes, so switching keeps open proposals and unsaved forms mounted.
        <div
          className={focused ? "assistant-desk" : "home-classic-flow"}
          data-canvas={focused ? (deskCanvas ? "open" : "closed") : undefined}
        >
          {focused && (
            <>
              <div className="assistant-desk__head">
                <div
                  className="assistant-desk__focus"
                  role="group"
                  aria-label={briefText.desk.views}
                >
                  {(["requests", "today"] as const).map((view) => (
                    <button
                      key={view}
                      type="button"
                      className="assistant-desk__focus-option focus-visible-control"
                      data-view={view}
                      aria-pressed={workView === view}
                      onClick={() =>
                        swapDeskView(view, () =>
                          setBriefReviewRequest(undefined),
                        )
                      }
                    >
                      {view === "requests"
                        ? briefText.desk.focusRequests
                        : briefText.desk.focusTasks}
                      {(view === "requests"
                        ? assistantBrief !== undefined
                        : snapshot !== undefined) && (
                        <span className="assistant-desk__focus-count">
                          {view === "requests"
                            ? assistantBrief?.newCount
                            : taskCount}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
                {/* Both views' lines share one grid cell, so the header keeps one width and height
                    whichever is showing; only the current one is visible and read. */}
                <p
                  className="assistant-desk__summary"
                  aria-label={briefText.desk.label}
                >
                  <span
                    className="assistant-desk__summary-set"
                    aria-hidden={workView === "today" || undefined}
                    data-current={workView !== "today" || undefined}
                  >
                    {assistantBrief ? (
                      <>
                        {assistantBrief.counts.urgent > 0 && (
                          <span data-tone="danger">
                            {briefText.desk.urgent(
                              assistantBrief.counts.urgent,
                            )}
                          </span>
                        )}
                        {assistantBrief.counts.ready > 0 && (
                          <span>
                            {briefText.desk.ready(assistantBrief.counts.ready)}
                          </span>
                        )}
                      </>
                    ) : (
                      <span>{greeting}</span>
                    )}
                  </span>
                  <span
                    className="assistant-desk__summary-set"
                    aria-hidden={workView !== "today" || undefined}
                    data-current={workView === "today" || undefined}
                  >
                    {taskProgress.inProgress > 0 && (
                      <span>
                        {briefText.desk.taskInProgress(taskProgress.inProgress)}
                      </span>
                    )}
                  </span>
                </p>
                {feedAttention}
              </div>
              <TodayStrip
                entries={todayEntries}
                now={scheduleNow}
                onOpenEntry={(entry) => void onOpenSchedule(entry)}
                onOpenPlanning={onOpenPlanning}
                tasks={{
                  label: briefText.chips.today(todayTasks.length),
                  onOpen: () =>
                    swapDeskView("today", () => {
                      setBriefReviewRequest(undefined);
                      setTodayRequest((n) => n + 1);
                    }),
                }}
              />
              {deskChat && (
                <section
                  className="assistant-desk__chat"
                  aria-label={briefText.chat.title}
                >
                  <div className="assistant-desk__chat-head">
                    <h2>{briefText.chat.title}</h2>
                    <button
                      type="button"
                      className="text-button focus-visible-control"
                      onClick={onOpenConversationHistory}
                    >
                      {briefText.chat.history}
                    </button>
                    <button
                      type="button"
                      className="assistant-desk__close focus-visible-control"
                      aria-label={briefText.chat.close}
                      title={briefText.chat.close}
                      onClick={onCloseInlineConversation}
                    >
                      <X aria-hidden="true" />
                    </button>
                  </div>
                  {inlineConversation}
                </section>
              )}
            </>
          )}
          <section
            className={focused ? "assistant-desk__canvas" : "home-board"}
            aria-label={focused ? briefText.canvasLabel : undefined}
            hidden={focused && deskChat}
            data-view={focused ? workView : undefined}
            onKeyDown={(event) => {
              if (
                !focused ||
                event.key !== "Escape" ||
                event.defaultPrevented ||
                event.nativeEvent.isComposing
              )
                return;
              if (
                (event.target as HTMLElement).closest(
                  "input, textarea, select, [contenteditable=true], details[open], dialog",
                )
              )
                return;
              event.preventDefault();
              closeDeskCanvas();
            }}
          >
            {focused && workView !== "requests" && workView !== "today" && (
              <div className="assistant-desk__canvas-head">
                <div className="assistant-desk__views">
                  <button
                    type="button"
                    className="assistant-desk__back focus-visible-control"
                    onClick={() =>
                      swapDeskView("requests", undefined, focusRequestList)
                    }
                  >
                    <ArrowLeft aria-hidden="true" />
                    {modeText.requests}
                  </button>
                  <h2 className="assistant-desk__canvas-title">
                    {briefText.canvasTitles[workView]}
                  </h2>
                </div>

                {destinations}
              </div>
            )}
            {/* DOM order is inbox → composer → tasks → the rest (reading and Tab order). The composer sits
                right under the requests, where "이 요청에 대해 질문 쓰기" sends its draft, instead of
                after the whole to-do list. */}
            <div className="home-board__main">{requestPane}</div>
            {!focused && <div className="home-board__composer">{composer}</div>}
            <div className="home-board__rail">{taskPane}</div>
            <div className="home-board__rail home-board__rail--more">
              {secondaryPanes}
            </div>
          </section>
          {focused && !deskChat && (
            <div className="assistant-desk__composer">{composer}</div>
          )}
        </div>
      )}
    </section>
  );
}

// Keep the same content mounted when switching layouts, including unsaved mail forms.
function HomeDisclosure({
  collapsible,
  title,
  children,
}: {
  collapsible: boolean;
  title: string;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <details
      className={collapsible ? "mobile-disclosure" : "home-disclosure--open"}
      open={!collapsible || expanded}
      onToggle={(event) => {
        if (collapsible) setExpanded(event.currentTarget.open);
      }}
    >
      <summary hidden={!collapsible} className="focus-visible-control">
        {title}
        <ChevronRight aria-hidden="true" />
      </summary>
      <div>{children}</div>
    </details>
  );
}

function NowBrief({
  recommendations,
  period,
  onDecide,
  onOpenTask,
  onOpenProject,
  onAnnounce,
}: {
  recommendations: Recommendation[];
  period: HomeBriefPeriod;
  onDecide(
    recommendation: Recommendation,
    decision: "approve" | "defer",
  ): Promise<boolean>;
  onOpenTask(task: Pick<Task, "id" | "projectId">): void | Promise<void>;
  onOpenProject(
    project: Pick<Project, "id" | "workspaceId">,
  ): void | Promise<void>;
  onAnnounce(message: string): void;
}) {
  const [pendingId, setPendingId] = useState<string>();
  const [error, setError] = useState<string>();
  const [mobileExpanded, setMobileExpanded] = useState(false);

  async function decide(
    recommendation: Recommendation,
    decision: "approve" | "defer",
  ) {
    if (pendingId) return;
    setPendingId(recommendation.id);
    setError(undefined);
    const succeeded = await onDecide(recommendation, decision);
    setPendingId(undefined);
    if (!succeeded) {
      setError(copy.home.recommendationDecisionNotice);
      return;
    }
    onAnnounce(
      decision === "defer"
        ? copy.home.recommendationDeferred
        : copy.home.recommendationConfirmed,
    );
  }

  function openRelated(recommendation: Recommendation) {
    if (!recommendation.suggestedEntityId) return;
    if (
      recommendation.projectId === recommendation.suggestedEntityId &&
      recommendation.workspaceId
    ) {
      void onOpenProject({
        id: recommendation.suggestedEntityId,
        workspaceId: recommendation.workspaceId,
      });
      return;
    }
    void onOpenTask({
      id: recommendation.suggestedEntityId,
      projectId: recommendation.projectId,
    });
  }

  return (
    <section
      className="home-now-brief"
      aria-labelledby="home-now-brief-title"
      data-mobile-expanded={mobileExpanded}
    >
      <header>
        <div>
          <h2 id="home-now-brief-title">{nowBriefHeading(period).title}</h2>
        </div>
        <strong>{copy.home.nowBriefCount(recommendations.length)}</strong>
      </header>
      {error && (
        <p className="home-now-brief__error" role="alert">
          {error}
        </p>
      )}
      <ol>
        {recommendations.map((recommendation, index) => {
          const pending = pendingId === recommendation.id;
          return (
            <li key={recommendation.id} data-mobile-overflow={index >= 2}>
              <span className="home-now-brief__marker" aria-hidden="true">
                <Sparkles />
              </span>
              <div className="home-now-brief__content">
                <h3>{recommendation.title}</h3>
                <p>{recommendation.rationale}</p>
                <dl>
                  <div>
                    <dt>{copy.home.recommendationEffect}</dt>
                    <dd>{recommendation.expectedEffect}</dd>
                  </div>
                  {recommendation.riskSummary && (
                    <div>
                      <dt>{copy.home.recommendationRisk}</dt>
                      <dd>{recommendation.riskSummary}</dd>
                    </div>
                  )}
                </dl>
              </div>
              <div className="home-now-brief__actions">
                {recommendation.suggestedEntityId && (
                  <button
                    className="home-now-brief__source-action secondary-button focus-visible-control"
                    type="button"
                    disabled={Boolean(pendingId)}
                    onClick={() => openRelated(recommendation)}
                  >
                    {copy.home.openRecommendationSource}
                  </button>
                )}
                <button
                  className="secondary-button focus-visible-control"
                  type="button"
                  disabled={Boolean(pendingId)}
                  onClick={() => void decide(recommendation, "defer")}
                >
                  {copy.home.recommendationDefer}
                </button>
                <button
                  className="primary-button focus-visible-control"
                  type="button"
                  disabled={Boolean(pendingId)}
                  onClick={() => void decide(recommendation, "approve")}
                >
                  {pending && <Spinner />}
                  {copy.home.recommendationConfirm}
                </button>
              </div>
            </li>
          );
        })}
      </ol>
      {recommendations.length > 2 && (
        <button
          className="home-now-brief__mobile-toggle focus-visible-control"
          type="button"
          aria-expanded={mobileExpanded}
          onClick={() => setMobileExpanded((current) => !current)}
        >
          {mobileExpanded
            ? copy.home.collapseRecommendations
            : copy.home.showMoreRecommendations(recommendations.length - 2)}
        </button>
      )}
    </section>
  );
}

type WeeklyOperationProject = WeeklyProjectReport & {
  workspaceId: string;
};

function WeeklyOperationsBrief({
  reports,
  priorityTasks,
  completingTaskId,
  onCompleteTask,
  onEditTask,
  onOpenTask,
  onOpenProject,
}: {
  reports: WeeklyReport[];
  priorityTasks: Task[];
  completingTaskId: string | undefined;
  onCompleteTask(task: Task): Promise<void>;
  onEditTask(task: Task): void;
  onOpenTask(task: Task): void | Promise<void>;
  onOpenProject(
    project: Pick<Project, "id" | "workspaceId">,
  ): void | Promise<void>;
}) {
  const activeReports = reports.filter((report) => report.projects.length > 0);
  if (activeReports.length === 0) return null;

  const totals = activeReports.reduce(
    (current, report) => ({
      created: current.created + report.createdTaskCount,
      completed: current.completed + report.completedTaskCount,
      backlog: current.backlog + report.backlogDelta,
      overdue: current.overdue + report.overdueTaskCount,
      stale: current.stale + report.staleTaskCount,
      chatAttention:
        current.chatAttention + (report.actionableChatInflowCount ?? 0),
      gmailAttention:
        current.gmailAttention + (report.actionableGmailInflowCount ?? 0),
    }),
    {
      created: 0,
      completed: 0,
      backlog: 0,
      overdue: 0,
      stale: 0,
      chatAttention: 0,
      gmailAttention: 0,
    },
  );
  const attentionProjects = weeklyAttentionProjects(activeReports);

  return (
    <section
      className="home-weekly-operations"
      aria-labelledby="home-weekly-operations-title"
    >
      <header>
        <span className="home-weekly-operations__icon" aria-hidden="true">
          <ListTodo />
        </span>
        <div>
          <span>{copy.home.weeklyOperationsEyebrow}</span>
          <h2 id="home-weekly-operations-title">
            {copy.home.weeklyOperationsTitle}
          </h2>
          <p>
            {copy.home.weeklyOperationsSummary(
              totals.created,
              totals.completed,
              totals.backlog,
            )}
          </p>
        </div>
      </header>

      <dl className="home-weekly-operations__metrics">
        <WeeklyOperationMetric
          label={copy.home.weeklyNewWork}
          value={totals.created}
        />
        <WeeklyOperationMetric
          label={copy.home.weeklyCompletedWork}
          value={totals.completed}
        />
        <WeeklyOperationMetric
          label={copy.home.weeklyOverdueWork}
          value={totals.overdue}
          attention={totals.overdue > 0}
        />
        <WeeklyOperationMetric
          label={copy.home.weeklyStaleWork}
          value={totals.stale}
          attention={totals.stale > 0}
        />
        <WeeklyOperationMetric
          label={copy.home.weeklyChatAttention}
          value={totals.chatAttention}
          attention={totals.chatAttention > 0}
        />
        <WeeklyOperationMetric
          label={copy.home.weeklyGmailAttention}
          value={totals.gmailAttention}
          attention={totals.gmailAttention > 0}
        />
      </dl>

      <section
        className="home-weekly-operations__priority"
        aria-labelledby="home-weekly-priority-title"
      >
        <header>
          <div>
            <h3 id="home-weekly-priority-title">
              {copy.home.weeklyPriorityTitle}
            </h3>
            <p>{copy.home.weeklyPriorityDescription}</p>
          </div>
        </header>
        {priorityTasks.length > 0 ? (
          <ul>
            {priorityTasks.map((task) => (
              <li key={task.id}>
                <TaskSelectionControl
                  title={task.title}
                  className="home-weekly-operations__complete focus-visible-control"
                  disabled={Boolean(completingTaskId)}
                  busy={completingTaskId === task.id}
                  onComplete={() => onCompleteTask(task)}
                />
                <button
                  className="home-weekly-operations__task focus-visible-control"
                  type="button"
                  onClick={() => void onOpenTask(task)}
                >
                  <span>
                    <strong>{task.title}</strong>
                    <small>
                      {copy.projects.taskAssignee(
                        task.assigneeName ?? undefined,
                      )}
                    </small>
                  </span>
                  {task.dueAt && (
                    <time dateTime={task.dueAt}>
                      {formatDueTime(task.dueAt)}
                    </time>
                  )}
                </button>
                <button
                  className="home-weekly-operations__edit focus-visible-control"
                  type="button"
                  onClick={() => onEditTask(task)}
                  aria-label={copy.home.editTask(task.title)}
                >
                  <Pencil aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="home-weekly-operations__priority-empty">
            {copy.home.weeklyPriorityEmpty}
          </p>
        )}
      </section>

      {attentionProjects.length > 0 ? (
        <>
          <WeeklyProjectLinks
            className="home-weekly-operations__projects"
            projects={attentionProjects}
            onOpenProject={onOpenProject}
          />
          <details className="home-weekly-operations__projects-mobile">
            <summary className="focus-visible-control">
              <span>
                <strong>
                  {copy.home.weeklyProjectsNeedAttention(
                    attentionProjects.length,
                  )}
                </strong>
                <small>
                  {copy.home.weeklyProjectsNeedAttentionDescription}
                </small>
              </span>
              <ChevronRight aria-hidden="true" />
            </summary>
            <WeeklyProjectLinks
              projects={attentionProjects}
              onOpenProject={onOpenProject}
            />
          </details>
        </>
      ) : (
        <p className="home-weekly-operations__clear">
          <CheckCircle2 aria-hidden="true" />
          <span>{copy.home.weeklyOperationsClear}</span>
        </p>
      )}
    </section>
  );
}

function WeeklyProjectLinks({
  className,
  projects,
  onOpenProject,
}: {
  className?: string;
  projects: WeeklyOperationProject[];
  onOpenProject(
    project: Pick<Project, "id" | "workspaceId">,
  ): void | Promise<void>;
}) {
  return (
    <ul className={className}>
      {projects.map((project) => (
        <li key={project.projectId}>
          <button
            className="focus-visible-control"
            type="button"
            onClick={() =>
              void onOpenProject({
                id: project.projectId,
                workspaceId: project.workspaceId,
              })
            }
          >
            <span>
              <strong>{project.title}</strong>
              <small>{weeklyProjectSummary(project)}</small>
            </span>
            <ChevronRight aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function WeeklyOperationMetric({
  label,
  value,
  attention = false,
}: {
  label: string;
  value: number;
  attention?: boolean;
}) {
  return (
    <div data-attention={attention}>
      <dt>{label}</dt>
      <dd>{copy.home.weeklyMetricCount(value)}</dd>
    </div>
  );
}

function weeklyAttentionProjects(
  reports: WeeklyReport[],
): WeeklyOperationProject[] {
  return reports
    .flatMap((report) =>
      report.projects.map((project) => ({
        ...project,
        workspaceId: report.workspaceId,
      })),
    )
    .filter((project) => project.health !== "on_track")
    .sort(
      (left, right) =>
        weeklyProjectAttentionRank(right) - weeklyProjectAttentionRank(left) ||
        left.title.localeCompare(right.title, "ko"),
    )
    .slice(0, 4);
}

export function selectWeeklyPriorityTasks(
  reports: WeeklyReport[],
  tasks: Task[],
): Task[] {
  const attentionProjectIds = new Set(
    weeklyAttentionProjects(reports).map((project) => project.projectId),
  );
  return tasks
    .filter(
      (task) =>
        task.status === "open" &&
        Boolean(task.projectId) &&
        attentionProjectIds.has(task.projectId ?? ""),
    )
    .slice(0, 3);
}

function weeklyProjectAttentionRank(project: WeeklyOperationProject): number {
  return (
    project.overdueTaskCount * 100 +
    Math.max(0, project.backlogDelta) * 10 +
    project.staleTaskCount * 5 +
    project.unassignedTaskCount
  );
}

function weeklyProjectSummary(project: WeeklyOperationProject): string {
  if (project.overdueTaskCount > 0) {
    return copy.home.weeklyProjectOverdue(project.overdueTaskCount);
  }
  if (project.backlogDelta > 0) {
    return copy.home.weeklyProjectBacklog(project.backlogDelta);
  }
  if (project.staleTaskCount > 0) {
    return copy.home.weeklyProjectStale(project.staleTaskCount);
  }
  return copy.home.weeklyProjectUnassigned(project.unassignedTaskCount);
}

export function EmptySurface({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="empty-surface">
      <Clock3 aria-hidden="true" />
      <div>
        <strong>{title}</strong>
        <p>{description}</p>
      </div>
    </div>
  );
}

function HomeBriefingSkeleton({ visible }: { visible: boolean }) {
  return (
    <SkeletonGroup
      className="home-briefing-skeleton"
      label={copy.home.loadingDescription}
      visible={visible}
    >
      <SkeletonBlock className="skeleton--briefing-icon" />
      <span className="skeleton-copy-stack">
        <SkeletonBlock className="skeleton--title" />
        <SkeletonBlock className="skeleton--caption" />
      </span>
      <SkeletonBlock className="skeleton--chevron" />
    </SkeletonGroup>
  );
}

function ScheduleSkeleton({ visible }: { visible: boolean }) {
  return (
    <SkeletonGroup
      className="schedule-skeleton"
      label={copy.home.loadingShort}
      visible={visible}
    >
      <SkeletonBlock className="skeleton--schedule-icon" />
      <span className="skeleton-copy-stack">
        <SkeletonBlock className="skeleton--title" />
        <SkeletonBlock className="skeleton--caption" />
      </span>
      <SkeletonBlock className="skeleton--chevron" />
    </SkeletonGroup>
  );
}

function TaskListSkeleton({
  rows,
  visible,
}: {
  rows: number;
  visible: boolean;
}) {
  return (
    <SkeletonGroup
      className="task-list-skeleton"
      label={copy.home.loadingShort}
      visible={visible}
    >
      {Array.from({ length: rows }, (_, index) => (
        <span className="task-row-skeleton" key={index}>
          <SkeletonBlock className="skeleton--task-control" />
          <SkeletonBlock className="skeleton--task-title" />
          <SkeletonBlock className="skeleton--task-date" />
        </span>
      ))}
    </SkeletonGroup>
  );
}

function ScheduleHighlight({
  entry,
  onOpen,
  onEdit,
}: {
  entry: ScheduleEntry;
  onOpen: () => void;
  onEdit?: () => void;
}) {
  return (
    <div className="schedule-highlight">
      <button
        className="schedule-highlight__open focus-visible-control"
        type="button"
        onClick={onOpen}
        aria-label={copy.home.openScheduleInSchedule(entry.title)}
      >
        <span className="schedule-highlight__icon" aria-hidden="true">
          <CalendarDays />
        </span>
        <span className="schedule-highlight__copy">
          <strong>{entry.title}</strong>
          <span>{scheduleDetail(entry)}</span>
        </span>
      </button>
      {onEdit ? (
        <button
          className="schedule-highlight__edit focus-visible-control"
          type="button"
          onClick={onEdit}
          aria-label={copy.schedule.editSchedule(entry.title)}
        >
          <Pencil aria-hidden="true" />
          <span>{copy.actions.edit}</span>
        </button>
      ) : (
        <span
          className="schedule-highlight__source"
          title={copy.schedule.connectedCalendar}
        >
          <Cloud aria-hidden="true" />
          <span className="sr-only">{copy.schedule.connectedCalendar}</span>
        </span>
      )}
    </div>
  );
}

function DeadlineBrief({
  tasks,
  completingTaskId,
  onCompleteTask,
  onEditTask,
  onOpenTask,
}: {
  tasks: Task[];
  completingTaskId: string | undefined;
  onCompleteTask(task: Task): Promise<void>;
  onEditTask(task: Task): void;
  onOpenTask(task: Task): void | Promise<void>;
}) {
  const [expanded, setExpanded] = useState(false);
  const overdueCount = tasks.filter(
    (task) => taskDueState(task) === "overdue",
  ).length;
  const upcomingCount = tasks.length - overdueCount;
  const visibleTasks = expanded ? tasks : tasks.slice(0, 4);
  const hiddenCount = Math.max(0, tasks.length - visibleTasks.length);
  return (
    <section
      className="home-deadline-brief"
      aria-labelledby="home-deadline-title"
    >
      <header>
        <span className="home-deadline-brief__icon" aria-hidden="true">
          <AlertTriangle />
        </span>
        <div>
          <h2 id="home-deadline-title">{copy.home.deadlineTitle}</h2>
          <p>{copy.home.deadlineSummary(overdueCount, upcomingCount)}</p>
        </div>
        <strong>{copy.home.deadlineCount(tasks.length)}</strong>
      </header>
      <ul>
        {visibleTasks.map((task) => {
          const state = taskDueState(task);
          return (
            <li key={task.id} data-due-state={state}>
              <TaskSelectionControl
                title={task.title}
                className="home-deadline-brief__complete focus-visible-control"
                disabled={Boolean(completingTaskId)}
                busy={completingTaskId === task.id}
                onComplete={() => onCompleteTask(task)}
              />
              <button
                className="home-deadline-brief__task focus-visible-control"
                type="button"
                onClick={() => void onOpenTask(task)}
              >
                <span className="home-deadline-brief__due-state">
                  {dueStateLabel(state)}
                </span>
                <span className="home-deadline-brief__copy">
                  <strong>{task.title}</strong>
                  <small data-assigned={Boolean(task.assigneeName)}>
                    {copy.projects.taskAssignee(task.assigneeName ?? undefined)}
                  </small>
                </span>
                {task.dueAt && (
                  <time dateTime={task.dueAt}>{formatDueTime(task.dueAt)}</time>
                )}
              </button>
              <button
                className="home-deadline-brief__edit focus-visible-control"
                type="button"
                onClick={() => onEditTask(task)}
                aria-label={copy.home.editTask(task.title)}
              >
                <Pencil aria-hidden="true" />
                <span>{copy.actions.edit}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {tasks.length > 4 && (
        <button
          className="home-deadline-brief__expand focus-visible-control"
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((current) => !current)}
        >
          <span>
            {expanded
              ? copy.home.collapseDeadlines
              : copy.home.showRemainingDeadlines(hiddenCount)}
          </span>
          <ChevronRight aria-hidden="true" />
        </button>
      )}
    </section>
  );
}

function nowBriefHeading(period: HomeBriefPeriod): {
  eyebrow: string;
  title: string;
} {
  if (period === "morning") {
    return {
      eyebrow: copy.home.nowBriefMorningEyebrow,
      title: copy.home.nowBriefMorningTitle,
    };
  }
  if (period === "evening") {
    return {
      eyebrow: copy.home.nowBriefEveningEyebrow,
      title: copy.home.nowBriefEveningTitle,
    };
  }
  return {
    eyebrow: copy.home.nowBriefEyebrow,
    title: copy.home.nowBriefTitle,
  };
}

function briefingHeading(
  nextSchedule: ScheduleEntry | undefined,
  scheduleCount: number,
): string {
  if (nextSchedule) return copy.home.briefingWithNext(nextSchedule.title);
  if (scheduleCount) return copy.home.briefingWithSchedule(scheduleCount);
  return copy.home.briefingEmpty;
}

function briefingSummary(scheduleCount: number, taskCount: number): string {
  const parts = [`일정 ${scheduleCount}개`, `할 일 ${taskCount}개`];
  return parts.join(" · ");
}

function scheduleDetail(entry: ScheduleEntry): string {
  const time = `${formatTime(entry.startsAt)} · ${formatTime(entry.endsAt)}`;
  return entry.notes ? `${time} · ${entry.notes}` : time;
}

function relativeScheduleTime(value: string): string {
  const difference = new Date(value).getTime() - Date.now();
  const minutes = Math.round(difference / 60_000);
  if (minutes > 0 && minutes < 60) return `${minutes}분 뒤`;
  return formatTime(value);
}

function formatTime(value: string): string {
  return new Intl.DateTimeFormat("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

function dueLabel(value: string): string {
  return new Intl.DateTimeFormat("ko-KR", {
    month: "numeric",
    day: "numeric",
  }).format(new Date(value));
}

function taskDueLabel(task: Task): string {
  const state = taskDueState(task);
  return state === "later" ? dueLabel(task.dueAt ?? "") : dueStateLabel(state);
}

function dueStateLabel(state: TaskDueState): string {
  if (state === "overdue") return copy.home.overdue;
  if (state === "today") return copy.home.dueToday;
  if (state === "tomorrow") return copy.home.dueTomorrow;
  return "";
}

function formatDueTime(value: string): string {
  return new Intl.DateTimeFormat("ko-KR", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

export function commandStatus(
  job: AgentJob | undefined,
  message: ConversationMessage | undefined,
): { title: string; description: string; needsReview: boolean } | undefined {
  if (!job) return undefined;
  if (job.state === "waiting_approval") {
    return {
      title: copy.home.commandNeedsReview,
      description: copy.home.commandNeedsReviewDescription,
      needsReview: true,
    };
  }
  if (["failed", "cancelled"].includes(job.state) && message?.content.trim()) {
    return {
      title: copy.home.commandResponseReceived,
      description: message.content.trim(),
      needsReview: true,
    };
  }
  if (["failed", "cancelled", "declined"].includes(job.state)) {
    return {
      title: copy.home.commandFailedTitle,
      description: copy.home.commandFailed,
      needsReview: true,
    };
  }
  if (job.state === "completed") {
    return {
      title: copy.home.commandCompleted,
      description: message?.content || copy.home.commandCompletedDescription,
      needsReview: Boolean(message?.content),
    };
  }
  return {
    title: copy.home.commandProcessing,
    description: copy.home.commandProcessingDescription,
    needsReview: false,
  };
}
