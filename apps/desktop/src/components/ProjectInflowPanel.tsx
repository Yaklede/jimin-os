import { isApprovalUndone } from "../approvalHold";
import { requestStudioCopy as studio } from "../copy/requestStudio";
import { quotedDeadlineDay } from "../assistantBrief";
import { assistantBriefCopy } from "../copy/assistantBrief";
import { workspaceScrollport } from "../workspaceScroll";
import {
  Check,
  CheckCircle2,
  ChevronRight,
  CornerUpLeft,
  Eye,
  ExternalLink,
  Inbox,
  Link2,
  ListFilter,
  Pencil,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { homeAppearanceCopy } from "../copy/homeAppearance";
import { RequestQuestion } from "./RequestQuestion";
import { ActivityOrb } from "./AssistantActivity";
import {
  FormEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  type GoogleChatAccount,
  type GoogleChatSpace,
  type ProjectGoogleChatSource,
  type ChatSourcePurpose,
  type InflowAssignmentQuote,
  type ProjectInflowItem,
  type ProjectInflowPromotionBlockReason,
  type ProjectInflowReferenceDocument,
  projectInflowPromotionReadiness,
} from "../api/googleChat";
import type { TaskWorkKind } from "../api/planning";
import { copy } from "../copy";
import { chatRoutingCopy as routingCopy } from "../copy/chatRouting";
import "./chatRouting.css";
import { deliveryAttentionCopy } from "../copy/deliveryAttention";
import { inflowNeedsDeliveryAttention } from "../inflowDeliveryState";
import { reviewedAssignmentPreview } from "../assignmentPreview";
import {
  homeAssignmentDecision,
  isAssignmentPriority,
  type DecisionField,
} from "../homeAssignmentDecision";
import { registerMobileBackHandler } from "../mobileBack";
import { itsmSyncCandidates } from "../itsmSync";
import "./assignmentPreview.css";
import "./assignmentInline.css";
import "./homeInflowActivity.css";
import {
  DeadlinePicker,
  isoToSeoulLocalDateTime,
  seoulLocalDateTimeToIso,
} from "./DeadlinePicker";
import { LinkifiedText, SafeExternalLink } from "./ExternalTextLink";
import {
  GoogleChatAccountSettings,
  GoogleChatRecoveryNotice,
} from "./ProjectChatAccounts";
import { needsGoogleChatReauthorization } from "../googleChatRecovery";
import type { GoogleChatAuthFeedback } from "../googleChatRecovery";
import { TicketPromptDraft } from "./TicketPromptDraft";
import { inflowTicketPromptSource } from "../ticket-prompt";
import {
  InflowPromotionDialog,
  inflowPromotionDialogCopy,
} from "./InflowPromotionDialog";
import { Spinner } from "./Spinner";

const registrationDeadlineFormat = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  month: "long",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

type ProjectInflowPanelProps = {
  view: "inbox" | "connections";
  accountAuthorization: GoogleChatAuthFeedback;
  accountLoadFailed?: boolean;
  onReloadAccounts?(): void;
  accountsAvailable: boolean | undefined;
  accounts: GoogleChatAccount[];
  spaces: GoogleChatSpace[];
  sources: ProjectGoogleChatSource[];
  items: ProjectInflowItem[];
  loading: boolean;
  saving: boolean;
  problemMessage?: string;
  onConnectAccount(): Promise<void>;
  onDisconnectAccount?(account: GoogleChatAccount): Promise<void>;
  onLoadSpaces(accountId: string): Promise<void>;
  onCreateSource(input: {
    accountId: string;
    spaceName: string;
    displayName: string;
    acknowledgeWithReaction: boolean;
    importHistory: boolean;
    purpose?: ChatSourcePurpose;
  }): Promise<void>;
  onUpdateSourcePurpose?(
    source: ProjectGoogleChatSource,
    purpose: ChatSourcePurpose,
  ): Promise<void>;
  onManageConnections?(): void;
  onDeleteSource(source: ProjectGoogleChatSource): Promise<void>;
  onSyncSource(source: ProjectGoogleChatSource): Promise<void>;
  onPromote(item: ProjectInflowItem, input: PromoteInflowInput): Promise<void>;
  onDismiss(
    item: ProjectInflowItem,
    input?: { reason?: string; replyToSource?: boolean; markSeen?: boolean },
  ): Promise<void>;
  onRetryAnalysis(item: ProjectInflowItem): Promise<void>;
  onOpenDeliveryHistory?(): void;
  onReviewChange?(item: ProjectInflowItem): void;
  onOpenTask(taskId: string): void;
};

export type PromoteInflowInput = {
  workKind?: TaskWorkKind;
  title: string;
  notes: string;
  assignmentContent?: string;
  itsmIssueUrl?: string;
  skipItsmSync?: boolean;
  assigneeName?: string;
  priority: number;
  dueAt: string | null;
  withoutDeadline: boolean;
};

export type InflowDraftField =
  | "workKind"
  | "title"
  | "notes"
  | "assigneeName"
  | "priority"
  | "dueAt"
  | "withoutDeadline"
  | "itsmIssueUrl"
  | "skipItsmSync";

export type InflowDraftValues = {
  itsmIssueUrl?: string;
  skipItsmSync?: boolean;
  workKind?: TaskWorkKind;
  title: string;
  notes: string;
  assigneeName: string;
  priority: string;
  dueAt: string;
  withoutDeadline: boolean;
};

type PersistedInflowDraft = {
  savedAt: number;
  baseRevision: number;
  dirtyFields: InflowDraftField[];
} & InflowDraftValues;

export function ProjectInflowPanel({
  view,
  accountAuthorization,
  accountLoadFailed,
  onReloadAccounts,
  accountsAvailable,
  accounts,
  spaces,
  sources,
  items,
  loading,
  saving,
  problemMessage,
  onConnectAccount,
  onDisconnectAccount,
  onLoadSpaces,
  onCreateSource,
  onUpdateSourcePurpose,
  onManageConnections,
  onDeleteSource,
  onSyncSource,
  onPromote,
  onDismiss,
  onRetryAnalysis,
  onOpenDeliveryHistory,
  onReviewChange,
  onOpenTask,
}: ProjectInflowPanelProps) {
  const activeAccounts = useMemo(
    () => accounts.filter((account) => account.status === "active"),
    [accounts],
  );
  const connectedHere = useMemo(() => {
    const counts = new Map<string, number>();
    for (const source of sources)
      counts.set(source.accountId, (counts.get(source.accountId) ?? 0) + 1);
    return counts;
  }, [sources]);
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [roomFormOpen, setRoomFormOpen] = useState(false);
  const accountId = activeAccounts.some(
    (account) => account.id === selectedAccountId,
  )
    ? selectedAccountId
    : (activeAccounts.find((account) => connectedHere.has(account.id))?.id ??
      (connectedHere.size === 0 ? activeAccounts[0]?.id : undefined) ??
      "");
  const [spaceName, setSpaceName] = useState("");
  const [acknowledge, setAcknowledge] = useState(true);
  const [importHistory, setImportHistory] = useState(false);
  const [purpose, setPurpose] = useState<ChatSourcePurpose>("inflow");
  const pendingItems = items.filter((item) => item.status === "pending");
  const newItems = pendingItems.filter(
    (item) => !item.promotedTaskId && !item.reviewed,
  );
  const existingItems = pendingItems.filter(
    (item) => item.promotedTaskId && !item.reviewed,
  );
  const reviewedItems = pendingItems.filter((item) => item.reviewed);
  const handledItems = items
    .filter((item) => item.status !== "pending")
    .slice(0, 12);
  const managing = view === "connections";

  useEffect(() => {
    if (!managing || !roomFormOpen) return;
    setSpaceName("");
    if (accountId) void onLoadSpaces(accountId);
  }, [accountId, managing, onLoadSpaces, roomFormOpen]);

  useEffect(() => {
    if (!spaces.some((space) => space.name === spaceName)) setSpaceName("");
  }, [spaceName, spaces]);

  async function addSource(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const space = spaces.find((item) => item.name === spaceName);
    if (!accountId || !space) return;
    await onCreateSource({
      accountId,
      spaceName: space.name,
      displayName: space.displayName,
      acknowledgeWithReaction: purpose !== "delivery" && acknowledge,
      importHistory: purpose !== "delivery" && importHistory,
      purpose,
    });
    setSpaceName("");
  }

  return (
    <section
      className="project-inflow"
      aria-labelledby={managing ? undefined : "project-inflow-title"}
      aria-label={managing ? copy.projects.manageChatConnections : undefined}
    >
      {!managing && (
        <header className="project-inflow__heading">
          <div className="project-inflow__heading-icon" aria-hidden="true">
            <Inbox />
          </div>
          <div>
            <h3 id="project-inflow-title">{copy.projects.inflowTitle}</h3>
            <p>{copy.projects.inflowDescription}</p>
          </div>
        </header>
      )}

      {problemMessage && (
        <p className="inline-alert" role="alert">
          {problemMessage}
        </p>
      )}

      {managing && (
        <GoogleChatAccountSettings
          accounts={accounts}
          auth={accountAuthorization}
          available={accountsAvailable}
          busy={saving}
          loadFailed={accountLoadFailed}
          onReload={onReloadAccounts}
          connectedHere={connectedHere}
          onConnect={onConnectAccount}
          onDisconnect={onDisconnectAccount}
        />
      )}
      {!managing && (
        <GoogleChatRecoveryNotice
          accounts={accounts.filter(
            (account) =>
              connectedHere.has(account.id) &&
              needsGoogleChatReauthorization(account),
          )}
          available={accountsAvailable}
          auth={accountAuthorization}
          onConnect={onConnectAccount}
        />
      )}

      {managing && (activeAccounts.length > 0 || sources.length > 0) && (
        <h3 className="project-chat-settings__subheading">
          {copy.projects.connectedChatRooms}
        </h3>
      )}

      {managing && sources.length > 0 && (
        <ul className="project-inflow__sources" aria-label="연결된 Chat 공간">
          {sources.map((source) => (
            <li key={source.id}>
              <div>
                <strong>{source.displayName}</strong>
                <span>{source.accountEmail}</span>
                <span>{routingCopy[source.purpose ?? "inflow"]}</span>
                {onUpdateSourcePurpose && (
                  <SourcePurposeControl
                    source={source}
                    saving={saving}
                    onSave={onUpdateSourcePurpose}
                  />
                )}
              </div>
              <div className="project-inflow__source-actions">
                {source.acknowledgeWithReaction &&
                  source.purpose !== "delivery" && (
                    <span className="project-inflow__ack-state">
                      <Eye aria-hidden="true" /> 확인 표시
                    </span>
                  )}
                <button
                  className="icon-button focus-visible-control"
                  type="button"
                  aria-label={`${source.displayName} ${copy.projects.inflowRefresh}`}
                  disabled={loading || saving}
                  onClick={() => void onSyncSource(source)}
                >
                  <RefreshCw aria-hidden="true" />
                </button>
                <button
                  className="icon-button focus-visible-control"
                  type="button"
                  aria-label={`${source.displayName} ${copy.projects.inflowRemoveSource}`}
                  disabled={saving}
                  onClick={() => void onDeleteSource(source)}
                >
                  <Trash2 aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {managing && activeAccounts.length > 0 && (
        <details
          className="project-goals-drawer project-chat-room-adder"
          onToggle={(event) => setRoomFormOpen(event.currentTarget.open)}
        >
          <summary className="focus-visible-control">
            <strong>{copy.projects.addChatRoom}</strong>
            <ChevronRight aria-hidden="true" />
          </summary>
          <form
            className="project-inflow__source-form"
            onSubmit={(event) => void addSource(event)}
          >
            <label>
              <span>{copy.projects.inflowAccountLabel}</span>
              <select
                aria-label={copy.projects.inflowAccountLabel}
                value={accountId}
                disabled={saving}
                onChange={(event) => {
                  setSelectedAccountId(event.target.value);
                  setSpaceName("");
                }}
              >
                <option value="" disabled>
                  {copy.projects.inflowChooseAccount}
                </option>
                {activeAccounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.email}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>
                {purpose === "delivery"
                  ? routingCopy.room
                  : copy.projects.inflowSpaceLabel}
              </span>
              <select
                aria-label={
                  purpose === "delivery"
                    ? routingCopy.room
                    : copy.projects.inflowSpaceLabel
                }
                value={spaceName}
                disabled={!accountId || loading || saving}
                onChange={(event) => setSpaceName(event.target.value)}
              >
                <option value="">{copy.projects.inflowChooseSpace}</option>
                {spaces.map((space) => (
                  <option key={space.name} value={space.name}>
                    {space.displayName}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>{routingCopy.purpose}</span>
              <select
                aria-label={routingCopy.purpose}
                value={purpose}
                disabled={saving}
                onChange={(event) =>
                  setPurpose(event.target.value as ChatSourcePurpose)
                }
              >
                <option value="inflow">{routingCopy.inflow}</option>
                <option value="delivery">{routingCopy.delivery}</option>
                <option value="both">{routingCopy.both}</option>
              </select>
            </label>
            <p>
              {purpose === "delivery"
                ? routingCopy.deliveryHelp
                : routingCopy.purposeHelp}
            </p>
            <div className="project-inflow__source-form-actions">
              <label className="project-inflow__acknowledge">
                <input
                  type="checkbox"
                  aria-label={copy.projects.inflowAckLabel}
                  checked={purpose !== "delivery" && acknowledge}
                  disabled={saving || purpose === "delivery"}
                  onChange={(event) => setAcknowledge(event.target.checked)}
                />
                <span>{copy.projects.inflowAckLabel}</span>
              </label>
              <label className="project-inflow__acknowledge">
                <input
                  type="checkbox"
                  aria-label={copy.projects.inflowImportHistoryLabel}
                  checked={purpose !== "delivery" && importHistory}
                  disabled={saving || purpose === "delivery"}
                  onChange={(event) => setImportHistory(event.target.checked)}
                />
                <span>{copy.projects.inflowImportHistoryLabel}</span>
              </label>
              <button
                className="secondary-button focus-visible-control"
                type="submit"
                disabled={!accountId || !spaceName || saving}
              >
                {saving ? <Spinner /> : <Link2 aria-hidden="true" />}
                {copy.projects.inflowAddSource}
              </button>
            </div>
          </form>
        </details>
      )}

      {sources.length === 0 && !loading && !problemMessage && (
        <div className="project-inflow__connect">
          <p className="project-inflow__empty">
            {copy.projects.inflowNoSource}
          </p>
          {!managing && onManageConnections && (
            <button
              type="button"
              className="secondary-button focus-visible-control"
              onClick={onManageConnections}
            >
              {copy.projects.manageChatConnections}
            </button>
          )}
        </div>
      )}

      {!managing && (sources.length > 0 || loading) && (
        <div className="project-inflow__items" aria-busy={loading}>
          {loading && items.length === 0 ? (
            <p className="project-inflow__empty">
              <Spinner /> 새 메시지를 확인하고 있어요.
            </p>
          ) : items.length === 0 ? (
            <p className="project-inflow__empty">{copy.projects.inflowEmpty}</p>
          ) : (
            <>
              {pendingItems.length === 0 && (
                <p className="project-inflow__empty project-inflow__empty--pending">
                  {copy.projects.inflowEmpty}
                </p>
              )}
              <InflowItemList
                title={copy.projects.inflowNewTitle}
                items={newItems}
                saving={saving}
                onPromote={onPromote}
                onDismiss={onDismiss}
                onRetryAnalysis={onRetryAnalysis}
                onOpenDeliveryHistory={onOpenDeliveryHistory}
                onReviewChange={onReviewChange}
                onOpenTask={onOpenTask}
              />
              <InflowItemList
                title={copy.projects.inflowExistingTitle}
                items={existingItems}
                saving={saving}
                onPromote={onPromote}
                onDismiss={onDismiss}
                onRetryAnalysis={onRetryAnalysis}
                onOpenDeliveryHistory={onOpenDeliveryHistory}
                onReviewChange={onReviewChange}
                onOpenTask={onOpenTask}
              />
              {reviewedItems.length > 0 && (
                <details className="project-inflow__history">
                  <summary className="focus-visible-control">
                    {copy.projects.inflowReviewedTitle} · {reviewedItems.length}
                    개
                  </summary>
                  <InflowItemList
                    title={copy.projects.inflowReviewedTitle}
                    items={reviewedItems}
                    saving={saving}
                    onPromote={onPromote}
                    onDismiss={onDismiss}
                    onRetryAnalysis={onRetryAnalysis}
                    onOpenDeliveryHistory={onOpenDeliveryHistory}
                    onReviewChange={onReviewChange}
                    onOpenTask={onOpenTask}
                  />
                </details>
              )}
              {handledItems.length > 0 && (
                <details className="project-inflow__history">
                  <summary className="focus-visible-control">
                    <span>
                      <strong>{copy.projects.inflowRecentTitle}</strong>
                      <small>{handledItems.length}건</small>
                    </span>
                    <span className="project-inflow__history-open">
                      {copy.projects.inflowHistoryOpen}
                    </span>
                    <span className="project-inflow__history-close">
                      {copy.projects.inflowHistoryClose}
                    </span>
                  </summary>
                  <InflowItemList
                    title={copy.projects.inflowRecentTitle}
                    items={handledItems}
                    saving={saving}
                    onPromote={onPromote}
                    onDismiss={onDismiss}
                    onRetryAnalysis={onRetryAnalysis}
                    onOpenDeliveryHistory={onOpenDeliveryHistory}
                    onReviewChange={onReviewChange}
                    onOpenTask={onOpenTask}
                    hideHeading
                  />
                </details>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}

function SourcePurposeControl({
  source,
  saving,
  onSave,
}: {
  source: ProjectGoogleChatSource;
  saving: boolean;
  onSave(
    source: ProjectGoogleChatSource,
    purpose: ChatSourcePurpose,
  ): Promise<void>;
}) {
  const current = source.purpose ?? "inflow";
  const [purpose, setPurpose] = useState<ChatSourcePurpose>(current);
  const previous = useRef(current);
  useEffect(() => {
    if (purpose === previous.current) setPurpose(current);
    previous.current = current;
  }, [current, purpose]);
  return (
    <div className="project-chat-role">
      <select
        aria-label={`${source.displayName} ${routingCopy.purpose}`}
        value={purpose}
        disabled={saving}
        onChange={(event) =>
          setPurpose(event.target.value as ChatSourcePurpose)
        }
      >
        <option value="inflow">{routingCopy.inflow}</option>
        <option value="delivery">{routingCopy.delivery}</option>
        <option value="both">{routingCopy.both}</option>
      </select>
      <button
        type="button"
        className="secondary-button focus-visible-control"
        disabled={saving || purpose === current}
        onClick={() => void onSave(source, purpose).catch(() => undefined)}
      >
        {routingCopy.savePurpose}
      </button>
    </div>
  );
}

export function InflowItemList({
  title,
  items,
  saving,
  onPromote,
  onDismiss,
  onRetryAnalysis,
  onOpenDeliveryHistory,
  onReviewChange,
  onOpenTask,
  hideHeading = false,
}: {
  title: string;
  items: ProjectInflowItem[];
  saving: boolean;
  onPromote(item: ProjectInflowItem, input: PromoteInflowInput): Promise<void>;
  onDismiss(
    item: ProjectInflowItem,
    input?: { reason?: string; replyToSource?: boolean; markSeen?: boolean },
  ): Promise<void>;
  onRetryAnalysis(item: ProjectInflowItem): Promise<void>;
  onOpenDeliveryHistory?(): void;
  onReviewChange?(item: ProjectInflowItem): void;
  onOpenTask(taskId: string): void;
  hideHeading?: boolean;
}) {
  if (items.length === 0) return null;
  return (
    <section
      className="project-inflow__group"
      {...(hideHeading
        ? { "aria-label": title }
        : { "aria-labelledby": `inflow-${title}` })}
    >
      {!hideHeading && <h4 id={`inflow-${title}`}>{title}</h4>}
      <ul>
        {items.map((item) => (
          <InflowItemRow
            key={inflowConversationKey(item)}
            item={item}
            saving={saving}
            onPromote={onPromote}
            onDismiss={onDismiss}
            onRetryAnalysis={onRetryAnalysis}
            onOpenDeliveryHistory={onOpenDeliveryHistory}
            onReviewChange={onReviewChange}
            onOpenTask={onOpenTask}
          />
        ))}
      </ul>
    </section>
  );
}

export function InflowItemRow({
  item,
  saving,
  onPromote,
  onDismiss,
  onRetryAnalysis,
  onOpenDeliveryHistory,
  onReviewChange,
  onOpenTask,
  inlinePromotion = false,
  planFirst = false,
  questionRequest,
  homeAssignmentResult,
  onDecisionDraftChange,
}: {
  item: ProjectInflowItem;
  saving: boolean;
  onPromote(item: ProjectInflowItem, input: PromoteInflowInput): Promise<void>;
  onDismiss(
    item: ProjectInflowItem,
    input?: { reason?: string; replyToSource?: boolean; markSeen?: boolean },
  ): Promise<void>;
  onRetryAnalysis(item: ProjectInflowItem): Promise<void>;
  onOpenDeliveryHistory?(): void;
  onReviewChange?(item: ProjectInflowItem): void;
  onOpenTask?(taskId: string): void;
  inlinePromotion?: boolean;
  planFirst?: boolean;
  questionRequest?: { itemId: string };
  homeAssignmentResult?: {
    replaceForm: boolean;
    working: boolean;
    holding?: boolean;
    result: ReactNode;
  };
  onDecisionDraftChange?(): void;
}) {
  const conversationId = inflowConversationKey(item);
  const restoredDraft = useMemo(
    () => readInflowDraft(conversationId),
    [conversationId],
  );
  const [editing, setEditing] = useState(false);
  const [planEditing, setPlanEditing] = useState(false);
  const [extraFieldsOpen, setExtraFieldsOpen] = useState(false);
  const planFormRef = useRef<HTMLFormElement>(null);
  const planEditButton = useRef<HTMLButtonElement>(null);
  const planReturnScroll = useRef<
    { viewport: HTMLElement; top: number } | undefined
  >(undefined);
  const movePlanFocus = useRef<DecisionField | "return" | undefined>(undefined);
  const [hasDraft, setHasDraft] = useState(Boolean(restoredDraft));
  const titleInputRef = useRef<HTMLInputElement>(null);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const wasEditingRef = useRef(editing);
  const [promoting, setPromoting] = useState(false);
  const submittingPromotion = useRef(false);
  const [promotionError, setPromotionError] = useState<string>();
  const [dismissEditing, setDismissEditing] = useState(false);
  const [dismissReason, setDismissReason] = useState("");
  const [replyToSource, setReplyToSource] = useState(false);
  const [dismissing, setDismissing] = useState(false);
  const [dismissError, setDismissError] = useState<string>();
  const messages = item.messages ?? [
    {
      senderName: item.senderName,
      contentText: item.contentText,
      receivedAt: item.receivedAt,
    },
  ];
  const suggestedTitle =
    item.suggestedTaskTitle ||
    (planFirst && item.analysisStatus === "ready"
      ? ""
      : "대화를 업무로 정리하고 있어요");
  const referenceLinks = item.referenceLinks ?? [];
  const referenceDocuments = item.referenceDocuments ?? [];
  const itsmCandidates = itsmSyncCandidates(referenceDocuments);
  const [itsmIssueUrl, setItsmIssueUrl] = useState(
    () =>
      restoredDraft?.itsmIssueUrl ??
      (itsmCandidates.length === 1 ? itsmCandidates[0] : ""),
  );
  const [skipItsmSync, setSkipItsmSync] = useState(
    () => restoredDraft?.skipItsmSync ?? false,
  );
  const itsmSelectionRequired =
    itsmCandidates.length > 0 &&
    !skipItsmSync &&
    !itsmCandidates.includes(itsmIssueUrl);
  const messageCount = item.messageCount ?? messages.length;
  const firstReceivedAt = item.firstReceivedAt ?? item.receivedAt;
  const assigneeOptions = useMemo(
    () => item.assigneeOptions ?? [],
    [item.assigneeOptions],
  );
  const suggestedAssignee =
    item.suggestedAssigneeName &&
    assigneeOptions.includes(item.suggestedAssigneeName)
      ? item.suggestedAssigneeName
      : "";
  const sourceRevision = item.sourceRevision ?? 0;
  const analyzedRevision = item.analyzedRevision;
  const [title, setTitle] = useState(
    () => restoredDraft?.title ?? suggestedTitle,
  );
  const [notes, setNotes] = useState(
    () => restoredDraft?.notes ?? item.suggestedTaskNotes,
  );
  const [assigneeName, setAssigneeName] = useState(
    () => restoredDraft?.assigneeName ?? suggestedAssignee,
  );
  const [dueAt, setDueAt] = useState(
    () => restoredDraft?.dueAt ?? isoToSeoulLocalDateTime(item.suggestedDueAt),
  );
  const [withoutDeadline, setWithoutDeadline] = useState(
    () => restoredDraft?.withoutDeadline ?? false,
  );
  const [dueProblem, setDueProblem] = useState(false);
  const initialPriority =
    planFirst && !isAssignmentPriority(item.suggestedPriority)
      ? ""
      : String(item.suggestedPriority ?? 1);
  const [priority, setPriority] = useState(
    () => restoredDraft?.priority ?? initialPriority,
  );
  const dirtyFieldsRef = useRef(
    new Set<InflowDraftField>(restoredDraft?.dirtyFields ?? []),
  );
  const priorityChosen =
    priority !== "" &&
    isAssignmentPriority(Number(priority)) &&
    (dirtyFieldsRef.current.has("priority") ||
      isAssignmentPriority(item.suggestedPriority));
  const [draftBaseRevision, setDraftBaseRevision] = useState(
    () => restoredDraft?.baseRevision ?? analyzedRevision ?? sourceRevision,
  );
  const [contextOpen, setContextOpen] = useState(false);
  const contextSummaryRef = useRef<HTMLElement | null>(null);
  const sourceDisclosureRef = useRef<HTMLDetailsElement | null>(null);
  const modalContextSummaryRef = useRef<HTMLElement | null>(null);
  const contextFocusFrameRef = useRef<number | undefined>(undefined);
  const analysisReady = item.analysisStatus === "ready";
  const analysisFailed = item.analysisStatus === "failed";
  const analysisRefreshing = item.analysisStatus === "refreshing";
  const analysisStale = item.analysisStatus === "stale";
  const hasUsableAnalysis =
    analysisReady || analysisRefreshing || analysisStale;
  const hasNewReplies =
    (editing || (inlinePromotion && hasDraft)) &&
    sourceRevision > draftBaseRevision;
  const newReplyCount = Math.max(1, sourceRevision - draftBaseRevision);
  const existingTaskFollowUp = isExistingTaskFollowUp(item);
  const promotionReadiness = projectInflowPromotionReadiness(item);
  const promotionProblem = promotionReadiness.canPromote
    ? undefined
    : projectInflowPromotionProblem(promotionReadiness.reason);
  const inlineReady =
    inlinePromotion &&
    item.status === "pending" &&
    !existingTaskFollowUp &&
    hasUsableAnalysis &&
    (promotionReadiness.canPromote || hasDraft);
  const assignmentDraft = item.analysisClassification === "new_task";
  const queuedAnalysis = item.analysisStatus === "queued";
  const activeAnalysis = ["claimed", "running", "refreshing"].includes(
    item.analysisStatus,
  );
  const homeStage = homeAssignmentResult?.replaceForm
    ? "reflect"
    : !inlinePromotion || item.status !== "pending" || existingTaskFollowUp
      ? undefined
      : activeAnalysis || queuedAnalysis
        ? "analysis"
        : inlineReady && assignmentDraft
          ? "review"
          : undefined;
  const previousStage = useRef(homeStage);
  const [revealPlan, setRevealPlan] = useState(false);
  useLayoutEffect(() => {
    setRevealPlan(
      previousStage.current === "analysis" && homeStage === "review",
    );
    previousStage.current = homeStage;
  }, [homeStage]);
  const priorityLevels = copy.projects.inflowPriorityLevels;
  const proposedPriority = item.suggestedPriority ?? 1;
  const suggestedDueAt = isoToSeoulLocalDateTime(item.suggestedDueAt);
  const deadline = resolvePromotionDeadline(dueAt, withoutDeadline);
  const registrationSummary = inflowRegistrationSummary(
    assigneeName,
    item.notifiableAssigneeNames,
    deadline,
    // Untouched and with no suggested time: the source named only a day.
    !dueAt && !suggestedDueAt
      ? item.assignmentEvidence?.deadline?.quote
      : undefined,
  );
  const { canNotifyAssignee } = registrationSummary;
  const registrationSummaryId = `inflow-registration-summary-${item.id}`;
  const assignmentPreview = reviewedAssignmentPreview({
    projectTitle: item.projectName,
    title,
    content: notes,
    assigneeName,
    priority: Number(priority),
    dueAt: deadline?.dueAt ?? null,
    referenceLinks,
  });

  useEffect(() => {
    if (editing) titleInputRef.current?.focus();
    else if (wasEditingRef.current) editButtonRef.current?.focus();
    wasEditingRef.current = editing;
  }, [editing]);

  useEffect(() => {
    if (!hasUsableAnalysis) return;
    const dirtyFields = dirtyFieldsRef.current;
    const merged = mergeInflowDraftValues(
      {
        title,
        notes,
        assigneeName,
        priority,
        dueAt,
        withoutDeadline,
      },
      {
        title: suggestedTitle,
        notes: item.suggestedTaskNotes,
        assigneeName: suggestedAssignee,
        dueAt: isoToSeoulLocalDateTime(item.suggestedDueAt),
        withoutDeadline: false,
        priority: initialPriority,
      },
      hasDraft ? dirtyFields : [],
    );
    setTitle(merged.title);
    setNotes(merged.notes);
    setAssigneeName(merged.assigneeName);
    setDueAt(merged.dueAt);
    setWithoutDeadline(merged.withoutDeadline);
    setPriority(merged.priority);
    if (!hasDraft) dirtyFields.clear();
    setDraftBaseRevision((current) =>
      nextInflowDraftBaseRevision(current, analyzedRevision, hasDraft),
    );
  }, [
    analyzedRevision,
    hasDraft,
    hasUsableAnalysis,
    assigneeName,
    dueAt,
    item.suggestedDueAt,
    item.suggestedPriority,
    initialPriority,
    item.suggestedTaskNotes,
    notes,
    priority,
    suggestedAssignee,
    suggestedTitle,
    title,
    withoutDeadline,
  ]);

  useEffect(() => {
    if (item.status !== "pending" || item.promotedTaskId) {
      clearInflowDraft(conversationId);
      return;
    }
    if (!hasDraft) return;
    writeInflowDraft(conversationId, {
      itsmIssueUrl,
      skipItsmSync,
      savedAt: Date.now(),
      baseRevision: draftBaseRevision,
      title,
      notes,
      assigneeName,
      priority,
      dueAt,
      withoutDeadline,
      dirtyFields: [...dirtyFieldsRef.current],
    });
    onDecisionDraftChange?.();
  }, [
    onDecisionDraftChange,
    assigneeName,
    conversationId,
    draftBaseRevision,
    dueAt,
    hasDraft,
    item.promotedTaskId,
    item.status,
    notes,
    priority,
    title,
    withoutDeadline,
    itsmIssueUrl,
    skipItsmSync,
  ]);

  useEffect(
    () => () => {
      if (contextFocusFrameRef.current !== undefined) {
        window.cancelAnimationFrame(contextFocusFrameRef.current);
      }
    },
    [],
  );

  function markDirty(field: InflowDraftField) {
    dirtyFieldsRef.current.add(field);
    if (!hasDraft) {
      setDraftBaseRevision(analyzedRevision ?? sourceRevision);
      setHasDraft(true);
    }
  }

  function openConversationContext() {
    if (sourceDisclosureRef.current) sourceDisclosureRef.current.open = true;
    setContextOpen(true);
    if (contextFocusFrameRef.current !== undefined) {
      window.cancelAnimationFrame(contextFocusFrameRef.current);
    }
    const reduceMotion =
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    contextFocusFrameRef.current = window.requestAnimationFrame(() => {
      contextFocusFrameRef.current = undefined;
      const summary =
        editing && !inlineReady
          ? modalContextSummaryRef.current
          : contextSummaryRef.current;
      summary?.focus({ preventScroll: true });
      summary?.scrollIntoView({
        block: "nearest",
        behavior: inflowContextScrollBehavior(reduceMotion),
      });
    });
  }

  function discardPromotion() {
    if (saving || promoting) return;
    setPromotionError(undefined);
    setDueProblem(false);
    setEditing(false);
    setHasDraft(false);
    dirtyFieldsRef.current.clear();
    clearInflowDraft(conversationId);
  }

  async function dismissItem() {
    if (existingTaskFollowUp) {
      await markSeen();
      return;
    }
    setEditing(false);
    setDismissError(undefined);
    setDismissEditing(true);
  }

  async function markSeen() {
    if (saving || dismissing) return;
    setDismissing(true);
    setDismissError(undefined);
    try {
      await onDismiss(item, { markSeen: true });
    } catch {
      setDismissError(copy.projects.inflowReviewProblem);
    } finally {
      setDismissing(false);
    }
  }

  async function submitDismissal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || dismissing) return;
    const reason = dismissReason.trim();
    if (replyToSource && !reason) {
      setDismissError(copy.projects.inflowDismissReasonRequired);
      return;
    }
    setDismissing(true);
    setDismissError(undefined);
    try {
      await onDismiss(item, { reason: reason || undefined, replyToSource });
      clearInflowDraft(conversationId);
      setDismissEditing(false);
    } catch {
      setDismissError(copy.projects.inflowDecisionProblem);
    } finally {
      setDismissing(false);
    }
  }

  async function submitPromotion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim() || promoting || submittingPromotion.current || saving)
      return;
    if (
      planFirst &&
      (!priorityChosen ||
        hasNewReplies ||
        (assigneeName && !assigneeOptions.includes(assigneeName)))
    )
      return;
    if (itsmSelectionRequired) {
      setPromotionError(copy.projects.inflowItsmChooseHelp);
      return;
    }
    if (!promotionReadiness.canPromote) {
      setPromotionError(promotionProblem);
      return;
    }
    if (!deadline) {
      if (planFirst && !planEditing) {
        movePlanFocus.current = "deadline";
        setPlanEditing(true);
      }
      setDueProblem(true);
      setPromotionError(copy.projects.inflowDueAtProblem);
      document.getElementById(`inflow-due-${item.id}-date`)?.focus();
      return;
    }
    setDueProblem(false);
    submittingPromotion.current = true;
    setPromoting(true);
    setPromotionError(undefined);
    try {
      await onPromote(item, {
        title: title.trim(),
        notes: notes.trim(),
        assignmentContent: notes.trim(),
        ...(itsmCandidates.length
          ? {
              skipItsmSync,
              itsmIssueUrl: skipItsmSync ? undefined : itsmIssueUrl,
            }
          : {}),
        assigneeName: assigneeName || undefined,
        priority: Number(priority),
        ...deadline,
      });
      setEditing(false);
      setHasDraft(false);
      clearInflowDraft(conversationId);
    } catch (error) {
      // Taking an approval back keeps the form as it was, with no error.
      if (!isApprovalUndone(error))
        setPromotionError(copy.projects.inflowDecisionProblem);
    } finally {
      submittingPromotion.current = false;
      setPromoting(false);
    }
  }

  const reviewAction =
    item.status === "pending" &&
    !item.reviewed &&
    !existingTaskFollowUp &&
    !dismissEditing &&
    !editing ? (
      <button
        className="secondary-button focus-visible-control"
        type="button"
        disabled={saving || dismissing}
        onClick={() => void markSeen()}
      >
        <Eye aria-hidden="true" />
        {dismissing
          ? copy.projects.inflowMarkSeenSaving
          : copy.projects.inflowMarkSeen}
      </button>
    ) : null;
  const titleField = (
    <label className="project-inflow-item__title-field">
      <span>{copy.projects.inflowTaskTitleLabel}</span>
      <input
        ref={titleInputRef}
        aria-label={copy.projects.inflowTaskTitleLabel}
        value={title}
        maxLength={300}
        disabled={saving || promoting}
        aria-describedby={`inflow-task-title-help-${item.id}`}
        onChange={(event) => {
          markDirty("title");
          setTitle(event.target.value);
        }}
      />
      <small id={`inflow-task-title-help-${item.id}`}>
        {copy.projects.inflowTaskTitleHint}
      </small>
    </label>
  );
  const priorityField = (
    <label
      className={assignmentDraft ? "inflow-ai-assignment__priority" : undefined}
    >
      <span>{copy.projects.inflowPriorityLabel}</span>
      <select
        aria-label={copy.projects.inflowPriorityLabel}
        aria-describedby={
          assignmentDraft ? `inflow-priority-basis-${item.id}` : undefined
        }
        value={planFirst && !priorityChosen ? "" : priority}
        disabled={saving || promoting}
        onChange={(event) => {
          markDirty("priority");
          setPriority(event.target.value);
        }}
      >
        {planFirst && !priorityChosen && (
          <option value="" disabled>
            {studio.chooseValue}
          </option>
        )}
        {priorityLevels.map((level, index) => (
          <option key={level} value={index}>
            {level}
          </option>
        ))}
      </select>
      {assignmentDraft && (
        <AssignmentBasis
          id={`inflow-priority-basis-${item.id}`}
          evidence={item.assignmentEvidence?.priority}
          fallback={
            item.assignmentEvidence
              ? copy.projects.inflowAiNoPriorityBasis
              : copy.projects.inflowAiLegacyBasis
          }
          edited={Number(priority) !== proposedPriority}
          originalValue={priorityLevels[proposedPriority]}
        />
      )}
    </label>
  );
  const showSourcesAfterPlan =
    planFirst &&
    inlineReady &&
    !dismissEditing &&
    !homeAssignmentResult?.replaceForm;
  const decisionReceipt = Boolean(
    planFirst && homeAssignmentResult?.replaceForm,
  );
  const decisionSurface = showSourcesAfterPlan || decisionReceipt;
  const decision =
    showSourcesAfterPlan &&
    homeAssignmentDecision(item, {
      title,
      assignee: assigneeName,
      unassignedByChoice:
        !assigneeName && dirtyFieldsRef.current.has("assigneeName"),
      priorityChosen,
      deadlineChosen: Boolean(deadline),
      ticketChosen: !itsmSelectionRequired,
      newerReplies: hasNewReplies,
      manuallySet: {
        assignee: dirtyFieldsRef.current.has("assigneeName"),
        priority: dirtyFieldsRef.current.has("priority"),
        deadline: dirtyFieldsRef.current.has("dueAt") || withoutDeadline,
      },
    });
  const needsChoice = decision && decision.kind === "judgment";
  function finishPlanEditing() {
    movePlanFocus.current = "return";
    setPlanEditing(false);
  }
  function togglePlanEditing() {
    if (planEditing) return finishPlanEditing();
    const viewport = workspaceScrollport(planFormRef.current);
    planReturnScroll.current = viewport
      ? { viewport, top: viewport.scrollTop }
      : undefined;
    const missing = decision && decision.missing[0];
    movePlanFocus.current =
      (missing === "basis" ? decision && decision.unverified[0] : missing) ||
      "assignee";
    setPlanEditing(true);
  }
  // Move only after an intentional edit/close. API refreshes while typing must never take focus.
  useLayoutEffect(() => {
    const field = movePlanFocus.current;
    if (!field || !showSourcesAfterPlan) return;
    movePlanFocus.current = undefined;
    const form = planFormRef.current;
    const target =
      field === "return"
        ? planEditButton.current
        : (form?.querySelector<HTMLElement>(
            {
              title: ".project-inflow-item__title-field input",
              assignee: ".project-inflow-item__assignee-field select",
              priority: ".inflow-ai-assignment__priority select",
              deadline: '.deadline-picker input[type="date"]',
              ticket: ".inflow-assignment-preview select",
              replies:
                ".project-inflow-item__revision-alert button:not(:disabled)",
              basis: ".project-inflow-item__assignee-field select",
            }[field],
          ) ??
          form?.querySelector<HTMLElement>(
            ".project-inflow-item__fields select",
          ));
    if (!target) return;
    const disclosure = target.closest("details");
    if (disclosure) disclosure.open = true;
    if (field === "return") {
      const saved = planReturnScroll.current;
      planReturnScroll.current = undefined;
      if (saved?.viewport.isConnected) saved.viewport.scrollTop = saved.top;
    }
    target.focus({ preventScroll: true });
    target.scrollIntoView({
      block: "nearest",
      inline: "nearest",
      behavior: "instant",
    });
    // Keep the focused field and the approval row together if they both fit.
    // Scroll only the pane, never the fields inside the editor or the dock.
    if (planEditing) {
      const viewport = workspaceScrollport(target);
      const actions = form?.querySelector(".assignment-decision__actions");
      if (viewport && actions) {
        const bounds = viewport.getBoundingClientRect();
        const actionRect = actions.getBoundingClientRect();
        const delta = Math.max(
          actionRect.bottom + 8 - bounds.bottom,
          viewport.matches(".mobile-report-body")
            ? target.getBoundingClientRect().bottom + 8 - actionRect.top
            : 0,
        );
        if (
          delta > 0 &&
          target.getBoundingClientRect().top - delta >= bounds.top + 4
        ) {
          viewport.scrollTop += Math.ceil(delta);
        }
      }
    }
  }, [planEditing, showSourcesAfterPlan]);
  useEffect(() => {
    if (!showSourcesAfterPlan || !planEditing) return;
    return registerMobileBackHandler(() => {
      if (!planFormRef.current?.getClientRects().length) return false;
      finishPlanEditing();
      return true;
    }, 65);
  }, [planEditing, showSourcesAfterPlan]);
  const evidenceRows = [
    {
      label: studio.assignee,
      evidence: suggestedAssignee ? item.assignmentEvidence?.assignee : null,
      edited: assigneeName !== suggestedAssignee,
    },
    {
      label: studio.priority,
      evidence: item.assignmentEvidence?.priority,
      edited: Number(priority) !== proposedPriority,
    },
    {
      label: studio.deadline,
      evidence: item.assignmentEvidence?.deadline,
      edited: withoutDeadline || dueAt !== suggestedDueAt,
    },
  ];
  const cited = evidenceRows.filter(
    (row) => !row.edited && row.evidence?.quote?.trim(),
  );
  const sourceEvidence = (
    <>
      {referenceLinks.length > 0 && (
        <div className="project-inflow-item__references">
          <span>
            <Link2 aria-hidden="true" />
            관련 링크
          </span>
          <ul>
            {referenceLinks.map((link) => (
              <li key={link}>
                <SafeExternalLink href={link}>{link}</SafeExternalLink>
              </li>
            ))}
          </ul>
        </div>
      )}
      {referenceDocuments.length > 0 && (
        <ReferenceEvidence documents={referenceDocuments} />
      )}
      {messages.length > 0 && (
        <details
          className="project-inflow-item__context"
          open={contextOpen}
          onToggle={(event) => setContextOpen(event.currentTarget.open)}
        >
          <summary ref={contextSummaryRef}>
            원문 대화 {messages.length}개 보기
          </summary>
          <ol>
            {messages.map((message, index) => (
              <li key={`${message.receivedAt}-${index}`}>
                <div>
                  <strong>
                    {message.senderName ?? copy.projects.inflowSenderPending}
                  </strong>
                  <time dateTime={message.receivedAt}>
                    {formatReceivedAt(message.receivedAt)}
                  </time>
                </div>
                <p>
                  <LinkifiedText text={message.contentText} />
                </p>
              </li>
            ))}
          </ol>
        </details>
      )}
    </>
  );
  const notificationPreview = (
    <details className="inflow-assignment-preview">
      <summary
        className="focus-visible-control"
        data-plan-disclosure={showSourcesAfterPlan || undefined}
      >
        {copy.projects.inflowAssignmentPreviewTitle}
        {showSourcesAfterPlan && <ChevronRight aria-hidden="true" />}
      </summary>
      <p>{copy.projects.inflowAssignmentPreviewHint}</p>
      {assignmentPreview.truncated && (
        <p role="status" className="inline-alert">
          {copy.projects.inflowAssignmentPreviewTruncated}
        </p>
      )}
      <pre aria-label={copy.projects.inflowAssignmentPreviewTitle}>
        {assignmentPreview.message}
      </pre>
    </details>
  );
  const approveControl = (
    <button
      className={`${needsChoice || planEditing ? "secondary-button" : "primary-button"} focus-visible-control`}
      type="submit"
      disabled={
        !title.trim() ||
        saving ||
        promoting ||
        itsmSelectionRequired ||
        !promotionReadiness.canPromote ||
        (showSourcesAfterPlan &&
          (!priorityChosen ||
            !deadline ||
            hasNewReplies ||
            Boolean(assigneeName && !assigneeOptions.includes(assigneeName))))
      }
      aria-describedby={
        promotionProblem
          ? `${registrationSummaryId} inflow-promotion-problem-${item.id}`
          : registrationSummaryId
      }
    >
      {promoting ? <Spinner /> : <Check aria-hidden="true" />}
      {promoting
        ? copy.projects.inflowPromoting
        : assignmentDraft
          ? assigneeName
            ? copy.projects.inflowApproveAssignment
            : showSourcesAfterPlan
              ? studio.noAssignee
              : copy.projects.inflowApproveRegistration
          : canNotifyAssignee
            ? inflowPromotionDialogCopy.registerAndNotify
            : copy.projects.inflowRegister}
    </button>
  );
  const destination = (
    <p id={registrationSummaryId} className="inline-assignment__destination">
      {canNotifyAssignee
        ? copy.projects.inflowAssignmentNotify(assigneeName)
        : copy.projects.inflowAssignmentNoNotify}{" "}
      {copy.projects.inflowAssignmentOriginalReply(item.sourceName)}
      {itsmCandidates.length > 0 && (
        <>
          {" "}
          {skipItsmSync || !itsmIssueUrl
            ? copy.projects.inflowAssignmentNoItsm
            : copy.projects.inflowAssignmentItsm(
                itsmIssueUrl.split("/issues/").pop() ?? "",
              )}
        </>
      )}
    </p>
  );
  const planCommands = (
    <div className="assignment-decision__commands">
      <div className="assignment-decision__actions">
        <button
          ref={planEditButton}
          className={`${needsChoice || planEditing ? "primary-button" : "secondary-button"} focus-visible-control`}
          type="button"
          aria-expanded={planEditing}
          disabled={saving || promoting}
          aria-controls={planEditing ? `plan-fields-${item.id}` : undefined}
          onClick={togglePlanEditing}
        >
          {planEditing ? (
            <CornerUpLeft aria-hidden="true" />
          ) : (
            <Pencil aria-hidden="true" />
          )}
          {planEditing ? studio.collapse : studio.edit}
        </button>
        {approveControl}
      </div>
      {destination}
    </div>
  );
  const metadata = (
    <div className="project-inflow-item__meta">
      <span>{item.projectName}</span>
      <span>{item.sourceName}</span>
      <span>대화 {messageCount}개</span>
      <span>{formatConversationRange(firstReceivedAt, item.receivedAt)}</span>
      {item.status === "pending" && (
        <span>
          {item.reviewed
            ? copy.projects.inflowReviewed
            : copy.projects.inflowUnread}
        </span>
      )}
      {item.acknowledged && (
        <span className="project-inflow-item__acknowledged">
          <Eye aria-hidden="true" /> 표시 완료
        </span>
      )}
    </div>
  );

  return (
    <li
      className="project-inflow-item"
      data-home-stage={homeStage}
      data-home-reveal={revealPlan || undefined}
      data-decision-sheet={decisionSurface || undefined}
      data-decision-phase={
        decisionSurface
          ? decisionReceipt
            ? "receipt"
            : planEditing
              ? "edit"
              : "review"
          : undefined
      }
      id={`project-inflow-item-${item.id}`}
      tabIndex={-1}
    >
      {!decisionSurface && metadata}
      {homeStage && !decisionSurface && (
        <div
          className="inflow-work-stage"
          data-working={
            (homeStage === "analysis" && activeAnalysis) ||
            (homeStage === "reflect" && homeAssignmentResult?.working) ||
            undefined
          }
        >
          <ol className="inflow-work-stage__steps" aria-label="업무 처리 단계">
            {copy.projects.inflowWorkStages.map((label, index) => {
              // While an approval waits to be written it is still a decision, not a delivery.
              const current =
                homeStage === "analysis"
                  ? 0
                  : homeStage === "review" || homeAssignmentResult?.holding
                    ? 1
                    : 2;
              return (
                <li
                  key={label}
                  aria-current={index === current ? "step" : undefined}
                  data-passed={index < current || undefined}
                >
                  <span
                    className="inflow-work-stage__rail"
                    aria-hidden="true"
                  />
                  {label}
                </li>
              );
            })}
          </ol>
          {homeStage !== "reflect" && (
            <strong className="inflow-work-stage__title" role="status">
              {planFirst && homeStage === "analysis" && activeAnalysis && (
                <ActivityOrb state="working" />
              )}
              {homeStage === "analysis"
                ? queuedAnalysis
                  ? copy.projects.inflowWorkQueued
                  : copy.projects.inflowWorkPreparing
                : copy.projects.inflowWorkReady}
            </strong>
          )}
        </div>
      )}
      {!planFirst && homeAssignmentResult && (
        <div className="inflow-work-outcome">{homeAssignmentResult.result}</div>
      )}
      <div className="project-inflow-item__summary">
        <strong
          role={decisionSurface ? "heading" : undefined}
          aria-level={decisionSurface ? 3 : undefined}
          tabIndex={decisionSurface ? -1 : undefined}
          data-decision-heading={decisionSurface || undefined}
        >
          {((inlineReady && hasDraft) || decisionReceipt
            ? title || suggestedTitle
            : suggestedTitle) || studio.untitled}
        </strong>
        {!decisionSurface && (
          <p>
            <LinkifiedText
              text={
                item.analysisSummary ??
                (analysisFailed
                  ? copy.projects.inflowAnalysisHelp
                  : copy.projects.inflowAnalyzing)
              }
            />
          </p>
        )}
        {!decisionSurface &&
          item.analysisConfidence !== null &&
          hasUsableAnalysis && (
            <span>
              {copy.projects.inflowAnalysisSummary} · 확신도{" "}
              {item.analysisConfidence}%
            </span>
          )}
      </div>
      {planFirst && homeAssignmentResult && (
        <div className="inflow-work-outcome">{homeAssignmentResult.result}</div>
      )}
      {!decisionSurface && sourceEvidence}
      {homeAssignmentResult?.replaceForm ||
      dismissEditing ? null : existingTaskFollowUp &&
        !analysisFailed &&
        !analysisStale ? (
        <div className="project-inflow-item__follow-up" role="group">
          <div>
            <strong>{copy.projects.inflowFollowUpTitle}</strong>
            <p>{copy.projects.inflowFollowUpDescription}</p>
          </div>
          <div className="project-inflow-item__follow-up-actions">
            {onReviewChange &&
            item.analysisStatus === "ready" &&
            typeof item.sourceRevision === "number" &&
            item.sourceRevision > 0 &&
            item.sourceRevision === item.analyzedRevision &&
            (item.changeActionItems?.length || item.suggestedDueAt) &&
            !item.reviewed ? (
              <button
                type="button"
                className="primary-button focus-visible-control"
                disabled={saving}
                onClick={() => onReviewChange(item)}
              >
                내용·기한 변경 검토하기
              </button>
            ) : null}
            {onOpenTask && (
              <button
                className="primary-button focus-visible-control"
                type="button"
                disabled={saving}
                onClick={() => onOpenTask(item.promotedTaskId!)}
              >
                <Eye aria-hidden="true" />
                {copy.projects.inflowFollowUpOpenTask}
              </button>
            )}
            <button
              className="secondary-button focus-visible-control"
              type="button"
              disabled={saving || dismissing || Boolean(item.reviewed)}
              onClick={() => void dismissItem()}
            >
              <Check aria-hidden="true" />
              {copy.projects.inflowFollowUpDone}
            </button>
          </div>
        </div>
      ) : item.status !== "pending" ? (
        <div
          className={`project-inflow-item__completion project-inflow-item__completion--${item.status}`}
          role="status"
        >
          <strong>
            {item.status === "promoted"
              ? copy.projects.inflowPromoted
              : copy.projects.inflowDismissed}
          </strong>
          {item.dismissalReason && (
            <p>
              {copy.projects.inflowDismissReason}: {item.dismissalReason}
            </p>
          )}
          {onOpenDeliveryHistory && inflowNeedsDeliveryAttention(item) && (
            <button
              className="text-button focus-visible-control"
              type="button"
              onClick={onOpenDeliveryHistory}
            >
              {deliveryAttentionCopy.openHistory}
            </button>
          )}
        </div>
      ) : analysisFailed && !editing ? (
        <div className="project-inflow-item__analysis-state" role="status">
          <p>{copy.projects.inflowAnalysisHelp}</p>
          <div className="project-inflow-item__actions">
            <button
              className="primary-button focus-visible-control"
              type="button"
              disabled={saving}
              onClick={() => void onRetryAnalysis(item)}
            >
              <RefreshCw aria-hidden="true" />
              {copy.projects.inflowAnalysisRetry}
            </button>
            <button
              className="secondary-button focus-visible-control"
              type="button"
              disabled={saving}
              onClick={() => void dismissItem()}
            >
              <X aria-hidden="true" /> {copy.projects.inflowDismiss}
            </button>
            {reviewAction}
          </div>
        </div>
      ) : !hasUsableAnalysis && !editing ? (
        <div
          className="project-inflow-item__analysis-state"
          role="status"
          aria-live="polite"
        >
          {!homeStage && (
            <p>
              <Spinner />
              {copy.projects.inflowAnalyzing}
            </p>
          )}
          <div className="project-inflow-item__actions">
            <button
              className="secondary-button focus-visible-control"
              type="button"
              disabled={saving}
              onClick={() => void dismissItem()}
            >
              <X aria-hidden="true" /> {copy.projects.inflowDismiss}
            </button>
            {reviewAction}
          </div>
        </div>
      ) : !promotionReadiness.canPromote && !editing && !inlineReady ? (
        <div className="project-inflow-item__analysis-state" role="status">
          <p>{promotionProblem}</p>
          <div className="project-inflow-item__actions">
            {(analysisStale ||
              (analysisReady &&
                item.analysisClassification !== "new_task")) && (
              <button
                className="primary-button focus-visible-control"
                type="button"
                disabled={saving}
                onClick={() => void onRetryAnalysis(item)}
              >
                <RefreshCw aria-hidden="true" />
                {copy.projects.inflowAnalysisRetry}
              </button>
            )}
            <button
              className="secondary-button focus-visible-control"
              type="button"
              disabled={saving}
              onClick={() => void dismissItem()}
            >
              <X aria-hidden="true" /> {copy.projects.inflowDismiss}
            </button>
            {reviewAction}
          </div>
        </div>
      ) : editing || inlineReady ? (
        <InflowPromotionDialog
          open={editing || inlineReady}
          inline={inlineReady}
          busy={saving || promoting}
          dirty={dirtyFieldsRef.current.size > 0}
          onClose={discardPromotion}
        >
          {(requestClose) => (
            <form
              ref={planFormRef}
              className="project-inflow-item__promote"
              data-inline={inlineReady || undefined}
              aria-label={
                inlineReady
                  ? assignmentDraft
                    ? copy.projects.inflowAiAssignment
                    : copy.projects.inflowInlineAssignment
                  : undefined
              }
              aria-busy={saving || promoting}
              onKeyDown={(event) => {
                if (
                  showSourcesAfterPlan &&
                  planEditing &&
                  event.key === "Escape" &&
                  !event.defaultPrevented &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  event.stopPropagation();
                  finishPlanEditing();
                  return;
                }
                if (
                  inlineReady &&
                  event.key === "Enter" &&
                  !event.nativeEvent.isComposing &&
                  event.target instanceof HTMLInputElement &&
                  event.target.type === "text"
                )
                  event.preventDefault();
              }}
              onSubmit={(event) => void submitPromotion(event)}
            >
              <div className="inflow-promotion-dialog__body work-dialog__body">
                {assignmentDraft ? (
                  <div className="inflow-ai-assignment__heading">
                    <h3>{copy.projects.inflowAiAssignment}</h3>
                    {decision ? (
                      <span
                        className="assignment-decision-heading-state"
                        data-decision={planEditing ? "editing" : decision.kind}
                      >
                        {planEditing ? (
                          <Pencil aria-hidden="true" />
                        ) : decision.kind === "ready" ? (
                          <CheckCircle2 aria-hidden="true" />
                        ) : (
                          <ListFilter aria-hidden="true" />
                        )}
                        {planEditing
                          ? studio.editing
                          : decision.kind === "ready"
                            ? studio.ready
                            : studio.choose(
                                decision.missing
                                  .map((field) => studio.fields[field])
                                  .join("·"),
                              )}
                      </span>
                    ) : (
                      <p>{copy.projects.inflowAiAssignmentHint}</p>
                    )}
                  </div>
                ) : (
                  inlineReady && <h3>{copy.projects.inflowInlineAssignment}</h3>
                )}
                {promotionProblem && (
                  <div
                    className="project-inflow-item__analysis-state"
                    id={`inflow-promotion-problem-${item.id}`}
                    role="status"
                  >
                    <p>{promotionProblem}</p>
                    <div>
                      <button
                        className="secondary-button focus-visible-control"
                        type="button"
                        disabled={saving}
                        onClick={() => void onRetryAnalysis(item)}
                      >
                        <RefreshCw aria-hidden="true" />
                        {copy.projects.inflowAnalysisRetry}
                      </button>
                    </div>
                  </div>
                )}
                {hasNewReplies && !inlineReady && (
                  <details
                    className="project-inflow-item__context"
                    open={contextOpen}
                    onToggle={(event) =>
                      setContextOpen(event.currentTarget.open)
                    }
                  >
                    <summary
                      ref={modalContextSummaryRef}
                      className="focus-visible-control"
                    >
                      {copy.projects.inflowNewRepliesOpen}
                    </summary>
                    {messages.map((message, index) => (
                      <div key={index}>
                        <strong>
                          {message.senderName ||
                            copy.projects.inflowSenderPending}
                        </strong>
                        <p>
                          <LinkifiedText text={message.contentText} />
                        </p>
                      </div>
                    ))}
                  </details>
                )}
                {hasNewReplies && (
                  <div
                    className="project-inflow-item__revision-alert"
                    role="status"
                    aria-live="polite"
                  >
                    <div>
                      <strong>
                        {copy.projects.inflowNewRepliesTitle(newReplyCount)}
                      </strong>
                      <p>
                        {analysisRefreshing
                          ? copy.projects.inflowNewRepliesRefreshing
                          : analysisStale
                            ? copy.projects.inflowNewRepliesStale
                            : copy.projects.inflowNewRepliesDescription}
                      </p>
                    </div>
                    <div>
                      <button
                        className="secondary-button focus-visible-control"
                        type="button"
                        disabled={saving}
                        onClick={openConversationContext}
                      >
                        {copy.projects.inflowNewRepliesOpen}
                      </button>
                      {!analysisRefreshing && (
                        <button
                          className="secondary-button focus-visible-control"
                          type="button"
                          disabled={saving}
                          onClick={() => void onRetryAnalysis(item)}
                        >
                          <RefreshCw aria-hidden="true" />
                          {copy.projects.inflowNewRepliesApply}
                        </button>
                      )}
                      <button
                        className="text-button focus-visible-control"
                        type="button"
                        disabled={saving}
                        onClick={() => setDraftBaseRevision(sourceRevision)}
                      >
                        {copy.projects.inflowNewRepliesKeepDraft}
                      </button>
                    </div>
                  </div>
                )}
                {showSourcesAfterPlan && !planEditing && (
                  <div className="request-plan-summary">
                    <dl>
                      {[
                        [studio.assignee, registrationSummary.assigneeLabel],
                        [
                          studio.priority,
                          priorityChosen
                            ? priorityLevels[Number(priority)]
                            : studio.chooseValue,
                        ],
                        [studio.deadline, registrationSummary.deadlineLabel],
                      ].map(([label, value]) => (
                        <div key={label}>
                          <dt>{label}</dt>
                          <dd>{value}</dd>
                        </div>
                      ))}
                    </dl>
                    <div className="assignment-decision__basis">
                      <strong>{studio.basis}</strong>
                      {decision &&
                        decision.missing.includes("basis") &&
                        cited.length > 0 && (
                          <span>
                            {studio.missingBasis(
                              decision.unverified
                                .map((field) => studio.fields[field])
                                .join("·"),
                            )}
                          </span>
                        )}
                      {evidenceRows.some((row) => row.edited) && (
                        <span>{studio.editedBasis}</span>
                      )}
                      {cited.map(
                        ({ label, evidence }) =>
                          evidence && (
                            <span
                              className="assignment-decision__quote"
                              key={label}
                            >
                              <b>{label}</b>
                              <span>
                                {evidence.itsmIssueId &&
                                  `ITSM #${evidence.itsmIssueId} · `}
                                “{evidence.quote.trim()}”
                              </span>
                            </span>
                          ),
                      )}
                      {!cited.length &&
                        !evidenceRows.some((row) => row.edited) && (
                          <span>{studio.noBasis}</span>
                        )}
                    </div>
                    {planCommands}
                  </div>
                )}
                <DecisionEditorRegion
                  editing={Boolean(showSourcesAfterPlan && planEditing)}
                >
                  {(!showSourcesAfterPlan || planEditing) && (
                    <div
                      className="project-inflow-item__fields"
                      id={`plan-fields-${item.id}`}
                      data-ai-draft={assignmentDraft || undefined}
                    >
                      {!inlineReady && titleField}
                      <label className="project-inflow-item__assignee-field">
                        <span>{copy.projects.inflowAssigneeLabel}</span>
                        <select
                          aria-label={copy.projects.inflowAssigneeLabel}
                          aria-describedby={
                            assignmentDraft
                              ? `inflow-assignee-basis-${item.id}`
                              : undefined
                          }
                          value={assigneeName}
                          disabled={saving || promoting}
                          onChange={(event) => {
                            markDirty("assigneeName");
                            setAssigneeName(event.target.value);
                          }}
                        >
                          <option value="">
                            {copy.projects.inflowNoAssignee}
                          </option>
                          {assigneeOptions.map((name) => (
                            <option key={name} value={name}>
                              {name}
                            </option>
                          ))}
                        </select>
                        {assignmentDraft && (
                          <AssignmentBasis
                            id={`inflow-assignee-basis-${item.id}`}
                            evidence={
                              suggestedAssignee
                                ? item.assignmentEvidence?.assignee
                                : undefined
                            }
                            fallback={
                              suggestedAssignee
                                ? copy.projects.inflowAiLegacyBasis
                                : copy.projects.inflowAiNoAssigneeBasis
                            }
                            edited={assigneeName !== suggestedAssignee}
                            originalValue={suggestedAssignee || undefined}
                          />
                        )}
                      </label>
                      {assignmentDraft && priorityField}
                      <div className="project-inflow-item__deadline-field">
                        <DeadlinePicker
                          id={`inflow-due-${item.id}`}
                          label={copy.projects.inflowDueAtLabel}
                          value={dueAt}
                          disabled={saving || promoting || withoutDeadline}
                          invalid={dueProblem}
                          describedBy={
                            [
                              dueProblem && `inflow-due-problem-${item.id}`,
                              assignmentDraft && `inflow-due-basis-${item.id}`,
                            ]
                              .filter(Boolean)
                              .join(" ") || undefined
                          }
                          showPresets
                          collapsePresets={inlineReady}
                          allowClear={false}
                          onChange={(value) => {
                            markDirty("dueAt");
                            setDueAt(value);
                            setDueProblem(false);
                            setPromotionError(undefined);
                          }}
                        />
                        {assignmentDraft && (
                          <AssignmentBasis
                            id={`inflow-due-basis-${item.id}`}
                            evidence={item.assignmentEvidence?.deadline}
                            fallback={
                              suggestedDueAt
                                ? copy.projects.inflowAiLegacyBasis
                                : copy.projects.inflowAiNoDeadlineBasis
                            }
                            note={
                              item.assignmentEvidence?.deadline &&
                              !suggestedDueAt
                                ? copy.projects.inflowAiDateOnlyBasis
                                : undefined
                            }
                            edited={dueAt !== suggestedDueAt || withoutDeadline}
                            originalValue={
                              item.suggestedDueAt
                                ? registrationDeadlineFormat.format(
                                    new Date(item.suggestedDueAt),
                                  )
                                : undefined
                            }
                          />
                        )}
                        {dueProblem && (
                          <small
                            id={`inflow-due-problem-${item.id}`}
                            role="alert"
                          >
                            {copy.projects.inflowDueAtProblem}
                          </small>
                        )}
                      </div>
                      <label className="project-inflow-item__no-deadline">
                        <input
                          type="checkbox"
                          role="switch"
                          aria-label={copy.projects.inflowWithoutDeadline}
                          checked={withoutDeadline}
                          disabled={saving || promoting}
                          onChange={(event) => {
                            markDirty("withoutDeadline");
                            setWithoutDeadline(event.currentTarget.checked);
                            setDueProblem(false);
                            setPromotionError(undefined);
                          }}
                        />
                        <span>{copy.projects.inflowWithoutDeadline}</span>
                      </label>
                      <PromotionDetailFields
                        open={extraFieldsOpen}
                        onOpenChange={setExtraFieldsOpen}
                        label={
                          assignmentDraft
                            ? copy.projects.inflowAiAssignmentDetails
                            : copy.projects.inflowAssignmentDetails
                        }
                        inlinePreview={
                          inlineReady ? notificationPreview : undefined
                        }
                      >
                        {inlineReady && titleField}
                        {!assignmentDraft && priorityField}
                        <label className="project-inflow-item__notes-field">
                          <span>{copy.projects.inflowTaskNotesLabel}</span>
                          <textarea
                            aria-label={copy.projects.inflowTaskNotesLabel}
                            value={notes}
                            maxLength={10_000}
                            rows={5}
                            disabled={saving}
                            aria-describedby={`inflow-task-notes-help-${item.id}`}
                            onChange={(event) => {
                              markDirty("notes");
                              setNotes(event.target.value);
                            }}
                          />
                          <small id={`inflow-task-notes-help-${item.id}`}>
                            {copy.projects.inflowTaskNotesHint}
                          </small>
                        </label>
                      </PromotionDetailFields>
                    </div>
                  )}
                  {!inlineReady && notificationPreview}
                  {showSourcesAfterPlan && !planEditing && notificationPreview}
                  {itsmCandidates.length > 0 && (
                    <div className="inflow-assignment-preview">
                      <DecisionTicketOptions
                        compact={
                          showSourcesAfterPlan &&
                          !planEditing &&
                          itsmCandidates.length === 1 &&
                          !itsmSelectionRequired
                        }
                        label={
                          skipItsmSync
                            ? studio.ticketOff
                            : studio.ticketLinked(
                                itsmIssueUrl.split("/issues/").pop() ?? "",
                              )
                        }
                      >
                        <label className="project-inflow-item__no-deadline">
                          <input
                            type="checkbox"
                            aria-label={copy.projects.inflowItsmSyncLabel}
                            checked={!skipItsmSync}
                            disabled={saving || promoting}
                            onChange={(event) => {
                              markDirty("skipItsmSync");
                              setSkipItsmSync(!event.target.checked);
                            }}
                          />
                          <span>{copy.projects.inflowItsmSyncLabel}</span>
                        </label>
                        {!skipItsmSync && (
                          <>
                            <label>
                              <span>{copy.projects.inflowItsmIssueLabel}</span>
                              <select
                                aria-label={copy.projects.inflowItsmIssueLabel}
                                value={itsmIssueUrl}
                                disabled={saving || promoting}
                                onChange={(event) => {
                                  markDirty("itsmIssueUrl");
                                  setItsmIssueUrl(event.target.value);
                                }}
                              >
                                <option value="">
                                  {copy.projects.inflowItsmChoose}
                                </option>
                                {itsmCandidates.map((url) => (
                                  <option key={url} value={url}>
                                    {url.split("/issues/").pop()} ·{" "}
                                    {referenceDocuments.find(
                                      (doc) => doc.url.split(/[?#]/)[0] === url,
                                    )?.title || "ITSM"}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <p>{copy.projects.inflowItsmSyncHelp}</p>
                            {itsmSelectionRequired && (
                              <p role="status">
                                {copy.projects.inflowItsmChooseHelp}
                              </p>
                            )}
                          </>
                        )}
                      </DecisionTicketOptions>
                    </div>
                  )}
                </DecisionEditorRegion>
                {promotionError && (
                  <p
                    className="assistant-inline-alert"
                    role="alert"
                    aria-live="assertive"
                  >
                    {promotionError}
                  </p>
                )}
                {showSourcesAfterPlan && planEditing && planCommands}
                {showSourcesAfterPlan && planEditing && (
                  <p className="assignment-decision__edit-hint">
                    {studio.reviewDraft}
                  </p>
                )}
              </div>
              {!showSourcesAfterPlan && (
                <div className="project-inflow-item__register-actions work-dialog__footer">
                  {inlineReady ? (
                    destination
                  ) : (
                    <dl
                      id={registrationSummaryId}
                      className="work-dialog__registration-summary"
                      aria-label={copy.projects.inflowRegistrationSummary}
                    >
                      <div>
                        <dt>{copy.projects.inflowAssigneeLabel}</dt>
                        <dd>{registrationSummary.assigneeLabel}</dd>
                      </div>
                      <div>
                        <dt>{copy.projects.inflowDueAtLabel}</dt>
                        <dd>{registrationSummary.deadlineLabel}</dd>
                      </div>
                      <div>
                        <dt>{copy.projects.inflowSummaryChatLabel}</dt>
                        <dd>{registrationSummary.chatLabel}</dd>
                      </div>
                    </dl>
                  )}
                  {approveControl}
                  {!inlineReady && (
                    <button
                      className="secondary-button focus-visible-control"
                      type="button"
                      disabled={saving || promoting}
                      onClick={requestClose}
                    >
                      <X aria-hidden="true" /> 취소
                    </button>
                  )}
                </div>
              )}
            </form>
          )}
        </InflowPromotionDialog>
      ) : (
        <div className="project-inflow-item__actions">
          <button
            ref={editButtonRef}
            className="primary-button focus-visible-control"
            type="button"
            disabled={saving}
            onClick={() => {
              setPromotionError(undefined);
              if (!hasDraft)
                setDraftBaseRevision(analyzedRevision ?? sourceRevision);
              setHasDraft(true);
              setEditing(true);
            }}
          >
            <Check aria-hidden="true" /> {copy.projects.inflowPromote}
          </button>
          <button
            className="secondary-button focus-visible-control"
            type="button"
            disabled={saving}
            onClick={() => void dismissItem()}
          >
            <X aria-hidden="true" /> {copy.projects.inflowDismiss}
          </button>
          {reviewAction}
        </div>
      )}
      {decisionSurface && (
        <div className="request-studio-source">
          <details className="home-assignment-source" ref={sourceDisclosureRef}>
            <summary className="focus-visible-control" data-plan-disclosure>
              {homeAppearanceCopy.sources} <ChevronRight aria-hidden="true" />
            </summary>
            <strong>{title || suggestedTitle || studio.untitled}</strong>
            {metadata}
            {item.analysisSummary && (
              <p>
                <LinkifiedText text={item.analysisSummary} />
              </p>
            )}
            {item.analysisConfidence != null && (
              <small>
                {copy.projects.inflowAnalysisSummary} · 확신도{" "}
                {item.analysisConfidence}%
              </small>
            )}
            {evidenceRows.some((row) => row.evidence) && (
              <dl className="assignment-decision__citations">
                {evidenceRows.map(
                  ({ label, evidence }) =>
                    evidence?.quote && (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>
                          {evidence.itsmIssueId
                            ? `ITSM #${evidence.itsmIssueId}`
                            : studio.source}{" "}
                          · “{evidence.quote}”
                        </dd>
                      </div>
                    ),
                )}
              </dl>
            )}
            {sourceEvidence}
          </details>
        </div>
      )}
      {showSourcesAfterPlan && (
        <RequestQuestion
          key={`question:${conversationId}`}
          openRequest={questionRequest}
          item={item}
          plan={{
            title,
            notes,
            assignee: assigneeName,
            priority: priorityLevels[Number(priority)],
            due: registrationSummary.deadlineLabel,
          }}
        />
      )}
      {inlineReady && !dismissEditing && !homeAssignmentResult?.replaceForm && (
        <div className="project-inflow-item__actions inline-assignment__secondary">
          <button
            className="secondary-button focus-visible-control"
            type="button"
            disabled={saving || promoting}
            onClick={() => void dismissItem()}
          >
            <X aria-hidden="true" /> {copy.projects.inflowDismiss}
          </button>
          {reviewAction}
          {reviewAction && (
            <p className="inline-assignment__help">
              {copy.projects.inflowQuietActionsHelp}
            </p>
          )}
        </div>
      )}
      {dismissEditing && (
        <form
          className="inflow-dismiss-form"
          onSubmit={(event) => void submitDismissal(event)}
          aria-label={copy.projects.inflowDismissSave}
          aria-busy={dismissing}
        >
          <label>
            <span>{copy.projects.inflowDismissReasonLabel}</span>
            <textarea
              aria-label={copy.projects.inflowDismissReasonLabel}
              value={dismissReason}
              onChange={(event) => setDismissReason(event.target.value)}
              maxLength={2000}
              rows={3}
              placeholder={copy.projects.inflowDismissReasonPlaceholder}
              disabled={saving || dismissing}
              autoFocus
            />
          </label>
          <label className="inflow-dismiss-form__reply">
            <input
              type="checkbox"
              aria-label={copy.projects.inflowDismissReplyLabel}
              checked={replyToSource}
              onChange={(event) => setReplyToSource(event.target.checked)}
              disabled={saving || dismissing}
            />
            <span>{copy.projects.inflowDismissReplyLabel}</span>
          </label>
          <div className="project-inflow-item__actions">
            <button
              className="primary-button focus-visible-control"
              type="submit"
              disabled={saving || dismissing}
            >
              {dismissing ? "저장 중" : copy.projects.inflowDismissSave}
            </button>
            <button
              className="secondary-button focus-visible-control"
              type="button"
              disabled={saving || dismissing}
              onClick={() => {
                setDismissEditing(false);
                setDismissError(undefined);
              }}
            >
              {copy.projects.inflowDismissCancel}
            </button>
          </div>
        </form>
      )}
      {dismissError && (
        <p className="project-inflow-item__error" role="alert">
          {dismissError}
        </p>
      )}
      {item.status !== "dismissed" && (
        <TicketPromptDraft
          key={conversationId}
          source={inflowTicketPromptSource(item)}
        />
      )}
    </li>
  );
}

export function isProjectInflowAttentionItem(item: ProjectInflowItem): boolean {
  return item.status === "pending" && !item.reviewed;
}

export function projectInflowAttentionCount(
  items: ProjectInflowItem[],
): number {
  return items.filter(isProjectInflowAttentionItem).length;
}

export function isExistingTaskFollowUp(item: ProjectInflowItem): boolean {
  return item.status === "pending" && Boolean(item.promotedTaskId);
}

export function inflowConversationKey(item: ProjectInflowItem): string {
  if (!item.conversationId || item.status === "pending")
    return item.conversationId ?? item.id;
  // A new request in the same Chat thread must not replace an older task's history.
  return `${item.conversationId}:${item.status}:${item.promotedTaskId ?? ""}`;
}

export function mergeInflowDraftValues(
  current: InflowDraftValues,
  suggested: InflowDraftValues,
  dirtyFields: Iterable<InflowDraftField>,
): InflowDraftValues {
  const dirty = new Set(dirtyFields);
  return {
    workKind: dirty.has("workKind") ? current.workKind : suggested.workKind,
    title: dirty.has("title") ? current.title : suggested.title,
    notes: dirty.has("notes") ? current.notes : suggested.notes,
    assigneeName: dirty.has("assigneeName")
      ? current.assigneeName
      : suggested.assigneeName,
    priority: dirty.has("priority") ? current.priority : suggested.priority,
    dueAt: dirty.has("dueAt") ? current.dueAt : suggested.dueAt,
    withoutDeadline: dirty.has("withoutDeadline")
      ? current.withoutDeadline
      : suggested.withoutDeadline,
  };
}

function ReferenceEvidence({
  documents,
}: {
  documents: ProjectInflowReferenceDocument[];
}) {
  return (
    <details className="project-inflow-item__evidence">
      <summary>{copy.projects.inflowEvidenceSummary(documents.length)}</summary>
      <p>{copy.projects.inflowEvidenceDescription}</p>
      <ul>
        {documents.map((document) => {
          const externalUrl = safeExternalUrl(document.url);
          return (
            <li key={`${document.provider}:${document.externalId}`}>
              <header>
                <div>
                  <strong>
                    {document.title ||
                      copy.projects.inflowEvidenceUntitled(document.externalId)}
                  </strong>
                  <span>
                    {document.provider} · {document.externalId}
                  </span>
                </div>
                {externalUrl && (
                  <SafeExternalLink href={externalUrl}>
                    {copy.projects.inflowEvidenceOpen}
                    <ExternalLink aria-hidden="true" />
                  </SafeExternalLink>
                )}
              </header>
              {document.originalContent ? (
                <pre>
                  <LinkifiedText text={document.originalContent} />
                </pre>
              ) : (
                <p>{copy.projects.inflowEvidenceUnavailable}</p>
              )}
            </li>
          );
        })}
      </ul>
    </details>
  );
}

export function projectInflowPromotionProblem(
  reason: ProjectInflowPromotionBlockReason,
): string {
  switch (reason) {
    case "not_actionable":
      return copy.projects.inflowPromotionNotActionable;
    case "missing_context":
      return copy.projects.inflowPromotionContextMissing;
    case "analysis_stale":
      return copy.projects.inflowPromotionStale;
    default:
      return copy.projects.inflowPromotionNotReady;
  }
}

function safeExternalUrl(value: string): string | undefined {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.toString()
      : undefined;
  } catch {
    return undefined;
  }
}

export function nextInflowDraftBaseRevision(
  currentRevision: number,
  analyzedRevision: number | null,
  editing: boolean,
): number {
  if (editing || analyzedRevision === null) return currentRevision;
  return Math.max(currentRevision, analyzedRevision);
}

export function inflowContextScrollBehavior(
  reduceMotion: boolean,
): ScrollBehavior {
  return reduceMotion ? "auto" : "smooth";
}

export function localInputToIso(value: string): string | undefined {
  return seoulLocalDateTimeToIso(value);
}

export function resolvePromotionDeadline(
  value: string,
  withoutDeadline: boolean,
): Pick<PromoteInflowInput, "dueAt" | "withoutDeadline"> | undefined {
  if (withoutDeadline) {
    return { dueAt: null, withoutDeadline: true };
  }
  const dueAt = localInputToIso(value);
  return dueAt ? { dueAt, withoutDeadline: false } : undefined;
}

function AssignmentBasis({
  id,
  evidence,
  fallback,
  edited,
  originalValue,
  note,
}: {
  id: string;
  evidence?: InflowAssignmentQuote | null;
  fallback: string;
  edited: boolean;
  originalValue?: string;
  note?: string;
}) {
  return (
    <small id={id} className="inflow-ai-assignment__basis">
      {edited && (
        <span className="inflow-ai-assignment__edited">
          {copy.projects.inflowAiAssignmentEdited}
          {originalValue && (
            <> · {copy.projects.inflowAiOriginalValue(originalValue)}</>
          )}
        </span>
      )}
      <span>
        {evidence ? (
          <>
            {evidence.itsmIssueId
              ? copy.projects.inflowAiItsmBasis(evidence.itsmIssueId)
              : copy.projects.inflowAiChatBasis}
            {" · “"}
            {evidence.quote}
            {"”"}
          </>
        ) : (
          fallback
        )}
      </span>
      {note && <span>{note}</span>}
    </small>
  );
}

function DecisionEditorRegion({
  editing,
  children,
}: {
  editing: boolean;
  children: ReactNode;
}) {
  if (!editing) return <>{children}</>;
  return (
    <div
      className="assignment-decision__editor"
      role="group"
      aria-label={studio.edit}
    >
      {children}
    </div>
  );
}

function DecisionTicketOptions({
  compact,
  label,
  children,
}: {
  compact: boolean;
  label: string;
  children: ReactNode;
}) {
  if (!compact) return <>{children}</>;
  return (
    <details className="assignment-decision-ticket-options">
      <summary
        className="assignment-decision-ticket focus-visible-control"
        data-plan-disclosure
      >
        {label}
        <ChevronRight aria-hidden="true" />
      </summary>
      {children}
    </details>
  );
}

function PromotionDetailFields({
  label,
  inlinePreview,
  children,
  open,
  onOpenChange,
}: {
  label: string;
  inlinePreview?: ReactNode;
  children: ReactNode;
  open: boolean;
  onOpenChange(value: boolean): void;
}) {
  if (!inlinePreview) return <>{children}</>;
  return (
    <div className="inline-assignment__disclosures">
      <details
        className="inline-assignment__details"
        open={open}
        onToggle={(event) => onOpenChange(event.currentTarget.open)}
      >
        <summary className="focus-visible-control">{label}</summary>
        <div>{children}</div>
      </details>
      {inlinePreview}
    </div>
  );
}

export function inflowRegistrationSummary(
  assigneeName: string,
  notifiableNames: readonly string[] | undefined,
  deadline: ReturnType<typeof resolvePromotionDeadline>,
  deadlineQuote?: string,
) {
  const canNotifyAssignee = Boolean(
    assigneeName && notifiableNames?.includes(assigneeName),
  );
  return {
    assigneeLabel: assigneeName || copy.projects.inflowSummaryNoAssignee,
    deadlineLabel: deadline?.dueAt
      ? registrationDeadlineFormat.format(new Date(deadline.dueAt))
      : deadline?.withoutDeadline
        ? copy.projects.inflowSummaryNoDeadline
        : deadlineQuote?.trim()
          ? assistantBriefCopy.dateOnly(quotedDeadlineDay(deadlineQuote))
          : copy.projects.inflowSummaryChooseDeadline,
    chatLabel: canNotifyAssignee
      ? copy.projects.inflowSummaryChatScheduled
      : copy.projects.inflowSummaryChatOff,
    canNotifyAssignee,
  };
}

const INFLOW_DRAFT_PREFIX = "jimin-os:inflow-draft:";
const INFLOW_DRAFT_MAX_AGE = 24 * 60 * 60 * 1_000;

export function savedHomeAssignmentDecision(item: ProjectInflowItem) {
  const draft = readInflowDraft(inflowConversationKey(item));
  if (!draft) return homeAssignmentDecision(item);
  const dirty = new Set(draft.dirtyFields);
  const candidates = itsmSyncCandidates(item.referenceDocuments ?? []);
  const ticket =
    draft.itsmIssueUrl ?? (candidates.length === 1 ? candidates[0] : "");
  const withoutDeadline = dirty.has("withoutDeadline") && draft.withoutDeadline;
  const due = dirty.has("dueAt")
    ? draft.dueAt
    : isoToSeoulLocalDateTime(item.suggestedDueAt);
  return homeAssignmentDecision(item, {
    ...(dirty.has("title") && { title: draft.title }),
    ...(dirty.has("assigneeName") && {
      assignee: draft.assigneeName,
      unassignedByChoice: !draft.assigneeName,
    }),
    ...(dirty.has("priority") && {
      priorityChosen:
        draft.priority !== "" && isAssignmentPriority(Number(draft.priority)),
    }),
    deadlineChosen: Boolean(resolvePromotionDeadline(due, withoutDeadline)),
    ticketChosen:
      !candidates.length ||
      Boolean(draft.skipItsmSync) ||
      candidates.includes(ticket),
    newerReplies: (item.sourceRevision ?? 0) > draft.baseRevision,
    manuallySet: {
      assignee: dirty.has("assigneeName"),
      priority: dirty.has("priority"),
      deadline: dirty.has("dueAt") || withoutDeadline,
    },
  });
}

/**
 * The submission the assignment form would send with its current values, for one-step approval
 * from the AI home. Returns undefined whenever the form itself would still ask for something.
 */
export function quickPromotionInput(
  item: ProjectInflowItem,
  override: { assigneeName?: string } = {},
): PromoteInflowInput | undefined {
  const decision = homeAssignmentDecision(item);
  if (!decision) return undefined;
  const draft = readInflowDraft(inflowConversationKey(item));
  const dirty = new Set(draft?.dirtyFields ?? []);
  const options = item.assigneeOptions ?? [];
  const suggested =
    item.suggestedAssigneeName && options.includes(item.suggestedAssigneeName)
      ? item.suggestedAssigneeName
      : "";
  const assigneeName =
    override.assigneeName ??
    (draft && dirty.has("assigneeName") ? draft.assigneeName : suggested);
  if (!assigneeName || !options.includes(assigneeName)) return undefined;
  const title = (
    draft && dirty.has("title") ? draft.title : (item.suggestedTaskTitle ?? "")
  ).trim();
  if (!title) return undefined;
  const priority =
    draft && dirty.has("priority")
      ? draft.priority
      : isAssignmentPriority(item.suggestedPriority)
        ? String(item.suggestedPriority)
        : "";
  if (priority === "" || !isAssignmentPriority(Number(priority)))
    return undefined;
  if (draft && (item.sourceRevision ?? 0) > draft.baseRevision)
    return undefined;
  const candidates = itsmSyncCandidates(item.referenceDocuments ?? []);
  const itsmIssueUrl =
    draft?.itsmIssueUrl ?? (candidates.length === 1 ? candidates[0] : "");
  const skipItsmSync = draft?.skipItsmSync ?? false;
  if (candidates.length && !skipItsmSync && !candidates.includes(itsmIssueUrl))
    return undefined;
  const withoutDeadline = Boolean(
    draft && dirty.has("withoutDeadline") && draft.withoutDeadline,
  );
  const deadline = resolvePromotionDeadline(
    draft && dirty.has("dueAt")
      ? draft.dueAt
      : isoToSeoulLocalDateTime(item.suggestedDueAt),
    withoutDeadline,
  );
  if (!deadline) return undefined;
  const notes = (
    draft && dirty.has("notes") ? draft.notes : (item.suggestedTaskNotes ?? "")
  ).trim();
  return {
    title,
    notes,
    assignmentContent: notes,
    ...(candidates.length
      ? { skipItsmSync, itsmIssueUrl: skipItsmSync ? undefined : itsmIssueUrl }
      : {}),
    assigneeName,
    priority: Number(priority),
    ...deadline,
  };
}

/** Forget an unsent form draft once the same request was approved from the AI home. */
export function clearSavedInflowDraft(item: ProjectInflowItem) {
  clearInflowDraft(inflowConversationKey(item));
}

function readInflowDraft(
  conversationId: string,
): PersistedInflowDraft | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const raw = window.sessionStorage.getItem(
      `${INFLOW_DRAFT_PREFIX}${conversationId}`,
    );
    if (!raw) return undefined;
    const value = JSON.parse(raw) as Partial<PersistedInflowDraft>;
    if (
      typeof value.savedAt !== "number" ||
      Date.now() - value.savedAt > INFLOW_DRAFT_MAX_AGE ||
      typeof value.baseRevision !== "number" ||
      typeof value.title !== "string" ||
      typeof value.notes !== "string" ||
      typeof value.assigneeName !== "string" ||
      typeof value.priority !== "string" ||
      typeof value.dueAt !== "string" ||
      typeof value.withoutDeadline !== "boolean" ||
      (value.workKind !== undefined &&
        !["general", "verification", "development"].includes(value.workKind)) ||
      !Array.isArray(value.dirtyFields)
    ) {
      clearInflowDraft(conversationId);
      return undefined;
    }
    return value as PersistedInflowDraft;
  } catch {
    clearInflowDraft(conversationId);
    return undefined;
  }
}

function writeInflowDraft(conversationId: string, draft: PersistedInflowDraft) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      `${INFLOW_DRAFT_PREFIX}${conversationId}`,
      JSON.stringify(draft),
    );
  } catch {
    // The active in-memory draft remains available when storage is blocked.
  }
}

function clearInflowDraft(conversationId: string) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(`${INFLOW_DRAFT_PREFIX}${conversationId}`);
  } catch {
    // Storage can be unavailable in privacy-restricted webviews.
  }
}

function formatReceivedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "받은 시간 확인 필요";
  return new Intl.DateTimeFormat("ko-KR", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function formatConversationRange(
  firstValue: string,
  lastValue: string,
): string {
  const first = new Date(firstValue);
  const last = new Date(lastValue);
  if (Number.isNaN(first.getTime()) || Number.isNaN(last.getTime())) {
    return "받은 시간 확인 필요";
  }
  const formatter = new Intl.DateTimeFormat("ko-KR", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  if (first.getTime() === last.getTime()) return formatter.format(last);
  return `${formatter.format(first)}–${formatter.format(last)}`;
}
