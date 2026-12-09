import { mobileAssistantHomeCopy as mobileText } from "../copy/mobileAssistantHome";
import { requestStudioCopy as studio } from "../copy/requestStudio";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ListFilter,
  Sparkles,
  X,
} from "lucide-react";
import { SelectionCheckbox, SelectionMark } from "./SelectionCheckbox";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import {
  projectInflowPromotionReadiness,
  type ProjectInflowItem,
} from "../api/googleChat";
import { homeAppearanceCopy } from "../copy/homeAppearance";
import { registerMobileBackHandler } from "../mobileBack";
import { copy } from "../copy";
import { completionReviewCopy } from "../copy/completionReviews";
import {
  inflowReviewSnapshotKey,
  type InflowBatchReviewResult,
} from "../home-inflow-batch";
import {
  formatHomeInflowAge,
  homeInflowByReceivedDate,
  homeInflowOnDate,
} from "../home-inflow-dates";
import { planningViewRange } from "../planningRange";
import { focusWorkspaceActionTarget } from "./WorkspaceNextAction";
import { HomeInflowCalendarView } from "./home-inflow-calendar-view";
import {
  InflowItemRow,
  savedHomeAssignmentDecision,
  inflowConversationKey,
  isProjectInflowAttentionItem,
  type PromoteInflowInput,
} from "./ProjectInflowPanel";
import "./homeInflowBulk.css";
import "./homeInflowActivity.css";
import "./assignmentDecision.css";

type HomeInflowWorkCue = keyof typeof copy.projects.inflowHomeWorkCue;
const overviewOrder = ["review", "working", "queued", "attention"] as const;
type HomeInflowWorkOverview = ReadonlyArray<{
  kind: (typeof overviewOrder)[number];
  label: string;
}>;

function workCueFor(item: ProjectInflowItem): HomeInflowWorkCue {
  if (item.promotedTaskId) return "followUp";
  switch (item.analysisStatus) {
    case "queued":
      return "queued";
    case "claimed":
    case "running":
      return "working";
    case "refreshing":
      return "refreshing";
    case "failed":
      return "failed";
    case "stale":
      return "stale";
  }
  const readiness = projectInflowPromotionReadiness(item);
  if (readiness.canPromote) return "review";
  return readiness.reason === "analysis_stale" ? "stale" : "attention";
}

function summarizeWork(
  items: readonly ProjectInflowItem[],
): HomeInflowWorkOverview {
  const counts = { review: 0, working: 0, queued: 0, attention: 0 };
  for (const item of items) {
    const cue = workCueFor(item);
    if (cue === "followUp") continue;
    if (cue === "review" || cue === "queued") counts[cue]++;
    else if (cue === "working" || cue === "refreshing") counts.working++;
    else counts.attention++;
  }
  return overviewOrder.flatMap((kind) =>
    counts[kind]
      ? [
          {
            kind,
            label: copy.projects.inflowHomeWorkCounts[kind](counts[kind]),
          },
        ]
      : [],
  );
}

function QueueWorkCue({
  item,
  cue,
}: {
  item: ProjectInflowItem;
  cue: HomeInflowWorkCue;
}) {
  const passive = cue === "queued" || cue === "working" || cue === "refreshing";
  const suggestedAssignee = item.suggestedAssigneeName;
  const missingAssignee =
    !suggestedAssignee || !item.assigneeOptions?.includes(suggestedAssignee);
  const missingDeadline =
    !item.suggestedDueAt || !Number.isFinite(Date.parse(item.suggestedDueAt));
  const missing =
    cue === "review"
      ? missingAssignee && missingDeadline
        ? copy.projects.inflowHomePlanMissing.both
        : missingAssignee
          ? copy.projects.inflowHomePlanMissing.assignee
          : missingDeadline
            ? copy.projects.inflowHomePlanMissing.deadline
            : undefined
      : undefined;
  return (
    <span className="home-inflow-work-cue" data-work-cue={cue}>
      <span className="home-inflow-work-cue__label">
        {copy.projects.inflowHomeWorkCue[cue]}
        {!passive && <ChevronRight aria-hidden="true" />}
      </span>
      {missing && (
        <span className="home-inflow-work-cue__missing">{missing}</span>
      )}
    </span>
  );
}

export type MarkInflowsSeen = (
  items: readonly ProjectInflowItem[],
) => Promise<InflowBatchReviewResult>;

export type HomeAssignmentFeedback = {
  item: ProjectInflowItem;
  replaceForm: boolean;
  /** Approved on screen and waiting a few seconds before anything is written. */
  holding?: boolean;
  working: boolean;
  result: ReactNode;
  /** The same result as one line, for the AI home briefing. */
  line?: ReactNode;
};

export type HomeBriefReviewRequest = { itemId: string; question?: boolean };

function DetachedAssignment({
  feedback,
}: {
  feedback: HomeAssignmentFeedback;
}) {
  return createPortal(
    <div className="workspace-feedback-stack">{feedback.result}</div>,
    document.body,
  );
}

type HomeInflowReviewProps = {
  inlineReport?: "new" | "completion";
  inlineListDisclosure?: { open: boolean; toggle(): void };
  onInlineGroupChange?(
    kind: "new" | "existing" | "uncertain",
    count: number,
  ): void;
  planFirst?: boolean;
  /** Show the list or one request at a time, as in a side canvas. */
  singlePane?: boolean;
  /** List and detail side by side, with a request always open: the first until another is picked. */
  selectFirst?: boolean;
  /** A verified incident leads the list whatever its received time. */
  pinnedItemId?: string;
  /** Trailing controls that share the queue tabs' row, such as the desk's other destinations. */
  toolbarEnd?: ReactNode;
  /** Show only the request named by briefReviewRequest: no queue tabs and no way back to a list. */
  requestOnly?: boolean;
  /** The AI home briefing shows the assignment result as a line, so no floating box here. */
  lineInBriefing?: boolean;
  onReviewingChange?(reviewing: boolean): void;
  hasRequestSnapshot?: boolean;
  assignmentFeedback?: HomeAssignmentFeedback;
  completionReviews?: ReactNode;
  completionReviewCountLabel?: string;
  highlightedCompletionReviewId?: string;
  onFocusHandled?(id: number): void;
  focusRequest?: number;
  briefReviewRequest?: HomeBriefReviewRequest;
  openTabRequest?: { tab: "new" | "completion"; sequence: number };
  initialView?: "list" | "calendar";
  items: ProjectInflowItem[];
  saving: boolean;
  onPromote(item: ProjectInflowItem, input: PromoteInflowInput): Promise<void>;
  onDismiss(
    item: ProjectInflowItem,
    input?: { reason?: string; replyToSource?: boolean; markSeen?: boolean },
  ): Promise<void>;
  onMarkSeenMany?: MarkInflowsSeen;
  onRetryAnalysis(item: ProjectInflowItem): Promise<void>;
  onOpenDeliveryHistory?(): void;
  onReviewChange?(item: ProjectInflowItem): void;
  onOpenTask(taskId: string): Promise<void>;
};

const HOME_INFLOW_PREVIEW_SIZE = 4;
// "12월 8일 09:10" in the row, like the rest of the home; the full date stays in the hover title.
const homeInflowReceivedAtFormat = new Intl.DateTimeFormat("ko-KR", {
  month: "long",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const homeInflowReceivedAtFull = new Intl.DateTimeFormat("ko-KR", {
  dateStyle: "full",
  timeStyle: "short",
});

function useSinglePaneInflow() {
  const query = "(max-width: 1000px)";
  const [singlePane, setSinglePane] = useState(
    () => typeof window !== "undefined" && window.matchMedia(query).matches,
  );
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setSinglePane(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return singlePane;
}

// Restore the row's reading position, not just its visibility after the mobile header reappears.
function restoreQueueAnchor(queue: HTMLElement, row: HTMLElement, top: number) {
  let parent = queue.parentElement;
  while (
    parent &&
    !(
      parent.scrollHeight > parent.clientHeight &&
      /^(auto|scroll)$/.test(getComputedStyle(parent).overflowY)
    )
  ) {
    parent = parent.parentElement;
  }
  const viewport = parent ?? document.scrollingElement;
  if (viewport) viewport.scrollTop += row.getBoundingClientRect().top - top;
}

function useHomeInflowClock(enabled: boolean) {
  const [nowMs, setNowMs] = useState(Date.now);
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => {
      if (document.visibilityState !== "hidden") setNowMs(Date.now());
    };
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [enabled]);
  return nowMs;
}

export function HomeInflowReview({ ...props }: HomeInflowReviewProps) {
  const unread = useMemo(
    () => homeInflowPendingItems(props.items).filter((item) => !item.reviewed),
    [props.items],
  );
  const groups = useMemo(
    () => ({
      new: unread.filter(isNewHomeInflow),
      existing: unread.filter((item) => item.promotedTaskId),
      uncertain: unread.filter(isUncertainInflow),
    }),
    [unread],
  );
  const nowMs = useHomeInflowClock(unread.length > 0);
  const workOverview = useMemo(() => summarizeWork(unread), [unread]);
  type InflowTab = keyof typeof groups | "completion";
  const tabs: InflowTab[] = ["new", "existing", "uncertain"];
  const hasCompletion = Boolean(props.completionReviews);
  if (hasCompletion) tabs.push("completion");
  const initialTab: InflowTab =
    props.highlightedCompletionReviewId && hasCompletion
      ? "completion"
      : groups.new.length || props.assignmentFeedback
        ? "new"
        : groups.existing.length
          ? "existing"
          : groups.uncertain.length
            ? "uncertain"
            : props.planFirst &&
                props.completionReviewCountLabel &&
                hasCompletion
              ? "completion"
              : "new";
  const [chosenTab, setActiveTab] = useState<InflowTab>();
  // Snapshot and completion counts can arrive separately. Never pin an empty mount-time choice.
  const activeTab =
    chosenTab === "completion" && !hasCompletion
      ? initialTab
      : (chosenTab ?? initialTab);
  const onInlineGroupChange = props.onInlineGroupChange;
  useEffect(() => {
    if (activeTab !== "completion")
      onInlineGroupChange?.(activeTab, groups[activeTab].length);
  }, [activeTab, groups, onInlineGroupChange]);
  const focusTarget = useRef<HTMLDivElement>(null);
  const emptyRequestRef = useRef<HTMLParagraphElement>(null);
  const handledFocus = useRef<number | undefined>(undefined);
  const highlightedCompletionId = props.highlightedCompletionReviewId;
  const [deskListRequest, setDeskListRequest] = useState(0);
  useLayoutEffect(() => {
    const request = props.openTabRequest;
    if (!request) return;
    setActiveTab(request.tab);
    setDeskListRequest((n) => n + 1);
    if (!props.inlineReport)
      focusTarget.current
        ?.querySelector<HTMLElement>(`#home-inflow-tab-${request.tab}`)
        ?.focus({ preventScroll: true });
  }, [props.openTabRequest, props.inlineReport]);
  useLayoutEffect(() => {
    const request = props.briefReviewRequest;
    if (!request) return;
    const group = (["new", "existing", "uncertain"] as const).find((kind) =>
      groups[kind].some((item) => item.id === request.itemId),
    );
    setActiveTab(group ?? "new");
    // Only a new briefing request moves the tab; a later snapshot keeps the user's choice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.briefReviewRequest]);
  useEffect(() => {
    if (!highlightedCompletionId || !hasCompletion) return;
    setActiveTab("completion");
  }, [highlightedCompletionId, hasCompletion]);
  const receiptCount = useRef(0);
  const [decisionFinished, setDecisionFinished] = useState(false);
  const [reviewReceipt, setReviewReceipt] = useState<{
    id: number;
    message: string;
  }>();
  const showReceipt = (message: string) =>
    setReviewReceipt({ id: ++receiptCount.current, message });
  const handleDismiss: HomeInflowReviewProps["onDismiss"] = async (
    item,
    input,
  ) => {
    await props.onDismiss(item, input);
    if (input?.markSeen) showReceipt(copy.projects.inflowReviewMoved);
    else setDecisionFinished(true);
  };

  const markSeenMany = props.onMarkSeenMany;
  const handleMarkSeenMany: MarkInflowsSeen | undefined =
    markSeenMany &&
    (async (items) => {
      const result = await markSeenMany(items);
      if (result.updatedVersions.size) {
        showReceipt(copy.projects.inflowBulkSaved(result.updatedVersions.size));
      }
      return result;
    });

  useEffect(() => {
    if (!reviewReceipt && !decisionFinished) return;
    if (document.activeElement === document.body) {
      const fallback =
        focusTarget.current?.querySelector<HTMLButtonElement>(
          'button[role="tab"][aria-selected="true"]',
        ) ?? emptyRequestRef.current;
      fallback?.focus({ preventScroll: true });
    }
    if (decisionFinished) setDecisionFinished(false);
    if (!reviewReceipt) return;
    const timer = window.setTimeout(() => setReviewReceipt(undefined), 6_000);
    return () => window.clearTimeout(timer);
  }, [decisionFinished, reviewReceipt]);
  const receipt =
    typeof document === "undefined"
      ? null
      : createPortal(
          <div
            className="home-inflow-review__receipt"
            role="status"
            aria-atomic="true"
          >
            {reviewReceipt && (
              <p key={reviewReceipt.id}>{reviewReceipt.message}</p>
            )}
          </div>,
          document.body,
        );
  useEffect(() => {
    if (props.focusRequest && handledFocus.current !== props.focusRequest) {
      handledFocus.current = props.focusRequest;
      setDeskListRequest((n) => n + 1);
      props.onFocusHandled?.(props.focusRequest);
      const next = groups.new.length
        ? "new"
        : groups.existing.length
          ? "existing"
          : "uncertain";
      setActiveTab(next);
      const target =
        focusTarget.current?.querySelector<HTMLElement>(
          `#home-inflow-tab-${next}`,
        ) ?? emptyRequestRef.current;
      target?.scrollIntoView({ block: "nearest" });
      target?.focus({ preventScroll: true });
    }
  }, [
    props.focusRequest,
    groups.new.length,
    groups.existing.length,
    props.onFocusHandled,
  ]);
  if (
    !props.planFirst &&
    unread.length === 0 &&
    !hasCompletion &&
    !props.assignmentFeedback
  ) {
    return (
      <>
        {receipt}
        <p
          ref={emptyRequestRef}
          tabIndex={-1}
          className="home-inflow-tabs__empty"
          role="status"
        >
          {copy.home.inboxClear}
        </p>
      </>
    );
  }
  const showTabs = !props.inlineReport && !props.requestOnly;
  const tablist = (
    <div
      className="home-inflow-tabs"
      role="tablist"
      aria-label={copy.projects.inflowTabsLabel}
      data-completion={hasCompletion || undefined}
    >
      {tabs.map((kind, index) => (
        <button
          key={kind}
          id={`home-inflow-tab-${kind}`}
          className="focus-visible-control"
          type="button"
          role="tab"
          aria-selected={activeTab === kind}
          aria-controls={`home-inflow-panel-${kind}`}
          tabIndex={activeTab === kind ? 0 : -1}
          onClick={() => setActiveTab(kind)}
          onKeyDown={(event) => {
            const next =
              event.key === "Home"
                ? 0
                : event.key === "End"
                  ? tabs.length - 1
                  : event.key === "ArrowRight"
                    ? (index + 1) % tabs.length
                    : event.key === "ArrowLeft"
                      ? (index + tabs.length - 1) % tabs.length
                      : null;
            if (next === null) return;
            event.preventDefault();
            setActiveTab(tabs[next]);
            event.currentTarget.parentElement
              ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
              [next]?.focus();
          }}
        >
          <span className="home-inflow-tabs__full-label">
            {kind === "new"
              ? copy.projects.inflowNewTitle
              : kind === "completion"
                ? completionReviewCopy.tab
                : kind === "existing"
                  ? copy.projects.inflowExistingTitle
                  : copy.projects.inflowUncertainTitle}
          </span>
          <span className="home-inflow-tabs__short-label">
            {kind === "new"
              ? copy.projects.inflowNewTabShort
              : kind === "completion"
                ? completionReviewCopy.tab
                : kind === "existing"
                  ? copy.projects.inflowExistingTabShort
                  : copy.projects.inflowUncertainTitle}
          </span>
          {(kind !== "completion" || props.completionReviewCountLabel) && (
            <span className="home-inflow-tabs__count">
              {kind === "completion"
                ? props.completionReviewCountLabel
                : groups[kind].length}
            </span>
          )}
        </button>
      ))}
    </div>
  );

  return (
    <>
      {receipt}
      {activeTab !== "new" &&
        props.assignmentFeedback &&
        !(props.lineInBriefing && !props.assignmentFeedback.holding) && (
          <DetachedAssignment feedback={props.assignmentFeedback} />
        )}
      {props.planFirst && props.hasRequestSnapshot === false && (
        <p role="status">
          {homeAppearanceCopy.noSnapshot} {homeAppearanceCopy.reloadHint}
        </p>
      )}
      <div
        className="inflow-review-queues"
        data-brief-only={
          (props.inlineListDisclosure?.open === false && activeTab === "new") ||
          undefined
        }
        ref={focusTarget}
      >
        {props.inlineReport === "new" && (
          <div className="mobile-report-queue-tools">
            <label className="mobile-report-kind">
              <span className="sr-only">{mobileText.groupLabel}</span>
              <select
                aria-label={mobileText.groupLabel}
                value={activeTab === "completion" ? "new" : activeTab}
                onChange={(event) =>
                  setActiveTab(event.currentTarget.value as keyof typeof groups)
                }
              >
                {(["new", "existing", "uncertain"] as const).map((kind) => (
                  <option key={kind} value={kind}>
                    {kind === "new"
                      ? copy.projects.inflowNewTabShort
                      : kind === "existing"
                        ? copy.projects.inflowExistingTabShort
                        : copy.projects.inflowUncertainTitle}{" "}
                    · {groups[kind].length}
                  </option>
                ))}
              </select>
            </label>
            {activeTab === "new" && props.inlineListDisclosure && (
              <button
                id="mobile-report-toggle-list"
                type="button"
                aria-controls="home-inflow-panel-new"
                aria-expanded={props.inlineListDisclosure.open}
                onClick={props.inlineListDisclosure.toggle}
                className="mobile-report-list-toggle focus-visible-control"
              >
                {props.inlineListDisclosure.open
                  ? mobileText.backToBrief
                  : mobileText.showFullList}
                <ChevronDown aria-hidden="true" />
              </button>
            )}
          </div>
        )}
        {props.toolbarEnd ? (
          <div className="home-inflow-tabbar">
            {showTabs && tablist}
            {props.toolbarEnd}
          </div>
        ) : (
          showTabs && tablist
        )}
        {tabs.map((kind) => (
          <div
            key={kind}
            className="home-inflow-tab-panel"
            id={`home-inflow-panel-${kind}`}
            role="tabpanel"
            aria-label={
              props.inlineReport ? copy.projects.inflowTabsLabel : undefined
            }
            aria-labelledby={
              props.inlineReport ? undefined : `home-inflow-tab-${kind}`
            }
            hidden={
              activeTab !== kind ||
              (kind === "new" && props.inlineListDisclosure?.open === false)
            }
          >
            {kind === "completion" ? (
              props.completionReviews
            ) : groups[kind].length > 0 ||
              (kind === "new" && props.assignmentFeedback) ? (
              <HomeInflowGroup
                {...props}
                deskListRequest={deskListRequest}
                onReviewingChange={
                  activeTab === kind ? props.onReviewingChange : undefined
                }
                briefReviewRequest={
                  activeTab === kind && (kind === "new" || props.requestOnly)
                    ? props.briefReviewRequest
                    : undefined
                }
                workOverview={kind === "new" ? workOverview : undefined}
                assignmentFeedback={
                  kind === "new" && activeTab === "new"
                    ? props.assignmentFeedback
                    : undefined
                }
                items={groups[kind]}
                kind={kind}
                nowMs={nowMs}
                onDismiss={handleDismiss}
                onMarkSeenMany={kind !== "new" ? handleMarkSeenMany : undefined}
              />
            ) : (
              <p className="home-inflow-tabs__empty" tabIndex={0}>
                {kind === "new"
                  ? copy.projects.inflowNewEmpty
                  : kind === "existing"
                    ? copy.projects.inflowExistingEmpty
                    : copy.projects.inflowUncertainEmpty}
              </p>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

function HomeInflowGroup({
  items,
  planFirst,
  singlePane,
  selectFirst,
  pinnedItemId,
  deskListRequest,
  onReviewingChange,
  assignmentFeedback,
  briefReviewRequest,
  requestOnly,
  lineInBriefing,
  saving,
  onPromote,
  onDismiss,
  onMarkSeenMany,
  onRetryAnalysis,
  onOpenDeliveryHistory,
  onReviewChange,
  onOpenTask,
  workOverview,
  kind,
  nowMs,
  initialView = "list",
}: HomeInflowReviewProps & {
  deskListRequest: number;
  kind: "new" | "existing" | "uncertain";
  nowMs: number;
  workOverview?: HomeInflowWorkOverview;
}) {
  const narrow = useSinglePaneInflow() || Boolean(singlePane);
  const mobile = narrow || Boolean(planFirst);
  const decisionInbox = Boolean(planFirst && kind === "new");
  const [, setDraftVersion] = useState(0);
  const refreshDecision = useCallback(() => setDraftVersion((n) => n + 1), []);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const lastListRequest = useRef(deskListRequest);
  useLayoutEffect(() => {
    if (lastListRequest.current !== deskListRequest) setMobileDetailOpen(false);
    lastListRequest.current = deskListRequest;
  }, [deskListRequest]);
  const titleId = `home-inflow-title-${kind}`;
  const detailId = `home-inflow-detail-title-${kind}`;
  const queueTitleId = `home-inflow-queue-title-${kind}`;
  const queueCountId = `home-inflow-queue-count-${kind}`;
  const reviewRef = useRef<HTMLDivElement>(null);
  const queueRef = useRef<HTMLOListElement>(null);
  const calendarResultTitleRef = useRef<HTMLHeadingElement>(null);
  const detailRef = useRef<HTMLElement>(null);
  const mobileBackRef = useRef<HTMLButtonElement>(null);
  const singleDetailWasOpen = useRef(false);
  const lastOpenDecision = useRef<string>(undefined);
  const returnQueue = useRef<{
    scrollTop: number;
    rowIndex: number;
    viewportTop?: number;
    id?: string;
  }>({ scrollTop: 0, rowIndex: 0 });
  const [queueOverflows, setQueueOverflows] = useState(false);
  const allItems = useMemo(() => {
    const ordered = homeInflowByReceivedDate(
      items.filter(isProjectInflowAttentionItem),
    );
    const pinned = ordered.findIndex(({ id }) => id === pinnedItemId);
    return pinned > 0
      ? [ordered[pinned], ...ordered.filter((_, index) => index !== pinned)]
      : ordered;
  }, [items, pinnedItemId]);
  const preferenceKey = `home-inflow-view-${kind}`;
  const [preferredView, setView] = useState<"list" | "calendar">(() => {
    if (planFirst) return initialView;
    try {
      const stored = window.sessionStorage.getItem(preferenceKey);
      return stored === "calendar" || stored === "list" ? stored : initialView;
    } catch {
      return initialView;
    }
  });
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [bulkSaving, setBulkSaving] = useState(0);
  const [bulkFailed, setBulkFailed] = useState(0);
  const batchInFlight = useRef(false);
  const bulkTrigger = useRef<HTMLButtonElement>(null);
  const bulkSelectAll = useRef<HTMLInputElement>(null);
  const bulkCancel = useRef<HTMLButtonElement>(null);
  const bulkConfirm = useRef<HTMLButtonElement>(null);
  const wasSelecting = useRef(false);
  const selectedForBulk = allItems.filter((item) =>
    picked.has(inflowReviewSnapshotKey(item)),
  );
  const allPicked = allItems.length === selectedForBulk.length;
  const view = selecting ? "list" : preferredView;

  function closeBulk() {
    setSelecting(false);
    setPicked(new Set());
    setBulkFailed(0);
  }

  async function confirmBulk() {
    if (
      !onMarkSeenMany ||
      saving ||
      batchInFlight.current ||
      !selectedForBulk.length
    )
      return;
    batchInFlight.current = true;
    setBulkSaving(selectedForBulk.length);
    setBulkFailed(0);
    try {
      const result = await onMarkSeenMany(selectedForBulk);
      if (!result.failed.length) {
        closeBulk();
      } else {
        setPicked(new Set(result.failed.map(inflowReviewSnapshotKey)));
        setBulkFailed(result.failed.length);
      }
    } catch {
      setBulkFailed(selectedForBulk.length);
    } finally {
      batchInFlight.current = false;
      setBulkSaving(0);
    }
  }

  useLayoutEffect(() => {
    const entered = wasSelecting.current !== selecting;
    wasSelecting.current = selecting;
    const target = selecting ? bulkSelectAll.current : bulkTrigger.current;
    if (entered && target?.getClientRects().length) {
      target.focus({ preventScroll: true });
    }
  }, [selecting]);

  useLayoutEffect(() => {
    if (!bulkFailed || bulkSaving || document.activeElement !== document.body)
      return;
    const target = bulkConfirm.current?.disabled
      ? bulkCancel.current
      : bulkConfirm.current;
    if (target?.getClientRects().length) {
      target.focus({ preventScroll: true });
    }
  }, [bulkFailed, bulkSaving]);

  useEffect(() => {
    if (!selecting) return;
    return registerMobileBackHandler(() => {
      if (!reviewRef.current?.getClientRects().length) return false;
      if (!batchInFlight.current) closeBulk();
      return true;
    }, 60);
  }, [selecting]);

  const previousDetailView = useRef(view);
  const [showAll, setShowAll] = useState(false);
  const [range, setRange] = useState(() => planningViewRange("month"));
  const [calendarDetailOpen, setCalendarDetailOpen] = useState(false);
  const [calendarReveal, setCalendarReveal] = useState(0);
  const handledCalendarReveal = useRef(0);
  const visibleItems = useMemo(() => {
    if (view === "calendar") return homeInflowOnDate(allItems, range.anchor);
    return allItems;
  }, [allItems, view, range.anchor]);
  const showDetail = view === "list" || calendarDetailOpen;
  const calendarDay = view === "calendar" ? range.anchor.getTime() : undefined;

  useLayoutEffect(() => {
    returnQueue.current = { scrollTop: 0, rowIndex: 0 };
    if (queueRef.current) queueRef.current.scrollTop = 0;
  }, [view, calendarDay, showDetail]);

  useEffect(() => {
    const queue = queueRef.current;
    if (!queue || !showDetail) return;
    const measure = () => {
      setQueueOverflows(
        queue.clientHeight > 0 && queue.scrollHeight > queue.clientHeight + 1,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(queue);
    for (const row of queue.children) observer.observe(row);
    return () => observer.disconnect();
  }, [visibleItems, showDetail, showAll, selecting]);
  const [selectedConversationId, setSelectedConversationId] =
    useState<string>();
  const [revealPrepared, setRevealPrepared] = useState<string>();

  const retainedRequest =
    assignmentFeedback &&
    inflowConversationKey(assignmentFeedback.item) === selectedConversationId
      ? assignmentFeedback.item
      : undefined;
  const selectedItem =
    visibleItems.find(
      (item) => inflowConversationKey(item) === selectedConversationId,
    ) ??
    retainedRequest ??
    (view === "calendar" ? visibleItems[0] : undefined);
  // Beside an open request the list scrolls on its own, so it never stops at a "show the rest" row.
  const listBeside =
    Boolean(selectFirst) && decisionInbox && !narrow && view === "list";
  const queueItems = visibleHomeInflowItems(
    visibleItems,
    selecting || view === "calendar" || showAll || listBeside,
  );
  const openPreparedItem = useCallback(
    (item: ProjectInflowItem) => {
      const id = inflowConversationKey(item);
      const receivedAt = new Date(item.receivedAt);
      const openInCalendar =
        view === "calendar" && Number.isFinite(receivedAt.getTime());
      if (openInCalendar) {
        setRange(planningViewRange(range.mode, receivedAt));
        setCalendarDetailOpen(true);
      } else {
        if (view === "calendar") {
          setView("list");
          setShowAll(true);
        } else if (
          !queueItems.some((row) => inflowConversationKey(row) === id)
        ) {
          setShowAll(true);
        }
      }
      const rows = openInCalendar
        ? homeInflowOnDate(allItems, receivedAt)
        : allItems;
      returnQueue.current = {
        scrollTop: queueRef.current?.scrollTop ?? 0,
        rowIndex: Math.max(0, rows.indexOf(item)),
      };
      setSelectedConversationId(id);
      setMobileDetailOpen(true);
      setRevealPrepared(id);
    },
    [allItems, queueItems, range.mode, view],
  );
  const consumedBriefReview = useRef<HomeBriefReviewRequest | undefined>(
    undefined,
  );
  useLayoutEffect(() => {
    if (
      !briefReviewRequest ||
      consumedBriefReview.current === briefReviewRequest
    )
      return;
    consumedBriefReview.current = briefReviewRequest;
    const candidate = allItems.find(
      ({ id }) => id === briefReviewRequest.itemId,
    );
    if (
      candidate &&
      (requestOnly || projectInflowPromotionReadiness(candidate).canPromote)
    )
      openPreparedItem(candidate);
  }, [allItems, briefReviewRequest, openPreparedItem, requestOnly]);
  const displayedItem =
    !selecting && (!mobile || mobileDetailOpen) ? selectedItem : undefined;
  const activeConversation = displayedItem
    ? inflowConversationKey(displayedItem)
    : undefined;
  const inlineAssignment =
    showDetail &&
    assignmentFeedback &&
    activeConversation === inflowConversationKey(assignmentFeedback.item)
      ? assignmentFeedback
      : undefined;
  const isSingleDetail = mobile && Boolean(showDetail && displayedItem);
  const splitDecision = decisionInbox && !narrow && view === "list";
  // Opened on its own, so it must not pull focus or scroll the page the way a pick does.
  const quietOpen = useRef(false);
  const firstQueued = queueItems[0];
  useLayoutEffect(() => {
    if (!selectFirst || !splitDecision || selecting) return;
    if (mobileDetailOpen && selectedItem) return;
    const next = selectedItem ?? firstQueued;
    if (!next) return;
    quietOpen.current = true;
    setSelectedConversationId(inflowConversationKey(next));
    setMobileDetailOpen(true);
  }, [
    selectFirst,
    splitDecision,
    selecting,
    mobileDetailOpen,
    selectedItem,
    firstQueued,
  ]);
  useLayoutEffect(() => {
    if (!planFirst || !onReviewingChange) return;
    onReviewingChange(isSingleDetail);
    return () => onReviewingChange(false);
  }, [planFirst, onReviewingChange, isSingleDetail]);
  const replacingForm = inlineAssignment?.replaceForm === true;
  const previousPlanFirst = useRef(planFirst);
  useLayoutEffect(() => {
    if (!previousPlanFirst.current && planFirst && selectedConversationId)
      setMobileDetailOpen(true);
    previousPlanFirst.current = planFirst;
  }, [planFirst, selectedConversationId]);

  useLayoutEffect(() => {
    if (!replacingForm) return;
    detailRef.current
      ?.querySelector(planFirst ? ".request-execution" : ".inflow-work-stage")
      ?.scrollIntoView({
        block: "nearest",
        behavior: "instant",
      });
  }, [activeConversation, replacingForm, planFirst]);

  useLayoutEffect(() => {
    if (!revealPrepared || revealPrepared !== activeConversation) return;
    const title = detailRef.current?.querySelector<HTMLElement>(
      "[data-workspace-action-target]",
    );
    focusWorkspaceActionTarget(title);
    setRevealPrepared(undefined);
  }, [activeConversation, revealPrepared]);

  // Run after the calendar's own focus restoration. Focus the title, not the scroll region.
  useEffect(() => {
    if (handledCalendarReveal.current === calendarReveal) return;
    handledCalendarReveal.current = calendarReveal;
    if (view !== "calendar") return;
    const title = calendarResultTitleRef.current;
    if (!title?.getClientRects().length) return;
    title.scrollIntoView({
      block: "center",
      inline: "nearest",
      behavior: "instant",
    });
    title.focus({ preventScroll: true });
  }, [calendarReveal, view]);

  useEffect(() => {
    if (!isSingleDetail) return;
    return registerMobileBackHandler(() => {
      if (!reviewRef.current?.getClientRects().length) return false;
      setMobileDetailOpen(false);
      return true;
    }, 60);
  }, [isSingleDetail]);

  useLayoutEffect(() => {
    const changedView = previousDetailView.current !== view;
    previousDetailView.current = view;
    const detail = detailRef.current;
    if (!detail?.getClientRects().length) return;
    detail.scrollTop = 0;
    if (!mobile && !changedView) {
      // Bring the whole panel into view, so the plan's approve button is on screen with it.
      detail.scrollIntoView({
        block: "nearest",
        inline: "nearest",
        behavior: "instant",
      });
    }
  }, [activeConversation, mobile, view]);

  useLayoutEffect(() => {
    const wasOpen = singleDetailWasOpen.current;
    singleDetailWasOpen.current = isSingleDetail;
    const switched =
      decisionInbox &&
      isSingleDetail &&
      activeConversation !== lastOpenDecision.current;
    lastOpenDecision.current = isSingleDetail ? activeConversation : undefined;
    if (quietOpen.current && isSingleDetail) {
      quietOpen.current = false;
      return;
    }
    if (isSingleDetail && (!wasOpen || switched)) {
      const detail = detailRef.current;
      if (!detail?.getClientRects().length) return;
      const queueTabs =
        decisionInbox && !splitDecision
          ? detail
              .closest(".inflow-review-queues")
              ?.querySelector(".home-inflow-tabs")
          : null;
      const anchor = splitDecision
        ? (detail.querySelector(".assignment-decision__actions") ??
          mobileBackRef.current)
        : (queueTabs ?? detail);
      anchor?.scrollIntoView({
        block: splitDecision ? "nearest" : "start",
        inline: "nearest",
        behavior: "instant",
      });
      const focusTarget = decisionInbox
        ? detail.querySelector<HTMLElement>("[data-decision-heading]")
        : undefined;
      (
        focusTarget ??
        mobileBackRef.current ??
        detail.querySelector<HTMLElement>("[data-workspace-action-target]")
      )?.focus({ preventScroll: true });
    } else if (!isSingleDetail && wasOpen) {
      const queue = queueRef.current;
      if (!queue?.getClientRects().length) return;
      const { scrollTop, rowIndex, viewportTop, id } = returnQueue.current;
      queue.scrollTop = scrollTop;
      const rows = queue.querySelectorAll<HTMLButtonElement>("button");
      const row =
        (id
          ? Array.from(rows).find((el) => el.dataset.decisionRow === id)
          : undefined) ??
        queue.querySelector<HTMLButtonElement>('[aria-pressed="true"]') ??
        rows[Math.min(rowIndex, rows.length - 1)];
      row?.focus({ preventScroll: true });
      if (
        decisionInbox &&
        row &&
        viewportTop !== undefined &&
        row.dataset.decisionRow === id
      ) {
        restoreQueueAnchor(queue, row, viewportTop);
        // Closing detail also restores the home toolbar. Its layout is committed by our parent.
        const frame = requestAnimationFrame(() => {
          if (row.isConnected && document.activeElement === row)
            restoreQueueAnchor(queue, row, viewportTop);
        });
        return () => cancelAnimationFrame(frame);
      }
      row?.scrollIntoView({
        block: "nearest",
        inline: "nearest",
        behavior: "instant",
      });
    }
  }, [isSingleDetail, splitDecision, decisionInbox, activeConversation]);

  if (!allItems.length && !assignmentFeedback) return null;
  const dateLabel = new Intl.DateTimeFormat("ko-KR", {
    month: "long",
    day: "numeric",
    weekday: "short",
  }).format(range.anchor);

  const viewControls = (
    <div
      className="home-inflow__view-controls"
      role="group"
      aria-label={copy.projects.inflowHomeViews}
    >
      {(["list", "calendar"] as const).map((mode) => (
        <button
          type="button"
          key={mode}
          className="focus-visible-control"
          aria-pressed={view === mode}
          data-active={view === mode}
          data-view-mode={mode}
          onClick={(event) => {
            if (view === mode) return;
            // Beside the list the switch heads the list pane, so it moves when the view changes:
            // keep focus on the button just pressed.
            const section = event.currentTarget.closest(".home-inflow");
            requestAnimationFrame(() =>
              section
                ?.querySelector<HTMLElement>(
                  `.home-inflow__view-controls [data-view-mode="${mode}"]`,
                )
                ?.focus({ preventScroll: true }),
            );
            setView(mode);
            setSelectedConversationId(undefined);
            setMobileDetailOpen(false);
            try {
              window.sessionStorage.setItem(preferenceKey, mode);
            } catch {
              // The current view remains usable when storage is unavailable.
            }
          }}
        >
          {mode === "list"
            ? copy.projects.inflowHomeListView
            : copy.projects.inflowHomeCalendarView}
        </button>
      ))}
      {onMarkSeenMany && (
        <button
          ref={bulkTrigger}
          type="button"
          className="focus-visible-control home-inflow-bulk__trigger"
          disabled={saving}
          onClick={() => {
            setMobileDetailOpen(false);
            setSelecting(true);
          }}
        >
          {copy.projects.inflowBulkSelect}
        </button>
      )}
    </div>
  );

  return (
    <section
      className="home-inflow"
      data-decision-inbox={decisionInbox || undefined}
      aria-labelledby={titleId}
      data-view={view}
      data-detail-open={showDetail}
      data-bulk-selection={selecting || undefined}
      onKeyDown={(event) => {
        if (
          event.key !== "Escape" ||
          event.defaultPrevented ||
          event.nativeEvent.isComposing
        )
          return;
        if (selecting) {
          event.stopPropagation();
          event.preventDefault();
          if (!batchInFlight.current) closeBulk();
        } else if (
          decisionInbox &&
          isSingleDetail &&
          event.target instanceof HTMLElement &&
          detailRef.current?.contains(event.target)
        ) {
          if (
            event.target.closest(
              "input, textarea, select, [contenteditable=true], dialog[open]",
            )
          )
            return;
          const openSection = event.target.closest("details[open]");
          if (openSection instanceof HTMLDetailsElement) {
            openSection.open = false;
            openSection.querySelector("summary")?.focus();
          } else {
            setMobileDetailOpen(false);
          }
          event.preventDefault();
          event.stopPropagation();
        }
      }}
    >
      {assignmentFeedback &&
        !inlineAssignment &&
        !(lineInBriefing && !assignmentFeedback.holding) && (
          <DetachedAssignment feedback={assignmentFeedback} />
        )}
      <header className="home-inflow__heading">
        <div className="home-inflow__heading-copy">
          <h2 id={titleId}>
            {kind === "new"
              ? planFirst
                ? studio.unread
                : copy.projects.inflowNewTitle
              : kind === "existing"
                ? copy.projects.inflowExistingTitle
                : copy.projects.inflowUncertainTitle}
          </h2>
          <p>
            {kind === "new"
              ? copy.projects.inflowHomeDescription
              : kind === "existing"
                ? copy.projects.inflowExistingDescription
                : copy.projects.inflowUncertainDescription}
          </p>
        </div>
        <strong
          aria-label={copy.projects.inflowHomeRequestCount(allItems.length)}
        >
          {allItems.length}
        </strong>
      </header>

      {!planFirst &&
        !selecting &&
        !isSingleDetail &&
        Boolean(workOverview?.length) && (
          <div className="home-inflow-work-overview">
            <div
              className="home-inflow-work-overview__counts"
              aria-label={copy.projects.inflowHomeWorkOverview}
              role="group"
            >
              <Sparkles aria-hidden="true" />
              <ul>
                {workOverview?.map(({ kind, label }) => (
                  <li key={kind} data-work-count={kind}>
                    {label}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}

      {selecting ? (
        <div
          className="home-inflow-bulk__toolbar selection-bar"
          role="group"
          aria-label={copy.projects.inflowBulkToolbar}
        >
          <label className="selection-bar__all">
            <SelectionCheckbox
              inputRef={bulkSelectAll}
              label={copy.projects.inflowBulkSelectAll(allItems.length)}
              checked={allItems.length > 0 && allPicked}
              mixed={selectedForBulk.length > 0 && !allPicked}
              disabled={saving || !!bulkSaving || !allItems.length}
              onChange={(checked) =>
                setPicked(
                  new Set(checked ? allItems.map(inflowReviewSnapshotKey) : []),
                )
              }
            />
            {copy.projects.inflowBulkSelectAll(allItems.length)}
          </label>
          <span className="selection-bar__count" role="status">
            {copy.projects.inflowBulkCount(selectedForBulk.length)}
          </span>
          <button
            ref={bulkCancel}
            className="secondary-button focus-visible-control"
            type="button"
            disabled={!!bulkSaving}
            onClick={closeBulk}
          >
            {copy.projects.inflowBulkCancel}
          </button>
          <button
            className="primary-button focus-visible-control home-inflow-bulk__confirm"
            ref={bulkConfirm}
            type="button"
            disabled={saving || !!bulkSaving || !selectedForBulk.length}
            onClick={() => void confirmBulk()}
          >
            {bulkSaving
              ? copy.projects.inflowBulkSaving(bulkSaving)
              : copy.projects.inflowBulkConfirm(selectedForBulk.length)}
          </button>
          {bulkSaving > 0 && (
            <span className="sr-only" role="status">
              {copy.projects.inflowBulkSaving(bulkSaving)}
            </span>
          )}
          {bulkFailed > 0 && (
            <p className="inline-alert home-inflow-bulk__notice" role="alert">
              {copy.projects.inflowBulkRetry(bulkFailed)}
            </p>
          )}
          {!bulkSaving && picked.size !== selectedForBulk.length && (
            <p className="inline-alert home-inflow-bulk__notice" role="status">
              {copy.projects.inflowBulkChanged}
            </p>
          )}
        </div>
      ) : (
        !listBeside && viewControls
      )}
      <div className="home-inflow-review" ref={reviewRef}>
        {view === "calendar" && (
          <HomeInflowCalendarView
            kind={kind}
            range={range}
            items={allItems}
            onRangeChange={(next) => {
              setRange(next);
              setSelectedConversationId(undefined);
            }}
            onSelectItem={(item) => {
              setRange(
                planningViewRange(range.mode, new Date(item.receivedAt)),
              );
              setSelectedConversationId(inflowConversationKey(item));
              setMobileDetailOpen(false);
              setCalendarDetailOpen(true);
              setCalendarReveal((reveal) => reveal + 1);
            }}
            onSelectDate={(date) => {
              setRange(planningViewRange(range.mode, date));
              setSelectedConversationId(undefined);
              setMobileDetailOpen(false);
              setCalendarDetailOpen(true);
              setCalendarReveal((reveal) => reveal + 1);
            }}
          />
        )}
        {showDetail && (
          <div
            className="home-inflow-review__selection"
            data-mobile-detail={isSingleDetail && !splitDecision}
            data-decision-split={(splitDecision && isSingleDetail) || undefined}
            data-has-selection={Boolean(displayedItem)}
          >
            <aside
              className="home-inflow-review__queue"
              aria-labelledby={
                view === "calendar"
                  ? `${queueTitleId} ${queueCountId}`
                  : queueTitleId
              }
            >
              <div className="home-inflow-review__queue-heading">
                {view === "calendar" ? (
                  <h3
                    ref={calendarResultTitleRef}
                    className="home-inflow-review__result-title focus-visible-control"
                    id={queueTitleId}
                    aria-describedby={queueCountId}
                    tabIndex={-1}
                  >
                    {copy.projects.inflowHomeReceivedOn(dateLabel)}
                  </h3>
                ) : (
                  <strong id={queueTitleId}>
                    {copy.projects.inflowHomeQueueTitle}
                  </strong>
                )}
                <span id={queueCountId}>
                  {view === "calendar"
                    ? `${visibleItems.length}건`
                    : visibleItems.length}
                </span>
                {listBeside && !selecting && viewControls}
                {view === "calendar" && (
                  <button
                    type="button"
                    className="home-inflow-review__close focus-visible-control"
                    aria-label={copy.projects.inflowHomeCloseDetail}
                    onClick={() => {
                      setCalendarDetailOpen(false);
                      const selectedDate =
                        reviewRef.current?.querySelector<HTMLButtonElement>(
                          '.planning-calendar__day[aria-pressed="true"], .planning-week__date[aria-pressed="true"]',
                        );
                      selectedDate?.scrollIntoView({
                        block: "nearest",
                        inline: "nearest",
                        behavior: "instant",
                      });
                      selectedDate?.focus({ preventScroll: true });
                    }}
                  >
                    <X aria-hidden="true" />
                  </button>
                )}
              </div>
              <ol ref={queueRef}>
                {queueItems.map((item, rowIndex) => {
                  const conversationId = inflowConversationKey(item);
                  const snapshot = selecting
                    ? inflowReviewSnapshotKey(item)
                    : "";
                  const active = selecting
                    ? picked.has(snapshot)
                    : conversationId ===
                      (selectedItem
                        ? inflowConversationKey(selectedItem)
                        : undefined);
                  const workCue = workCueFor(item);
                  const decision =
                    decisionInbox && workCue === "review" && !selecting
                      ? savedHomeAssignmentDecision(item)
                      : undefined;
                  const priority =
                    kind === "new" && workCue === "review"
                      ? newWorkPriority(item)
                      : undefined;
                  const receivedAt = new Date(item.receivedAt);
                  const age = formatHomeInflowAge(receivedAt.getTime(), nowMs);
                  return (
                    <li key={conversationId}>
                      <button
                        className="home-inflow-review__queue-item focus-visible-control"
                        type="button"
                        role={selecting ? "checkbox" : undefined}
                        aria-checked={selecting ? active : undefined}
                        aria-pressed={
                          selecting
                            ? undefined
                            : active && (!decisionInbox || isSingleDetail)
                        }
                        data-active={
                          !selecting &&
                          active &&
                          (!decisionInbox || isSingleDetail)
                        }
                        data-decision-row={
                          decisionInbox ? conversationId : undefined
                        }
                        data-picked={selecting ? active : undefined}
                        disabled={selecting && (saving || !!bulkSaving)}
                        onClick={(event) => {
                          if (selecting) {
                            setPicked((current) => {
                              const next = new Set(current);
                              if (next.has(snapshot)) next.delete(snapshot);
                              else next.add(snapshot);
                              return next;
                            });
                            return;
                          }
                          returnQueue.current = {
                            scrollTop: queueRef.current?.scrollTop ?? 0,
                            rowIndex,
                            ...(decisionInbox && {
                              viewportTop:
                                event.currentTarget.getBoundingClientRect().top,
                              id: conversationId,
                            }),
                          };
                          setSelectedConversationId(conversationId);
                          setMobileDetailOpen(true);
                        }}
                      >
                        {selecting && (
                          <SelectionMark
                            checked={active}
                            className="home-inflow-bulk__mark"
                          />
                        )}
                        <span className="home-inflow-review__queue-summary">
                          <span className="home-inflow-review__queue-title-line">
                            <span className="home-inflow-review__queue-title">
                              {item.suggestedTaskTitle ||
                                (decisionInbox ? studio.untitled : "")}
                            </span>
                            {priority !== undefined && (
                              <span
                                className="home-inflow-review__priority"
                                data-priority={priority}
                              >
                                <span className="sr-only">
                                  {copy.projects.inflowPriorityLabel}{" "}
                                </span>
                                {copy.projects.inflowPriorityLevels[priority]}
                              </span>
                            )}
                            {decisionInbox && (
                              <ChevronRight
                                className="assignment-decision-row__open"
                                aria-hidden="true"
                              />
                            )}
                          </span>
                          <span className="home-inflow-review__queue-origin">
                            {decision ? (
                              <span
                                className="assignment-decision-cue"
                                data-decision={decision.kind}
                              >
                                {decision.kind === "ready" ? (
                                  <CheckCircle2 aria-hidden="true" />
                                ) : (
                                  <ListFilter aria-hidden="true" />
                                )}
                                <b>
                                  {decision.kind === "ready"
                                    ? studio.ready
                                    : studio.judgment}
                                </b>
                                <span>
                                  {decision.kind === "ready"
                                    ? decision.assignee || studio.noAssignee
                                    : studio.choose(
                                        decision.missing
                                          .map((field) => studio.fields[field])
                                          .join("·"),
                                      )}
                                </span>
                              </span>
                            ) : (
                              !selecting && (
                                <QueueWorkCue item={item} cue={workCue} />
                              )
                            )}
                            <small>{item.sourceName}</small>
                          </span>
                        </span>
                        <span className="home-inflow-review__queue-meta">
                          <strong>
                            {decisionInbox && <span>{studio.sender} </span>}
                            {item.senderName ??
                              copy.projects.inflowSenderPending}
                          </strong>
                          {Number.isFinite(receivedAt.getTime()) ? (
                            <span className="home-inflow-review__received">
                              {age && (
                                <span className="home-inflow-review__elapsed">
                                  {age}
                                </span>
                              )}
                              <time
                                dateTime={item.receivedAt}
                                title={homeInflowReceivedAtFull.format(
                                  receivedAt,
                                )}
                              >
                                {homeInflowReceivedAtFormat.format(receivedAt)}
                              </time>
                            </span>
                          ) : (
                            <span>{copy.projects.inflowHomeDatePending}</span>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
              {!selecting &&
                !listBeside &&
                view === "list" &&
                visibleItems.length > HOME_INFLOW_PREVIEW_SIZE && (
                  <button
                    type="button"
                    className="home-inflow-review__expand text-button focus-visible-control"
                    aria-expanded={showAll}
                    onClick={() => {
                      if (
                        showAll &&
                        !visibleHomeInflowItems(visibleItems, false).some(
                          (item) =>
                            inflowConversationKey(item) ===
                            selectedConversationId,
                        )
                      ) {
                        setSelectedConversationId(undefined);
                        setMobileDetailOpen(false);
                      }
                      setShowAll(!showAll);
                    }}
                  >
                    {showAll
                      ? copy.home.inboxLess
                      : copy.home.inboxMore(
                          visibleItems.length - HOME_INFLOW_PREVIEW_SIZE,
                        )}
                  </button>
                )}
              {queueOverflows && (
                <p className="home-inflow-review__scroll-hint">
                  <ChevronDown aria-hidden="true" />
                  {copy.projects.inflowHomeScrollHint}
                </p>
              )}
            </aside>

            {displayedItem ? (
              <section
                ref={detailRef}
                className="home-inflow-review__detail"
                aria-labelledby={detailId}
              >
                <header>
                  {mobile &&
                    !requestOnly &&
                    !(selectFirst && splitDecision) && (
                      <button
                        ref={mobileBackRef}
                        type="button"
                        className="secondary-button focus-visible-control"
                        onClick={() => {
                          setMobileDetailOpen(false);
                        }}
                      >
                        {splitDecision ? (
                          <X aria-hidden="true" />
                        ) : (
                          <ArrowLeft aria-hidden="true" />
                        )}
                        {splitDecision ? studio.closeDetail : "요청 목록으로"}
                      </button>
                    )}
                  <span>{copy.projects.inflowHomeSelectedLabel}</span>
                  <strong
                    id={detailId}
                    tabIndex={-1}
                    data-workspace-action-target
                    className="focus-visible-control"
                  >
                    {decisionInbox
                      ? `${studio.sender} · ${displayedItem.senderName || copy.projects.inflowSenderPending}`
                      : copy.projects.inflowHomeSelectedRequest(
                          displayedItem.senderName || "",
                        )}
                  </strong>
                </header>
                <ul>
                  <InflowItemRow
                    key={inflowConversationKey(displayedItem)}
                    inlinePromotion
                    planFirst={planFirst}
                    onDecisionDraftChange={
                      decisionInbox ? refreshDecision : undefined
                    }
                    questionRequest={
                      briefReviewRequest?.question &&
                      briefReviewRequest.itemId === displayedItem.id
                        ? briefReviewRequest
                        : undefined
                    }
                    homeAssignmentResult={inlineAssignment}
                    item={displayedItem}
                    saving={saving}
                    onPromote={onPromote}
                    onDismiss={onDismiss}
                    onRetryAnalysis={onRetryAnalysis}
                    onOpenDeliveryHistory={onOpenDeliveryHistory}
                    onReviewChange={onReviewChange}
                    onOpenTask={(taskId) => void onOpenTask(taskId)}
                  />
                </ul>
              </section>
            ) : (
              view === "calendar" &&
              !selectedItem && (
                <div className="home-inflow-review__empty" role="status">
                  <strong>{copy.projects.inflowHomeDateEmpty}</strong>
                  <p>{copy.projects.inflowHomeDateEmptyHelp}</p>
                </div>
              )
            )}
          </div>
        )}
      </div>
    </section>
  );
}

export function homeInflowPendingItems(
  items: ProjectInflowItem[],
): ProjectInflowItem[] {
  return items.filter((item) => item.status === "pending");
}

export function isUncertainInflow(item: ProjectInflowItem): boolean {
  return (
    !item.promotedTaskId &&
    (item.analysisStatus === "failed" ||
      (item.analysisClassification != null &&
        item.analysisClassification !== "new_task"))
  );
}

export function isNewHomeInflow(item: ProjectInflowItem): boolean {
  return (
    item.status === "pending" &&
    !item.reviewed &&
    !item.promotedTaskId &&
    !isUncertainInflow(item)
  );
}

export function visibleHomeInflowItems(
  items: ProjectInflowItem[],
  showAll: boolean,
): ProjectInflowItem[] {
  return showAll ? items : items.slice(0, HOME_INFLOW_PREVIEW_SIZE);
}

function newWorkPriority(item: ProjectInflowItem): 0 | 1 | 2 | 3 | undefined {
  if (
    item.analysisClassification !== "new_task" ||
    item.analysisStatus !== "ready"
  )
    return undefined;
  const value = item.suggestedPriority;
  return value === 0 || value === 1 || value === 2 || value === 3
    ? value
    : undefined;
}

export function resolveHomeInflowSelection(
  items: ProjectInflowItem[],
  selectedConversationId: string | undefined,
): ProjectInflowItem | undefined {
  return (
    items.find(
      (item) => inflowConversationKey(item) === selectedConversationId,
    ) ?? items[0]
  );
}
