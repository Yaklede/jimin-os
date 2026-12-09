import {
  ApprovalUndone,
  approvalHoldMs,
  createApprovalHolds,
} from "./approvalHold";
import { executeDeckMutation } from "./open-deck-mutations";
import {
  useOpenDeckBridge,
  loadDeckSnapshot,
  type DeckAction,
} from "./open-deck-bridge";
import { useTaskCompletion } from "./components/TaskCompletionDialog";
import { SkeletonBlock } from "./components/ContentSkeleton";
import { retryDeliveryRecovery } from "./api/deliveryRecovery";
import { retryWebhookDelivery } from "./api/webhooks";
import { AssignmentReceipt } from "./components/AssignmentReceipt";
import {
  WorkspaceActionFeedback,
  useWorkFeedback,
} from "./components/WorkFeedback";
import type { WorkFeedbackAction } from "./copy/workFeedback";
import { createPortal } from "react-dom";
import { useAssignmentReceipt } from "./useAssignmentReceipt";
import { assignmentReceiptCopy } from "./copy/assignmentReceipt";
import { approveInflowChange } from "./api/inflowChanges";
import { InflowChangeDialog } from "./components/InflowChangeDialog";
import { askReviewQuestion, requestTicketDraft } from "./api/ticketPrompt";
import { RequestQuestionRuntime } from "./components/RequestQuestion";
import {
  TicketPromptRuntime,
  createTicketPromptSession,
} from "./ticket-prompt-runtime";
import type { TicketDraftRequest } from "./ticket-prompt";
import { Server, Sparkles } from "lucide-react";
import { ScheduledWorkPanel } from "./components/ScheduledWorkPanel";
import {
  readHomeAppearance,
  saveHomeAppearance,
  type HomeAppearance,
} from "./homeAppearance";
import {
  readShortcuts,
  saveShortcuts,
  type Shortcuts,
} from "./keyboardShortcuts";
import { openUrl } from "@tauri-apps/plugin-opener";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  configureDesktopInflowNotifications,
  desktopInflowNotificationsSupported,
  desktopInflowNotificationsEnabled,
  desktopNotificationPreferenceEvent,
  desktopNotificationConfigurationErrorEvent,
} from "./desktop-inflow-notifications";
import { fetchPushRegistration } from "./api/push";
import {
  type ComponentProps,
  lazy,
  startTransition,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  disconnectGoogleCalendar,
  fetchGoogleCalendarConnection,
  startGoogleCalendarAuthorization,
  synchronizeGoogleCalendar,
  type GoogleCalendarConnection,
} from "./api/calendar";
import { useMobileLayout } from "./useMobileLayout";
import {
  disconnectGmailAccount,
  fetchGmailAccounts,
  gmailAuthorizationBaseline,
  gmailAuthorizationChanged,
  startGmailAuthorization,
  synchronizeGmailAccount,
  type GmailAccount,
  type GmailAuthorizationBaseline,
} from "./api/gmail";
import {
  decideGmailInflow,
  emptyGmailInflowLoadHealth,
  fetchGmailInflow,
  gmailInflowHealthAfterInitial,
  gmailInflowHealthAfterLoadMore,
  type GmailInflowCandidate,
  type GmailInflowLoadHealth,
} from "./api/gmailInflow";
import {
  bootstrapTrustedNetworkSession,
  completeTask,
  createScheduleEntry,
  createTask,
  deleteTask,
  deleteScheduleEntry,
  fetchTask,
  refreshDeviceSession,
  updateTask,
  updateScheduleEntry,
  fetchPlanning,
  fetchOpenTasks,
  fetchDeadlineFollowups,
  approveDeadlineFollowup,
  PlanningRequestError,
  type PlanningSnapshot,
  type ScheduleEntry,
  type SessionTokens,
  type Task,
} from "./api/planning";
import {
  createProject,
  deleteProject,
  fetchProjects,
  fetchProjectTasks,
  fetchProjectCompletedTasks,
  type ProjectCompletedQuery,
  fetchWeeklyReport,
  fetchReportEvidence,
  fetchWeeklyReportHistory,
  fetchWorkspaces,
  updateProject,
  type Project,
  type WeeklyReport,
  type WeeklyReportSnapshot,
  type Workspace,
} from "./api/projects";
import {
  createProjectWeeklyReport as createProjectWeeklyReportRequest,
  finalizeReport as finalizeReportRequest,
  fetchProjectReports,
  updateReport as updateReportRequest,
  type ProjectWeeklyReportContent,
  type Report,
} from "./api/reports";
import { createGoal, fetchGoals, updateGoal, type Goal } from "./api/goals";
import {
  createProjectGoogleChatSource,
  decideProjectInflow,
  deleteGoogleChatConnection,
  deleteProjectGoogleChatSource,
  fetchGoogleChatConnections,
  fetchGoogleChatSpaces,
  fetchProjectGoogleChatSources,
  fetchProjectInflow,
  GoogleChatRequestError,
  hasNewGoogleChatAuthorization,
  startGoogleChatAuthorization,
  syncProjectGoogleChatSource,
  type GoogleChatAccount,
  type GoogleChatSpace,
  type ProjectGoogleChatSource,
  type ChatSourcePurpose,
  type ProjectInflowItem,
} from "./api/googleChat";
import { updateChatSourcePurpose } from "./api/chatRouting";
import { chatRoutingCopy } from "./copy/chatRouting";
import {
  createProjectWebhook,
  deleteProjectWebhook,
  fetchProjectWebhooks,
  fetchWebhookDeliveries,
  testProjectWebhook,
  updateProjectWebhook,
  type ManagedWebhookProvider,
  type ProjectWebhook,
  type ProjectWebhookEvent,
  type WebhookMentionDirectory,
  type WebhookDestinationMode,
  type WebhookDelivery,
} from "./api/webhooks";
import {
  confirmProjectItsm,
  connectProjectItsm,
  disconnectProjectItsm,
  fetchProjectItsmConnection,
  type ProjectItsmConnection,
  type ProjectItsmDecisionCandidate,
  type ProjectItsmConnectionSnapshot,
} from "./api/itsm";
import {
  type HomeSnapshot,
  type Recommendation,
  fetchHomeSnapshot,
} from "./api/home";
import {
  decideRecommendation,
  fetchRecommendationHistory,
  refreshWorkBrief,
  type RecommendationDecision,
} from "./api/intelligence";
import { processVoiceCommand } from "./api/voice";
import { disablePushRegistration, registerFcmToken } from "./api/push";
import {
  fetchDeviceSignalStates,
  synchronizeMissedCalls,
  type DeviceSignalState,
} from "./api/deviceSignals";
import {
  fetchSyncChanges,
  streamSyncCursor,
  type SyncChange,
} from "./api/sync";
import { LatestRequestGate } from "./latestRequestGate";
import { SyncPullCoordinator } from "./syncPullCoordinator";
import { applySyncProjections } from "./syncProjections";
import {
  AgentRequestError,
  deleteConversation,
  createConversation,
  fetchAgentAuthentication,
  fetchAgentModelSettings,
  fetchConversationMessages,
  fetchConversations,
  fetchLatestConversationJob,
  queueAgentTurn,
  requestAgentAuthentication,
  resolveAgentAction,
  streamConversationUpdates,
  updateAgentModelSettings,
  type AgentAuthentication,
  type AgentJob,
  type AgentModelSettings,
  type Conversation,
  type ConversationMessage,
} from "./api/agent";
import { assistantResponseAfterLatestRequest } from "./components/conversationResponse";
import { HomeWorkspace } from "./components/HomeWorkspace";
import { GoogleChatRecoveryNotice } from "./components/ProjectChatAccounts";
import { chatAccountsCopy } from "./copy/chatAccounts";
import { usedGoogleChatAccountsNeedingReauth } from "./googleChatRecovery";
import type { HomeChatDraft } from "./components/HomeChatEntry";
import { CompletionReviewPanel } from "./components/CompletionReviewPanel";
import { type PromoteGmailInflowInput } from "./components/GmailInflowReview";
import { OsShell, type OsDestination } from "./components/OsShell";
import {
  inflowConversationKey,
  type PromoteInflowInput,
} from "./components/ProjectInflowPanel";
import { type PlanningEditTarget } from "./components/PlanningItemEditor";
import { type ScheduleProjectReference } from "./components/scheduleLinkage";
import { type VoiceCommandOutcome } from "./components/VoiceCommandSheet";
import { copy } from "./copy";
import {
  deviceSignalsSupported,
  getCallLogPermission,
  readNativeMissedCalls,
  requestCallLogPermission,
  type NativeCallLogPermission,
} from "./device-signals";
import {
  conversationIdForRequest,
  freshHomeRequest,
  mergeCreatedConversation,
  type ConversationSendOptions,
} from "./conversationRouting";
import {
  clearDeviceSession,
  prepareDeviceSessionWrite,
  readDeviceSession,
  readOrCreateInstallationId,
  saveDeviceSession,
} from "./device-session";
import { personalServerBaseUrl } from "./server-config";
import { isUnauthorizedFailure } from "./session-retry";
import { SessionCoordinator, SessionSuperseded } from "./sessionCoordinator";
import { withinDeadline } from "./api/request";
import { createUuidV7 } from "./uuid";
import {
  earlierSyncCursor,
  laterSyncCursor,
  readSyncCursor,
  writeSyncCursor,
} from "./sync-cursor";
import {
  planningViewRange,
  samePlanningViewRange,
  type PlanningViewRange,
} from "./planningRange";
import {
  installAndroidBackBridge,
  registerMobileBackHandler,
} from "./mobileBack";
import {
  calendarDestinationActivation,
  calendarDestinationLoad,
  type CalendarNavigationIntent,
} from "./calendarNavigation";
import { localDayKey, millisecondsUntilNextLocalDay } from "./homeSchedule";
import {
  acknowledgePendingReminderNavigation,
  cancelLocalReminder,
  getNativePushToken,
  getNotificationPermissionStatus,
  localNotificationsSupported,
  peekPendingReminderNavigation,
  reconcilePlanningReminders,
  reminderFallbackDestination,
  type RemoteReminderStatus,
  type ReminderSyncStatus,
} from "./local-notifications";
import { WorkspaceRouteBoundary } from "./components/WorkspaceRouteBoundary";
import {
  DeliveryFeedback,
  type DeliveryNotice,
} from "./components/DeliveryAttention";
import {
  actionableDeliveryFailureCount,
  inflowFailureKey,
  manualDeliveryFailures,
} from "./deliveryAttention";
import { deliveryAttentionCopy } from "./copy/deliveryAttention";
import {
  markInflowSeenBatch,
  reconcileInflowSeenBatch,
} from "./home-inflow-batch";
import { AssistantInteractiveCanvas } from "./components/AssistantInteractiveCanvas";
import { presentationForMessage } from "./assistantPresentation";

type AppMode =
  "configuration" | "server-unreachable" | "loading" | "ready" | "error";
type ConversationJobs = Record<string, AgentJob>;
type AssistantDraft = {
  id: string;
  text: string;
  autoSend: boolean;
};
type GmailAction =
  | { kind: "authorizing"; workspaceId: string; accountId?: string }
  | { kind: "syncing" | "disconnecting"; accountId: string };

// Once preloaded, the module is used directly: a lazy component still suspends on its first render.
let loadedConversationWorkspace:
  typeof import("./components/ConversationWorkspace") | undefined;
const loadConversationWorkspace = () =>
  import("./components/ConversationWorkspace").then(
    (module) => (loadedConversationWorkspace = module),
  );
const LazyConversationWorkspace = lazy(() =>
  loadConversationWorkspace().then((module) => ({
    default: module.ConversationWorkspace,
  })),
);
const ConversationWorkspace = (
  props: ComponentProps<typeof LazyConversationWorkspace>,
) => {
  const Loaded = loadedConversationWorkspace?.ConversationWorkspace;
  return Loaded ? (
    <Loaded {...props} />
  ) : (
    <LazyConversationWorkspace {...props} />
  );
};
const DecisionInboxWorkspace = lazy(() =>
  import("./components/DecisionInboxWorkspace").then((module) => ({
    default: module.DecisionInboxWorkspace,
  })),
);
const MeetingsWorkspace = lazy(() =>
  import("./components/MeetingsWorkspace").then((module) => ({
    default: module.MeetingsWorkspace,
  })),
);
const PlanningWorkspace = lazy(() =>
  import("./components/PlanningWorkspace").then((module) => ({
    default: module.PlanningWorkspace,
  })),
);
const PlanningItemEditor = lazy(() =>
  import("./components/PlanningItemEditor").then((module) => ({
    default: module.PlanningItemEditor,
  })),
);
const ProjectsWorkspace = lazy(() =>
  import("./components/ProjectsWorkspace").then((module) => ({
    default: module.ProjectsWorkspace,
  })),
);
const SettingsWorkspace = lazy(() =>
  import("./components/SettingsWorkspace").then((module) => ({
    default: module.SettingsWorkspace,
  })),
);

export default function App({
  previewHomeAppearance,
}: {
  previewHomeAppearance?: HomeAppearance;
}) {
  const mobileLayout = useMobileLayout();
  const apiBaseUrl = personalServerBaseUrl ?? "";
  const [deckIntent, setDeckIntent] = useState<{ id: number; view: string }>();
  const consumeDeckIntent = useCallback(
    (id: number) =>
      setDeckIntent((current) => (current?.id === id ? undefined : current)),
    [],
  );
  const [tokens, setTokens] = useState<SessionTokens | undefined>(undefined);
  const [sessionLoaded, setSessionLoaded] = useState(false);
  const [mode, setMode] = useState<AppMode>("loading");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [destination, setDestination] = useState<OsDestination>("home");
  const [shortcuts, setShortcuts] = useState(readShortcuts);
  const [homeAppearance, setHomeAppearance] = useState(
    () => previewHomeAppearance ?? readHomeAppearance(),
  );
  // Only a switch the user flipped is remembered, so an untouched install keeps following the default.
  const homeAppearanceChosen = useRef(false);
  useEffect(() => {
    if (homeAppearanceChosen.current && !previewHomeAppearance)
      saveHomeAppearance(homeAppearance);
  }, [homeAppearance, previewHomeAppearance]);
  const toggleHomeAppearance = () => {
    homeAppearanceChosen.current = true;
    setHomeAppearance((previous) =>
      previous === "assistant" ? "classic" : "assistant",
    );
  };
  const [shortcutComposerFocus, setShortcutComposerFocus] = useState(false);
  const consumeShortcutComposerFocus = useCallback(
    () => setShortcutComposerFocus(false),
    [],
  );
  const [homeChatOpen, setHomeChatOpen] = useState(false);
  const [deliveryNotice, setDeliveryNotice] = useState<DeliveryNotice>();
  const [deliveryWatchStarted, setDeliveryWatchStarted] = useState<number>();
  const [recoveryEntry, setRecoveryEntry] = useState(0);
  const knownDeliveryFailures = useRef<ReadonlySet<string> | undefined>(
    undefined,
  );
  const reportedInflowFailures = useRef(new Set<string>());
  const homeChatVisible = destination === "home" && homeChatOpen;
  // On the AI home a question is answered in place, on the phone and the desk alike, like a chat app:
  // the home stays, the conversation opens where the briefing was. The classic home keeps the chat page.
  const inlineChat = homeChatVisible && homeAppearance === "assistant";
  // The AI home answers in place, so have the conversation view ready before the first question:
  // otherwise its first load would blank the whole home for a moment.
  useEffect(() => {
    if (destination !== "home" || homeAppearance !== "assistant") return;
    const timer = window.setTimeout(
      () => void loadConversationWorkspace().catch(() => undefined),
      300,
    );
    return () => window.clearTimeout(timer);
  }, [destination, homeAppearance]);
  const [inlineChatSelected, setInlineChatSelected] = useState(false);
  const homeConversationForeground =
    homeChatVisible && (!inlineChat || inlineChatSelected);
  const [homeChatDraft, setHomeChatDraft] = useState<HomeChatDraft>({
    text: "",
  });
  const homeComposerRef = useRef<HTMLInputElement>(null);
  const [chatHistoryView, setChatHistoryView] = useState<"list" | "thread">();
  const [chatHistoryJobs, setChatHistoryJobs] = useState<ConversationJobs>({});
  const homeChatEntryGenerationRef = useRef(0);
  const restoreHomeFocusRef = useRef<"overview" | "history" | undefined>(
    undefined,
  );
  const navigationHistoryRef = useRef<OsDestination[]>([]);
  const calendarNavigationIntentRef = useRef<
    CalendarNavigationIntent | undefined
  >(undefined);
  const calendarDestinationActiveRef = useRef(false);
  const [homeSnapshot, setHomeSnapshot] = useState<HomeSnapshot | undefined>();
  const [homeLoading, setHomeLoading] = useState(false);
  const [homeError, setHomeError] = useState<string | undefined>();
  const [decisionRecommendations, setDecisionRecommendations] = useState<
    Recommendation[]
  >([]);
  const [decisionInflowItems, setDecisionInflowItems] = useState<
    ProjectInflowItem[]
  >([]);
  const [decisionItsmCandidates, setDecisionItsmCandidates] = useState<
    ProjectItsmDecisionCandidate[]
  >([]);
  const [decisionsLoading, setDecisionsLoading] = useState(false);
  const [decisionsError, setDecisionsError] = useState<string>();
  const [planningSnapshot, setPlanningSnapshot] = useState<
    PlanningSnapshot | undefined
  >();
  const [planningLoading, setPlanningLoading] = useState(false);
  const [planningError, setPlanningError] = useState<string | undefined>();
  const [planningRange, setPlanningRange] = useState<PlanningViewRange>(() =>
    planningViewRange("month"),
  );
  const planningRangeRef = useRef(planningRange);
  planningRangeRef.current = planningRange;
  const [planningProjectReferences, setPlanningProjectReferences] = useState<
    ScheduleProjectReference[]
  >([]);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [weeklyReport, setWeeklyReport] = useState<WeeklyReport>();
  const [weeklyReportHistory, setWeeklyReportHistory] = useState<
    WeeklyReportSnapshot[]
  >([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [projectTasks, setProjectTasks] = useState<Task[]>([]);
  const [projectReports, setProjectReports] = useState<Report[]>([]);
  const [projectWebhooks, setProjectWebhooks] = useState<ProjectWebhook[]>([]);
  const [projectItsmConnection, setProjectItsmConnection] =
    useState<ProjectItsmConnectionSnapshot>();
  const [googleChatAccountsAvailable, setGoogleChatAccountsAvailable] =
    useState<boolean>();
  const [googleChatAccounts, setGoogleChatAccounts] = useState<
    GoogleChatAccount[]
  >([]);
  const [googleChatAccountsLoadFailed, setGoogleChatAccountsLoadFailed] =
    useState(false);
  const [
    googleChatAuthorizationLaunching,
    setGoogleChatAuthorizationLaunching,
  ] = useState(false);
  const [googleChatAuthorizationError, setGoogleChatAuthorizationError] =
    useState<string>();
  const chatAuthorizationLaunchRef = useRef(false);
  const chatAuthorizationWindow = useRef<Window | undefined>(undefined);
  const chatAuthorizationBaseline = useRef<ReadonlyMap<string, number>>(
    new Map(),
  );
  const [googleChatSpaces, setGoogleChatSpaces] = useState<GoogleChatSpace[]>(
    [],
  );
  const chatSpacesRequestGateRef = useRef(new LatestRequestGate());
  const [projectGoogleChatSources, setProjectGoogleChatSources] = useState<
    ProjectGoogleChatSource[]
  >([]);
  const [projectInflowItems, setProjectInflowItems] = useState<
    ProjectInflowItem[]
  >([]);
  const [webhookDeliveries, setWebhookDeliveries] = useState<WebhookDelivery[]>(
    [],
  );
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string>();
  const [selectedProjectId, setSelectedProjectId] = useState<string>();
  const selectedWorkspaceIdRef = useRef(selectedWorkspaceId);
  selectedWorkspaceIdRef.current = selectedWorkspaceId;
  const selectedProjectIdRef = useRef(selectedProjectId);
  selectedProjectIdRef.current = selectedProjectId;
  const [highlightedProjectTask, setHighlightedProjectTaskId] =
    useState<Pick<Task, "id" | "status">>();
  const [completedHistoryRevision, setCompletedHistoryRevision] = useState(0);
  const [highlightedProjectInflowId, setHighlightedProjectInflowId] =
    useState<string>();
  const [highlightedScheduleId, setHighlightedScheduleId] = useState<string>();
  const [highlightedPlanningTaskId, setHighlightedPlanningTaskId] =
    useState<string>();
  const [highlightedCompletionReviewId, setHighlightedCompletionReviewId] =
    useState<string>();
  const [planningEditTarget, setPlanningEditTarget] = useState<
    PlanningEditTarget | undefined
  >();
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [projectTasksLoading, setProjectTasksLoading] = useState(false);
  const [projectDirectoryLoading, setProjectDirectoryLoading] = useState(false);
  const [projectDirectoryScope, setProjectDirectoryScope] = useState<string>();
  const [webhooksLoading, setWebhooksLoading] = useState(false);
  const [itsmLoading, setItsmLoading] = useState(false);
  const [itsmSaving, setItsmSaving] = useState(false);
  const [itsmError, setItsmError] = useState<string>();
  const [inflowLoading, setInflowLoading] = useState(false);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [reportsSaving, setReportsSaving] = useState(false);
  const [inflowSaving, setInflowSaving] = useState(false);
  const [inflowChangeItem, setInflowChangeItem] = useState<ProjectInflowItem>();
  const [inflowError, setInflowError] = useState<string>();
  const [
    googleChatAuthorizationExpiresAt,
    setGoogleChatAuthorizationExpiresAt,
  ] = useState<string>();
  const [projectsSaving, setProjectsSaving] = useState(false);
  const [goalsLoading, setGoalsLoading] = useState(false);
  const [goalsSaving, setGoalsSaving] = useState(false);
  const [goalsError, setGoalsError] = useState<string>();
  const [projectsError, setProjectsError] = useState<string>();
  const [reportsError, setReportsError] = useState<string>();
  const [weeklyReportError, setWeeklyReportError] = useState<string>();
  const [workspacesReady, setWorkspacesReady] = useState(false);
  const [selectedConversationId, setSelectedConversationId] = useState<
    string | undefined
  >(undefined);
  const [assistantDraft, setAssistantDraft] = useState<
    AssistantDraft | undefined
  >(undefined);
  const [conversationMessages, setConversationMessages] = useState<
    ConversationMessage[]
  >([]);
  const [conversationLoading, setConversationLoading] = useState(false);
  const [conversationError, setConversationError] = useState<
    string | undefined
  >(undefined);
  const [conversationJobs, setConversationJobs] = useState<ConversationJobs>(
    {},
  );
  const [agentAuthentication, setAgentAuthentication] = useState<
    AgentAuthentication | undefined
  >(undefined);
  const [authenticationRequesting, setAuthenticationRequesting] =
    useState(false);
  const [agentModelSettings, setAgentModelSettings] = useState<
    AgentModelSettings | undefined
  >(undefined);
  const [agentModelsLoading, setAgentModelsLoading] = useState(false);
  const [agentModelsSaving, setAgentModelsSaving] = useState(false);
  const [agentModelsError, setAgentModelsError] = useState<string>();
  const [calendarConnection, setCalendarConnection] = useState<
    GoogleCalendarConnection | undefined
  >();
  const [calendarLoading, setCalendarLoading] = useState(false);
  const [calendarAction, setCalendarAction] = useState<
    "authorizing" | "syncing" | "disconnecting" | undefined
  >();
  const [calendarAuthorizationExpiresAt, setCalendarAuthorizationExpiresAt] =
    useState<string>();
  const [calendarError, setCalendarError] = useState<string>();
  const [gmailAccountsAvailable, setGmailAccountsAvailable] = useState(true);
  const [gmailAccounts, setGmailAccounts] = useState<GmailAccount[]>([]);
  const [gmailLoading, setGmailLoading] = useState(false);
  const [gmailActions, setGmailActions] = useState<GmailAction[]>([]);
  const [gmailAuthorizationPending, setGmailAuthorizationPending] = useState<
    { expiresAt: string } & GmailAuthorizationBaseline
  >();
  const [gmailError, setGmailError] = useState<string>();
  const [gmailInflowItems, setGmailInflowItems] = useState<
    GmailInflowCandidate[]
  >([]);
  const [gmailInflowProjects, setGmailInflowProjects] = useState<Project[]>([]);
  const [gmailInflowLoading, setGmailInflowLoading] = useState(false);
  const [gmailInflowLoadingMore, setGmailInflowLoadingMore] = useState(false);
  const [gmailInflowLoadHealth, setGmailInflowLoadHealth] =
    useState<GmailInflowLoadHealth>(emptyGmailInflowLoadHealth);
  const [gmailInflowCursors, setGmailInflowCursors] = useState<
    Record<string, string | null>
  >({});
  const [gmailInflowError, setGmailInflowError] = useState<string>();
  const [gmailInflowSavingId, setGmailInflowSavingId] = useState<string>();
  const [reminderSyncStatus, setReminderSyncStatus] =
    useState<ReminderSyncStatus>("idle");
  const [reminderSyncError, setReminderSyncError] = useState<string>();
  const [remoteReminderStatus, setRemoteReminderStatus] =
    useState<RemoteReminderStatus>("idle");
  const [deviceSignalStates, setDeviceSignalStates] = useState<
    DeviceSignalState[]
  >([]);
  const [nativeCallLogPermission, setNativeCallLogPermission] =
    useState<NativeCallLogPermission>();
  const [deviceSignalsLoading, setDeviceSignalsLoading] = useState(false);
  const [deviceSignalsError, setDeviceSignalsError] = useState<string>();
  const pendingFirstConversation = useRef<
    | {
        messageId: string;
        id: string;
        created: boolean;
      }
    | undefined
  >(undefined);
  const historyJobRequestsRef = useRef(new Set<string>());
  const selectedConversationIdRef = useRef<string | undefined>(undefined);
  const conversationListRequestGateRef = useRef(new LatestRequestGate());
  const conversationMessageRequestGateRef = useRef(new LatestRequestGate());
  const gmailInflowRequestGateRef = useRef(new LatestRequestGate());
  const projectItsmRequestGateRef = useRef(new LatestRequestGate());
  const homeRequestGateRef = useRef(new LatestRequestGate());
  const workBriefRequestGateRef = useRef(new LatestRequestGate());
  const projectInflowRequestGateRef = useRef(new LatestRequestGate());
  const projectDirectoryRequestGateRef = useRef(new LatestRequestGate());
  const planningRequestGateRef = useRef(new LatestRequestGate());
  const projectTasksRequestGateRef = useRef(new LatestRequestGate());
  const projectReportsRequestGateRef = useRef(new LatestRequestGate());
  const projectWebhooksRequestGateRef = useRef(new LatestRequestGate());
  const weeklyReportRequestGateRef = useRef(new LatestRequestGate());
  const weeklyHistoryRequestGateRef = useRef(new LatestRequestGate());
  const goalsRequestGateRef = useRef(new LatestRequestGate());
  const workspacesRequestGateRef = useRef(new LatestRequestGate());
  const calendarConnectionRequestGateRef = useRef(new LatestRequestGate());
  const gmailAccountsRequestGateRef = useRef(new LatestRequestGate());
  const refreshRequestGateRef = useRef(new LatestRequestGate());
  const bootstrapRequestGateRef = useRef(new LatestRequestGate());
  const chatAccountsRequestGateRef = useRef(new LatestRequestGate());
  const decisionInboxRequestGateRef = useRef(new LatestRequestGate());
  const openedAuthenticationUrl = useRef<string | undefined>(undefined);
  const activeSessionRef = useRef<SessionTokens | undefined>(undefined);
  const recoverSessionRef = useRef<(epoch: number) => void>(() => undefined);
  const syncCursorRef = useRef("0");
  const syncPullCoordinatorRef = useRef(new SyncPullCoordinator());
  const reminderSyncInFlightRef = useRef<Promise<boolean> | undefined>(
    undefined,
  );
  const deviceSignalSyncInFlightRef = useRef<Promise<boolean> | undefined>(
    undefined,
  );
  const pendingReminderInFlightRef = useRef(false);
  const projectDataReadyOnNavigationRef = useRef(false);
  const [message, setMessage] = useState<string | undefined>(undefined);

  const setCurrentConversationId = useCallback(
    (conversationId: string | undefined) => {
      selectedConversationIdRef.current = conversationId;
      conversationMessageRequestGateRef.current.invalidate();
      setConversationLoading(false);
      setSelectedConversationId(conversationId);
    },
    [],
  );

  const acceptConversationList = useCallback(
    (next: Conversation[]) => {
      setConversations(next);
      const selected = selectedConversationIdRef.current;
      if (selected && !next.some((item) => item.id === selected)) {
        setCurrentConversationId(undefined);
        setConversationMessages([]);
        setConversationError(undefined);
        setAssistantDraft(undefined);
      }
    },
    [setCurrentConversationId],
  );

  const sessionCoordinator = useMemo(
    () =>
      new SessionCoordinator({
        rotate: async (value) =>
          (await refreshDeviceSession(apiBaseUrl, value)).tokens,
        changed: (value) => {
          activeSessionRef.current = value;
          setTokens(value);
        },
        storage: {
          prepare: prepareDeviceSessionWrite,
          save: (value, intent) => saveDeviceSession({ tokens: value }, intent),
          clear: clearDeviceSession,
        },
      }),
    [apiBaseUrl],
  );
  const applyActiveSession = useCallback(
    (session: SessionTokens) => {
      sessionCoordinator.adopt(session);
    },
    [sessionCoordinator],
  );

  const initializeSyncCursor = useCallback((serverCursor?: string) => {
    const storedCursor = readSyncCursor();
    const cursor =
      storedCursor === undefined
        ? (serverCursor ?? "0")
        : earlierSyncCursor(storedCursor, serverCursor);
    syncCursorRef.current = cursor;
    writeSyncCursor(cursor);
  }, []);

  const persistActiveSession = useCallback(
    async (session: SessionTokens) => {
      await sessionCoordinator.install(session);
    },
    [sessionCoordinator],
  );

  const withAuthenticatedSession = useCallback(
    async <T,>(operation: (accessToken: string) => Promise<T>): Promise<T> => {
      const epoch = sessionCoordinator.epoch;
      try {
        return await sessionCoordinator.authorized(operation);
      } catch (error) {
        if (
          isUnauthorizedFailure(error) &&
          sessionCoordinator.isCurrent(epoch) &&
          sessionCoordinator.current
        ) {
          recoverSessionRef.current(epoch);
          throw new SessionSuperseded();
        }
        throw error;
      }
    },
    [sessionCoordinator],
  );
  const {
    notice: workNotice,
    run: runWorkFeedback,
    clear: clearWorkFeedback,
    dismiss: dismissWorkFeedback,
  } = useWorkFeedback();
  const withWorkFeedback = useCallback(
    <T,>(
      action: WorkFeedbackAction,
      operation: (accessToken: string) => Promise<T>,
      confirmed?: (result: T) => boolean,
    ) =>
      runWorkFeedback(
        action,
        () => withAuthenticatedSession(operation),
        confirmed,
      ),
    [runWorkFeedback, withAuthenticatedSession],
  );
  const [registeredHomeTasks, setRegisteredHomeTasks] = useState<Task[]>([]);
  const lastRegisteredHomeTaskId = useRef<string>(undefined);
  const exposeRegisteredHomeTask = useCallback((task: Task) => {
    if (task.status !== "open" || lastRegisteredHomeTaskId.current === task.id)
      return;
    lastRegisteredHomeTaskId.current = task.id;
    setRegisteredHomeTasks((current) => [
      ...current.filter((entry) => entry.id !== task.id),
      task,
    ]);
  }, []);
  const releaseRegisteredHomeTask = useCallback((id: string) => {
    setRegisteredHomeTasks((current) =>
      current.some((task) => task.id === id)
        ? current.filter((task) => task.id !== id)
        : current,
    );
  }, []);
  useEffect(() => {
    if (tokens) return;
    lastRegisteredHomeTaskId.current = undefined;
    setRegisteredHomeTasks([]);
  }, [tokens]);
  const [approvalHolds] = useState(createApprovalHolds);
  const assignment = useAssignmentReceipt({
    base: apiBaseUrl,
    authenticate: withAuthenticatedSession,
    onRegisteredTask: exposeRegisteredHomeTask,
    visible:
      destination === "home" && !homeConversationForeground
        ? "home"
        : destination === "projects"
          ? "projects"
          : undefined,
    sessionActive: Boolean(tokens),
  });
  const [expandedHomeAssignmentKey, setExpandedHomeAssignmentKey] =
    useState<number>();
  const assignmentReceipt = assignment.receipt;
  const visibleAssignment =
    assignmentReceipt &&
    (assignmentReceipt.origin === "home" ||
      assignmentReceipt.item.projectId === selectedProjectId)
      ? assignmentReceipt
      : undefined;

  const generateTicketDraft = useCallback(
    (request: TicketDraftRequest, signal: AbortSignal) =>
      withAuthenticatedSession((accessToken) =>
        requestTicketDraft(apiBaseUrl, accessToken, request, signal),
      ),
    [apiBaseUrl, withAuthenticatedSession],
  );
  const ticketPromptSession = useMemo(createTicketPromptSession, []);
  const askAboutRequest = useCallback(
    (question: string, context: string, signal: AbortSignal) =>
      withAuthenticatedSession((token) =>
        askReviewQuestion(apiBaseUrl, token, question, context, signal),
      ),
    [apiBaseUrl, withAuthenticatedSession],
  );
  const ticketPromptRuntime = useMemo(
    () => ({ generate: generateTicketDraft, session: ticketPromptSession }),
    [generateTicketDraft, ticketPromptSession],
  );
  useEffect(() => {
    if (sessionLoaded && !tokens) ticketPromptSession.clear();
  }, [sessionLoaded, tokens, ticketPromptSession]);

  const bootstrapTrustedNetworkDevice = useCallback(async () => {
    const epoch = sessionCoordinator.epoch;
    const gate = bootstrapRequestGateRef.current;
    const generation = gate.begin();
    const isCurrent = () =>
      gate.isCurrent(generation) && sessionCoordinator.isCurrent(epoch);
    setMode("loading");
    setMessage(undefined);
    try {
      const installationId = await withinDeadline(() =>
        readOrCreateInstallationId(),
      );
      const issued = await bootstrapTrustedNetworkSession(
        apiBaseUrl,
        copy.personalServer.deviceName,
        installationId,
      );
      if (!isCurrent()) return;
      initializeSyncCursor(issued.syncCursor);
      await persistActiveSession(issued.tokens);
    } catch {
      if (!isCurrent()) return;
      setMode("server-unreachable");
      setMessage(copy.messages.serverOffline);
    }
  }, [
    apiBaseUrl,
    initializeSyncCursor,
    persistActiveSession,
    sessionCoordinator,
  ]);

  const refreshConversations = useCallback(async () => {
    if (!tokens) return;
    return conversationListRequestGateRef.current.run(
      "conversations",
      (signal) =>
        withAuthenticatedSession((accessToken) =>
          fetchConversations(apiBaseUrl, accessToken, signal),
        ),
      {
        loading: setConversationLoading,
        data: acceptConversationList,
        error: (error) =>
          setConversationError(
            error ? copy.messages.conversationLoadNotice : undefined,
          ),
      },
    );
  }, [acceptConversationList, apiBaseUrl, tokens, withAuthenticatedSession]);

  const loadHomeSnapshot = useCallback(
    async (options?: { background?: boolean; quiet?: boolean }) => {
      if (!tokens) return undefined;
      const [from, to] = currentLocalDayRange();
      return homeRequestGateRef.current.run(
        "home",
        (signal) =>
          withAuthenticatedSession((accessToken) =>
            fetchHomeSnapshot(apiBaseUrl, accessToken, from, to, signal),
          ),
        {
          loading: (value) => {
            if (!options?.background || !value) setHomeLoading(value);
          },
          data: (snapshot) => {
            setHomeSnapshot(snapshot);
            setDecisionInflowItems(snapshot.inflow);
            if (!options?.background && !options?.quiet) {
              void workBriefRequestGateRef.current.run(
                "work-brief",
                () =>
                  withAuthenticatedSession((accessToken) =>
                    refreshWorkBrief(apiBaseUrl, accessToken),
                  ),
                { data: () => undefined },
              );
            }
          },
          error: (error) => {
            if (!options?.quiet)
              setHomeError(error ? copy.messages.homeLoadNotice : undefined);
          },
        },
      );
    },
    [apiBaseUrl, tokens, withAuthenticatedSession],
  );

  const manualFailures = useMemo(
    () => manualDeliveryFailures(homeSnapshot),
    [homeSnapshot],
  );
  useEffect(() => {
    if (
      !import.meta.env.DEV ||
      new URLSearchParams(location.search).get("review") !== "home-flow"
    )
      return;
    const showUpdatedFixture = () =>
      void loadHomeSnapshot({ background: true });
    window.addEventListener("preview:home-flow-ready", showUpdatedFixture);
    return () =>
      window.removeEventListener("preview:home-flow-ready", showUpdatedFixture);
  }, [loadHomeSnapshot]);
  useEffect(() => {
    if (!homeSnapshot) return;
    const prior = knownDeliveryFailures.current;
    knownDeliveryFailures.current = manualFailures;
    const newlyFailed =
      prior &&
      [...manualFailures].some((key) => {
        if (prior.has(key) || reportedInflowFailures.current.has(key))
          return false;
        const data = visibleAssignment?.data;
        if (
          !visibleAssignment ||
          data?.registration !== "promoted" ||
          !data.taskId
        )
          return true;
        const { item } = visibleAssignment;
        if (
          key ===
          `chat:${item.projectId}:${item.conversationId ?? item.id}:promoted`
        )
          return data.reaction !== "failed" && data.reply !== "failed";
        return !data.deliveries.some(
          ({ id, kind, status }) =>
            status === "failed" && key === `delivery:${kind}:${id}`,
        );
      });
    for (const key of manualFailures)
      reportedInflowFailures.current.delete(key);
    if (
      newlyFailed &&
      deliveryWatchStarted !== undefined &&
      Date.now() - deliveryWatchStarted <= 90_000 &&
      document.visibilityState === "visible" &&
      destination !== "decisions"
    ) {
      setDeliveryNotice({
        message: deliveryAttentionCopy.recentNotice,
        failed: true,
      });
    }
  }, [
    deliveryWatchStarted,
    destination,
    homeSnapshot,
    manualFailures,
    visibleAssignment,
  ]);

  useEffect(() => {
    if (!tokens || deliveryWatchStarted === undefined) return;
    // Delivery workers finish independently of the save response and may not emit a sync event.
    const timers = [3_000, 12_000, 35_000, 85_000].map((delay) =>
      window.setTimeout(() => {
        if (document.visibilityState === "visible")
          void loadHomeSnapshot({ background: true, quiet: true });
      }, delay),
    );
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [deliveryWatchStarted, loadHomeSnapshot, tokens]);

  useEffect(() => {
    if (!deliveryNotice) return;
    const timer = window.setTimeout(
      () => setDeliveryNotice(undefined),
      deliveryNotice.failed ? 12_000 : 6_000,
    );
    return () => window.clearTimeout(timer);
  }, [deliveryNotice]);

  function openDeliveryHistory() {
    setDeliveryNotice(undefined);
    navigate("decisions", { openDeliveryRecovery: true });
  }

  function showInflowDeliveryFailure(
    item: ProjectInflowItem,
    showNotice = true,
  ): boolean {
    const key = inflowFailureKey(item);
    if (!key) return false;
    if (showNotice) {
      reportedInflowFailures.current.add(key);
      setDeliveryNotice({
        message:
          item.status === "dismissed"
            ? deliveryAttentionCopy.dismissedNotice
            : deliveryAttentionCopy.promotedNotice,
        failed: true,
      });
    }
    return true;
  }

  const loadDecisionItsmCandidates = useCallback(async () => {
    if (!tokens) return { items: [], partialFailure: false };
    return withAuthenticatedSession(async (accessToken) => {
      const ownedWorkspaces = await fetchWorkspaces(apiBaseUrl, accessToken);
      const projectGroups = await Promise.allSettled(
        ownedWorkspaces.map((workspace) =>
          fetchProjects(apiBaseUrl, accessToken, workspace.id),
        ),
      );
      const ownedProjects = projectGroups.flatMap((result) =>
        result.status === "fulfilled" ? result.value : [],
      );
      const candidates = await Promise.allSettled(
        ownedProjects.map(async (project) => {
          const snapshot = await fetchProjectItsmConnection(
            apiBaseUrl,
            accessToken,
            project.id,
          );
          const connection = snapshot.item;
          if (
            connection?.enabled !== true ||
            connection.confirmationStatus !== "confirmation_required" ||
            !connection.candidateProjectName
          ) {
            return undefined;
          }
          return {
            projectName: project.title,
            connection,
          } satisfies ProjectItsmDecisionCandidate;
        }),
      );
      return {
        items: candidates.flatMap((result) =>
          result.status === "fulfilled" && result.value ? [result.value] : [],
        ),
        partialFailure:
          projectGroups.some((result) => result.status === "rejected") ||
          candidates.some((result) => result.status === "rejected"),
      };
    });
  }, [apiBaseUrl, tokens, withAuthenticatedSession]);

  const loadDecisionInbox = useCallback(async () => {
    if (!tokens) return;
    const requestGeneration = decisionInboxRequestGateRef.current.begin();
    setDecisionsLoading(true);
    setDecisionsError(undefined);
    try {
      const [itemsResult, snapshotResult, itsmResult] =
        await Promise.allSettled([
          withAuthenticatedSession((accessToken) =>
            fetchRecommendationHistory(apiBaseUrl, accessToken),
          ),
          loadHomeSnapshot(),
          loadDecisionItsmCandidates(),
        ]);
      if (!decisionInboxRequestGateRef.current.isCurrent(requestGeneration)) {
        return;
      }

      const items = itemsResult.status === "fulfilled" ? itemsResult.value : [];
      const snapshot =
        snapshotResult.status === "fulfilled"
          ? snapshotResult.value
          : undefined;
      const itsm =
        itsmResult.status === "fulfilled"
          ? itsmResult.value
          : { items: [], partialFailure: true };

      setDecisionRecommendations(items);
      setDecisionItsmCandidates(itsm.items);

      const failedSourceCount = [
        itemsResult.status === "rejected",
        !snapshot,
        itsmResult.status === "rejected" || itsm.partialFailure,
      ].filter(Boolean).length;
      if (failedSourceCount > 0) {
        setDecisionsError(
          failedSourceCount === 3
            ? copy.decisions.loadNotice
            : copy.decisions.partialLoadNotice,
        );
      }
    } catch {
      if (decisionInboxRequestGateRef.current.isCurrent(requestGeneration)) {
        setDecisionRecommendations([]);
        setDecisionInflowItems([]);
        setDecisionItsmCandidates([]);
        setDecisionsError(copy.decisions.loadNotice);
      }
    } finally {
      if (decisionInboxRequestGateRef.current.isCurrent(requestGeneration)) {
        setDecisionsLoading(false);
      }
    }
  }, [
    apiBaseUrl,
    loadDecisionItsmCandidates,
    loadHomeSnapshot,
    tokens,
    withAuthenticatedSession,
  ]);

  const loadPlanningSnapshot = useCallback(
    async (
      targetStartsAt?: string,
      requestedRange?: PlanningViewRange,
      includeBoundaryDates = false,
    ) => {
      if (!tokens) return undefined;
      const targetDate = targetStartsAt ? new Date(targetStartsAt) : undefined;
      const nextRange =
        requestedRange ??
        (targetDate && !Number.isNaN(targetDate.getTime())
          ? planningViewRange("month", targetDate)
          : planningRangeRef.current);
      planningRangeRef.current = nextRange;
      setPlanningRange((current) =>
        samePlanningViewRange(current, nextRange) ? current : nextRange,
      );
      return planningRequestGateRef.current.run(
        `${nextRange.from.toISOString()}/${nextRange.to.toISOString()}`,
        (signal) =>
          withAuthenticatedSession((accessToken) =>
            // All-day provider dates use UTC date bounds; include boundary records without changing the displayed month.
            fetchPlanning(
              apiBaseUrl,
              accessToken,
              includeBoundaryDates
                ? new Date(nextRange.from.getTime() - 86400000)
                : nextRange.from,
              includeBoundaryDates
                ? new Date(nextRange.to.getTime() + 86400000)
                : nextRange.to,
              signal,
            ),
          ),
        {
          loading: setPlanningLoading,
          data: (snapshot) => setPlanningSnapshot(snapshot),
          error: (error) =>
            setPlanningError(error ? copy.messages.homeLoadNotice : undefined),
        },
      );
    },
    [apiBaseUrl, tokens, withAuthenticatedSession],
  );

  const changePlanningRange = useCallback(
    async (range: PlanningViewRange): Promise<void> => {
      await loadPlanningSnapshot(undefined, range);
    },
    [loadPlanningSnapshot],
  );

  const synchronizePlanningReminders =
    useCallback(async (): Promise<boolean> => {
      if (!tokens || !localNotificationsSupported()) return false;
      if (reminderSyncInFlightRef.current) {
        return reminderSyncInFlightRef.current;
      }
      const operation = (async () => {
        setReminderSyncStatus("syncing");
        setReminderSyncError(undefined);
        setRemoteReminderStatus("syncing");
        try {
          const [from, to] = currentReminderRange();
          const snapshot = await withAuthenticatedSession((accessToken) =>
            fetchPlanning(apiBaseUrl, accessToken, from, to),
          );
          await reconcilePlanningReminders(snapshot);
          const permission = await getNotificationPermissionStatus();
          if (permission.status === "granted") {
            const pushToken = await getNativePushToken();
            if (pushToken.state === "ready") {
              try {
                await withAuthenticatedSession((accessToken) =>
                  registerFcmToken(
                    apiBaseUrl,
                    accessToken,
                    pushToken.registrationHandle,
                  ),
                );
                setRemoteReminderStatus("connected");
              } catch {
                setRemoteReminderStatus("error");
              }
            } else {
              setRemoteReminderStatus(
                pushToken.state === "unconfigured" ? "local-only" : "error",
              );
            }
          } else {
            try {
              await withAuthenticatedSession((accessToken) =>
                disablePushRegistration(apiBaseUrl, accessToken),
              );
            } catch {
              // Registration cleanup is retried on the next reconciliation.
            }
            setRemoteReminderStatus("local-only");
          }
          setReminderSyncStatus("ready");
          return true;
        } catch {
          setReminderSyncStatus("error");
          setReminderSyncError(copy.settings.notificationsSyncNotice);
          setRemoteReminderStatus("error");
          return false;
        }
      })();
      reminderSyncInFlightRef.current = operation;
      try {
        return await operation;
      } finally {
        if (reminderSyncInFlightRef.current === operation) {
          reminderSyncInFlightRef.current = undefined;
        }
      }
    }, [apiBaseUrl, tokens, withAuthenticatedSession]);

  const synchronizeDeviceSignals = useCallback(
    async (askForPermission = false): Promise<boolean> => {
      if (!tokens) return false;
      if (deviceSignalSyncInFlightRef.current) {
        return deviceSignalSyncInFlightRef.current;
      }
      const operation = (async () => {
        setDeviceSignalsLoading(true);
        setDeviceSignalsError(undefined);
        try {
          if (deviceSignalsSupported()) {
            const permission = askForPermission
              ? await requestCallLogPermission()
              : await getCallLogPermission();
            setNativeCallLogPermission(permission);
            const snapshot =
              permission.status === "granted"
                ? await readNativeMissedCalls(
                    Date.now() - 30 * 24 * 60 * 60 * 1_000,
                    200,
                  )
                : { calls: [], platformVersion: permission.platformVersion };
            await withAuthenticatedSession((accessToken) =>
              synchronizeMissedCalls(apiBaseUrl, accessToken, {
                permission: permission.status,
                platformVersion: snapshot.platformVersion,
                calls: snapshot.calls.map((call) => ({
                  sourceId: call.sourceId,
                  occurredAt: new Date(
                    call.occurredAtEpochMillis,
                  ).toISOString(),
                  callerName: call.callerName,
                  phoneNumber: call.phoneNumber,
                })),
              }),
            );
          }
          const states = await withAuthenticatedSession((accessToken) =>
            fetchDeviceSignalStates(apiBaseUrl, accessToken),
          );
          setDeviceSignalStates(states);
          return true;
        } catch {
          setDeviceSignalsError(copy.settings.deviceSignalsLoadNotice);
          return false;
        } finally {
          setDeviceSignalsLoading(false);
        }
      })();
      deviceSignalSyncInFlightRef.current = operation;
      try {
        return await operation;
      } finally {
        if (deviceSignalSyncInFlightRef.current === operation) {
          deviceSignalSyncInFlightRef.current = undefined;
        }
      }
    },
    [apiBaseUrl, tokens, withAuthenticatedSession],
  );

  const loadAgentModelSettings = useCallback(async () => {
    if (!tokens) return;
    setAgentModelsLoading(true);
    setAgentModelsError(undefined);
    try {
      setAgentModelSettings(
        await withAuthenticatedSession((accessToken) =>
          fetchAgentModelSettings(apiBaseUrl, accessToken),
        ),
      );
    } catch {
      setAgentModelsError(copy.settings.modelLoadFailed);
    } finally {
      setAgentModelsLoading(false);
    }
  }, [apiBaseUrl, tokens, withAuthenticatedSession]);

  const saveAgentModelSettings = useCallback(
    async (
      modelId: string | null,
      reasoningEffort: string | null,
    ): Promise<boolean> => {
      if (!tokens) return false;
      setAgentModelsSaving(true);
      setAgentModelsError(undefined);
      try {
        setAgentModelSettings(
          await withAuthenticatedSession((accessToken) =>
            updateAgentModelSettings(
              apiBaseUrl,
              accessToken,
              modelId,
              reasoningEffort,
            ),
          ),
        );
        return true;
      } catch {
        setAgentModelsError(copy.settings.modelSaveFailed);
        return false;
      } finally {
        setAgentModelsSaving(false);
      }
    },
    [apiBaseUrl, tokens, withAuthenticatedSession],
  );

  const loadGoogleCalendarConnection = useCallback(async (): Promise<
    GoogleCalendarConnection | undefined
  > => {
    if (!tokens) return undefined;
    return calendarConnectionRequestGateRef.current.run(
      "calendar-connection",
      (signal) =>
        withAuthenticatedSession((accessToken) =>
          fetchGoogleCalendarConnection(apiBaseUrl, accessToken, signal),
        ),
      {
        loading: setCalendarLoading,
        data: (connection) => {
          setCalendarConnection(connection);
          if (connection.status === "active")
            setCalendarAuthorizationExpiresAt(undefined);
        },
        error: (error) =>
          setCalendarError(
            error ? copy.settings.calendarLoadFailed : undefined,
          ),
      },
    );
  }, [apiBaseUrl, tokens, withAuthenticatedSession]);

  const beginGoogleCalendarConnection = useCallback(async (): Promise<void> => {
    if (!tokens || calendarAction) return;
    setCalendarAction("authorizing");
    setCalendarError(undefined);
    try {
      const authorization = await withAuthenticatedSession((accessToken) =>
        startGoogleCalendarAuthorization(apiBaseUrl, accessToken),
      );
      await openExternalUrl(authorization.authorizationUrl);
      setCalendarAuthorizationExpiresAt(authorization.expiresAt);
    } catch {
      setCalendarError(
        calendarConnection?.available === false
          ? copy.settings.calendarConfigurationMissing
          : copy.settings.calendarConnectFailed,
      );
    } finally {
      setCalendarAction(undefined);
    }
  }, [
    apiBaseUrl,
    calendarAction,
    calendarConnection?.available,
    tokens,
    withAuthenticatedSession,
  ]);

  const syncGoogleCalendar = useCallback(async (): Promise<void> => {
    if (!tokens || calendarAction) return;
    setCalendarAction("syncing");
    setCalendarError(undefined);
    try {
      const connection = await withAuthenticatedSession((accessToken) =>
        synchronizeGoogleCalendar(apiBaseUrl, accessToken),
      );
      setCalendarConnection(connection);
      await Promise.all([loadHomeSnapshot(), loadPlanningSnapshot()]);
    } catch {
      setCalendarError(copy.settings.calendarSyncFailed);
    } finally {
      setCalendarAction(undefined);
    }
  }, [
    apiBaseUrl,
    calendarAction,
    loadHomeSnapshot,
    loadPlanningSnapshot,
    tokens,
    withAuthenticatedSession,
  ]);

  const disconnectGoogleCalendarConnection =
    useCallback(async (): Promise<boolean> => {
      const expectedVersion = calendarConnection?.version;
      if (
        !tokens ||
        calendarAction ||
        expectedVersion === null ||
        expectedVersion === undefined
      ) {
        return false;
      }
      setCalendarAction("disconnecting");
      setCalendarError(undefined);
      try {
        await withAuthenticatedSession((accessToken) =>
          disconnectGoogleCalendar(apiBaseUrl, accessToken, expectedVersion),
        );
        setCalendarAuthorizationExpiresAt(undefined);
        await Promise.all([
          loadGoogleCalendarConnection(),
          loadHomeSnapshot(),
          loadPlanningSnapshot(),
        ]);
        return true;
      } catch {
        setCalendarError(copy.settings.calendarDisconnectProblem);
        return false;
      } finally {
        setCalendarAction(undefined);
      }
    }, [
      apiBaseUrl,
      calendarAction,
      calendarConnection?.version,
      loadGoogleCalendarConnection,
      loadHomeSnapshot,
      loadPlanningSnapshot,
      tokens,
      withAuthenticatedSession,
    ]);

  const loadGmailAccounts = useCallback(async (): Promise<
    GmailAccount[] | undefined
  > => {
    if (!tokens) return undefined;
    const response = await gmailAccountsRequestGateRef.current.run(
      "gmail-accounts",
      (signal) =>
        withAuthenticatedSession((accessToken) =>
          fetchGmailAccounts(apiBaseUrl, accessToken, signal),
        ),
      {
        loading: setGmailLoading,
        data: (response) => {
          setGmailAccountsAvailable(response.available);
          setGmailAccounts(response.items);
          setGmailAuthorizationPending((pending) =>
            pending && gmailAuthorizationChanged(pending, response.items)
              ? undefined
              : pending,
          );
        },
        error: (error) =>
          setGmailError(error ? copy.settings.gmailLoadRecovery : undefined),
      },
    );
    return response?.items;
  }, [apiBaseUrl, tokens, withAuthenticatedSession]);

  const beginGmailConnection = useCallback(
    async (workspaceId: string, accountId?: string): Promise<void> => {
      if (
        !tokens ||
        gmailActions.some((action) => action.kind === "authorizing")
      ) {
        return;
      }
      const action: GmailAction = {
        kind: "authorizing",
        workspaceId,
        accountId,
      };
      setGmailActions((current) => [...current, action]);
      setGmailError(undefined);
      try {
        const authorization = await withAuthenticatedSession((accessToken) =>
          startGmailAuthorization(apiBaseUrl, accessToken, workspaceId, {
            accountId,
          }),
        );
        await openExternalUrl(authorization.authorizationUrl);
        setGmailAuthorizationPending({
          expiresAt: authorization.expiresAt,
          ...gmailAuthorizationBaseline(workspaceId, gmailAccounts, accountId),
        });
      } catch {
        setGmailError(
          gmailAccountsAvailable
            ? copy.settings.gmailConnectRecovery
            : copy.settings.gmailConfigurationMissing,
        );
      } finally {
        setGmailActions((current) =>
          current.filter((candidate) => candidate !== action),
        );
      }
    },
    [
      apiBaseUrl,
      gmailAccountsAvailable,
      gmailAccounts,
      gmailActions,
      tokens,
      withAuthenticatedSession,
    ],
  );

  const cancelGmailAuthorization = useCallback((): void => {
    setGmailAuthorizationPending(undefined);
    setGmailError(undefined);
  }, []);

  const syncGmailAccount = useCallback(
    async (accountId: string): Promise<void> => {
      if (
        !tokens ||
        gmailActions.some(
          (action) =>
            action.kind !== "authorizing" && action.accountId === accountId,
        )
      ) {
        return;
      }
      const action: GmailAction = { kind: "syncing", accountId };
      setGmailActions((current) => [...current, action]);
      setGmailError(undefined);
      try {
        await withAuthenticatedSession((accessToken) =>
          synchronizeGmailAccount(apiBaseUrl, accessToken, accountId),
        );
        await loadGmailAccounts();
      } catch {
        const refreshedAccounts = await loadGmailAccounts();
        if (refreshedAccounts) {
          setGmailError(copy.settings.gmailSyncRecovery);
        }
      } finally {
        setGmailActions((current) =>
          current.filter((candidate) => candidate !== action),
        );
      }
    },
    [
      apiBaseUrl,
      gmailActions,
      loadGmailAccounts,
      tokens,
      withAuthenticatedSession,
    ],
  );

  const disconnectGmailConnection = useCallback(
    async (accountId: string, expectedVersion: number): Promise<boolean> => {
      if (
        !tokens ||
        gmailActions.some(
          (action) =>
            action.kind !== "authorizing" && action.accountId === accountId,
        )
      ) {
        return false;
      }
      const action: GmailAction = { kind: "disconnecting", accountId };
      setGmailActions((current) => [...current, action]);
      setGmailError(undefined);
      try {
        await withAuthenticatedSession((accessToken) =>
          disconnectGmailAccount(
            apiBaseUrl,
            accessToken,
            accountId,
            expectedVersion,
          ),
        );
        await loadGmailAccounts();
        return true;
      } catch {
        setGmailError(copy.settings.gmailDisconnectRecovery);
        return false;
      } finally {
        setGmailActions((current) =>
          current.filter((candidate) => candidate !== action),
        );
      }
    },
    [
      apiBaseUrl,
      gmailActions,
      loadGmailAccounts,
      tokens,
      withAuthenticatedSession,
    ],
  );

  const loadGoogleChatAccounts = useCallback(async (): Promise<
    GoogleChatAccount[] | undefined
  > => {
    if (!tokens) return undefined;
    const generation = chatAccountsRequestGateRef.current.begin();
    try {
      const connection = await withAuthenticatedSession((accessToken) =>
        fetchGoogleChatConnections(apiBaseUrl, accessToken),
      );
      if (!chatAccountsRequestGateRef.current.isCurrent(generation))
        return undefined;
      setGoogleChatAccountsAvailable(connection.available);
      setGoogleChatAccounts(connection.items);
      setGoogleChatAccountsLoadFailed(false);
      return connection.items;
    } catch {
      if (chatAccountsRequestGateRef.current.isCurrent(generation))
        setGoogleChatAccountsLoadFailed(true);
      return undefined;
    }
  }, [apiBaseUrl, tokens, withAuthenticatedSession]);

  const beginGoogleChatConnection = useCallback(async (): Promise<void> => {
    if (
      !tokens ||
      !googleChatAccountsAvailable ||
      chatAuthorizationLaunchRef.current ||
      googleChatAuthorizationExpiresAt
    )
      return;
    const native = isTauri();
    // Keep browser popup creation inside the click, before waiting on the server.
    const loginWindow = native
      ? undefined
      : window.open("about:blank", "_blank");
    if (!native && !loginWindow) {
      setGoogleChatAuthorizationError(chatAccountsCopy.launchFailed);
      return;
    }
    if (loginWindow) loginWindow.opener = null;
    chatAuthorizationLaunchRef.current = true;
    setGoogleChatAuthorizationLaunching(true);
    setGoogleChatAuthorizationError(undefined);
    setGoogleChatAuthorizationExpiresAt(undefined);
    chatAuthorizationBaseline.current = new Map(
      googleChatAccounts.map((account) => [account.id, account.version]),
    );
    try {
      const authorization = await withAuthenticatedSession((accessToken) =>
        startGoogleChatAuthorization(apiBaseUrl, accessToken),
      );
      if (!activeSessionRef.current) {
        loginWindow?.close();
        return;
      }
      if (new URL(authorization.authorizationUrl).protocol !== "https:")
        throw new Error("unexpected authorization URL");
      if (loginWindow) {
        if (loginWindow.closed) throw new Error("login window closed");
        loginWindow.location.replace(authorization.authorizationUrl);
        chatAuthorizationWindow.current = loginWindow;
      } else {
        await openExternalUrl(authorization.authorizationUrl);
      }
      setGoogleChatAuthorizationExpiresAt(authorization.expiresAt);
    } catch {
      loginWindow?.close();
      setGoogleChatAuthorizationError(chatAccountsCopy.launchFailed);
    } finally {
      chatAuthorizationLaunchRef.current = false;
      setGoogleChatAuthorizationLaunching(false);
    }
  }, [
    apiBaseUrl,
    googleChatAccounts,
    googleChatAccountsAvailable,
    googleChatAuthorizationExpiresAt,
    tokens,
    withAuthenticatedSession,
  ]);

  async function disconnectWorkspaceGoogleChatAccount(
    account: GoogleChatAccount,
  ) {
    try {
      await withAuthenticatedSession((accessToken) =>
        deleteGoogleChatConnection(apiBaseUrl, accessToken, account),
      );
      chatAccountsRequestGateRef.current.invalidate();
      setGoogleChatAccounts((current) =>
        current.filter((item) => item.id !== account.id),
      );
    } catch (error) {
      if (error instanceof GoogleChatRequestError && error.code === "conflict")
        await loadGoogleChatAccounts();
      throw error;
    }
  }

  const loadWorkspaces = useCallback(async () => {
    if (!tokens) return;
    return workspacesRequestGateRef.current.run(
      "workspaces",
      (signal) =>
        withAuthenticatedSession((accessToken) =>
          fetchWorkspaces(apiBaseUrl, accessToken, signal),
        ),
      {
        loading: setProjectsLoading,
        data: (items) => {
          setWorkspaces(items);
          setSelectedWorkspaceId((current) =>
            items.some((workspace) => workspace.id === current)
              ? current
              : items[0]?.id,
          );
          setWorkspacesReady(true);
        },
        error: (error) =>
          setProjectsError(
            error ? copy.messages.projectsLoadNotice : undefined,
          ),
      },
    );
  }, [apiBaseUrl, tokens, withAuthenticatedSession]);

  const loadPlanningProjectReferences = useCallback(async () => {
    if (!tokens || !workspacesReady) return;
    try {
      const results = await withAuthenticatedSession((accessToken) =>
        Promise.allSettled(
          workspaces.map(async (workspace) => ({
            workspace,
            projects: await fetchProjects(
              apiBaseUrl,
              accessToken,
              workspace.id,
            ),
          })),
        ),
      );
      const failedWorkspaceIds = new Set(
        results.flatMap((result, index) => {
          const workspaceId = workspaces[index]?.id;
          return result.status === "rejected" && workspaceId
            ? [workspaceId]
            : [];
        }),
      );
      setPlanningProjectReferences((current) => {
        const references = [
          ...current.filter((item) => failedWorkspaceIds.has(item.workspaceId)),
          ...results.flatMap((result) =>
            result.status === "fulfilled"
              ? result.value.projects.map((project) => ({
                  id: project.id,
                  title: project.title,
                  workspaceId: result.value.workspace.id,
                  workspaceName: result.value.workspace.name,
                }))
              : [],
          ),
        ];
        return Array.from(
          new Map(
            references.map((reference) => [reference.id, reference]),
          ).values(),
        );
      });
    } catch {
      // Keep the last complete project index so schedule editing stays usable.
    }
  }, [
    apiBaseUrl,
    tokens,
    workspaces,
    workspacesReady,
    withAuthenticatedSession,
  ]);

  const loadGmailInflow = useCallback(
    async (strict = false): Promise<void> => {
      if (!tokens) return;
      if (workspaces.length === 0) {
        setGmailInflowItems([]);
        setGmailInflowProjects([]);
        setGmailInflowCursors({});
        setGmailInflowError(undefined);
        setGmailInflowLoadHealth(emptyGmailInflowLoadHealth);
        setGmailInflowLoading(false);
        setGmailInflowLoadingMore(false);
        return;
      }
      const requestGeneration = gmailInflowRequestGateRef.current.begin();
      setGmailInflowLoading(true);
      setGmailInflowLoadingMore(false);
      setGmailInflowCursors({});
      setGmailInflowError(undefined);
      try {
        const results = await Promise.all(
          workspaces.map(async (workspace) => {
            const [inflow, workspaceProjects] = await Promise.allSettled([
              withAuthenticatedSession((accessToken) =>
                fetchGmailInflow(apiBaseUrl, accessToken, workspace.id),
              ),
              withAuthenticatedSession((accessToken) =>
                fetchProjects(apiBaseUrl, accessToken, workspace.id),
              ),
            ]);
            return { workspace, inflow, workspaceProjects };
          }),
        );
        if (!gmailInflowRequestGateRef.current.isCurrent(requestGeneration)) {
          if (strict) throw new SessionSuperseded();
          return;
        }
        const nextItems = results.flatMap(({ inflow }) =>
          inflow.status === "fulfilled" ? inflow.value.items : [],
        );
        const nextProjects = results.flatMap(({ workspaceProjects }) =>
          workspaceProjects.status === "fulfilled"
            ? workspaceProjects.value
            : [],
        );
        const initialFailedWorkspaces = results.flatMap(
          ({ workspace, inflow, workspaceProjects }) =>
            inflow.status === "rejected" ||
            workspaceProjects.status === "rejected" ||
            (inflow.status === "fulfilled" && inflow.value.partial)
              ? [workspace.name]
              : [],
        );
        setGmailInflowItems(
          [...nextItems].sort(
            (left, right) =>
              (Date.parse(right.receivedAt) || 0) -
              (Date.parse(left.receivedAt) || 0),
          ),
        );
        const nextCursors: Record<string, string | null> = {};
        for (const { workspace, inflow } of results) {
          if (inflow.status === "fulfilled") {
            nextCursors[workspace.id] = inflow.value.nextCursor;
          }
        }
        setGmailInflowCursors(nextCursors);
        setGmailInflowProjects(
          Array.from(
            new Map(
              nextProjects.map((project) => [project.id, project]),
            ).values(),
          ),
        );
        setGmailInflowLoadHealth(
          gmailInflowHealthAfterInitial(initialFailedWorkspaces),
        );
        setGmailInflowError(undefined);
        if (strict && initialFailedWorkspaces.length)
          throw new Error("Gmail projection incomplete");
      } catch (error) {
        if (gmailInflowRequestGateRef.current.isCurrent(requestGeneration)) {
          setGmailInflowLoadHealth(
            gmailInflowHealthAfterInitial(
              workspaces.map((workspace) => workspace.name),
            ),
          );
          setGmailInflowError(copy.gmailInflow.loadProblem);
        }
        if (strict) throw error;
      } finally {
        if (gmailInflowRequestGateRef.current.isCurrent(requestGeneration)) {
          setGmailInflowLoading(false);
        }
      }
    },
    [apiBaseUrl, tokens, withAuthenticatedSession, workspaces],
  );

  const loadMoreGmailInflow = useCallback(async (): Promise<void> => {
    if (!tokens || gmailInflowLoadingMore) return;
    const pendingPages = workspaces.flatMap((workspace) => {
      const cursor = gmailInflowCursors[workspace.id];
      return cursor ? [{ workspace, cursor }] : [];
    });
    if (pendingPages.length === 0) return;
    const requestGeneration = gmailInflowRequestGateRef.current.begin();
    setGmailInflowLoadingMore(true);
    setGmailInflowLoadHealth((current) =>
      gmailInflowHealthAfterLoadMore(current, []),
    );
    try {
      const results = await Promise.all(
        pendingPages.map(async ({ workspace, cursor }) => ({
          workspace,
          cursor,
          page: await Promise.resolve(
            withAuthenticatedSession((accessToken) =>
              fetchGmailInflow(apiBaseUrl, accessToken, workspace.id, cursor),
            ),
          ).then(
            (value) => ({ status: "fulfilled" as const, value }),
            (reason: unknown) => ({ status: "rejected" as const, reason }),
          ),
        })),
      );
      if (!gmailInflowRequestGateRef.current.isCurrent(requestGeneration)) {
        return;
      }
      const loadedItems = results.flatMap(({ page }) =>
        page.status === "fulfilled" ? page.value.items : [],
      );
      setGmailInflowItems((current) =>
        Array.from(
          new Map(
            [...current, ...loadedItems].map((item) => [item.id, item]),
          ).values(),
        ).sort(
          (left, right) =>
            (Date.parse(right.receivedAt) || 0) -
            (Date.parse(left.receivedAt) || 0),
        ),
      );
      setGmailInflowCursors((current) => {
        const next = { ...current };
        for (const { workspace, cursor, page } of results) {
          if (page.status === "fulfilled") {
            next[workspace.id] =
              page.value.nextCursor === cursor ? cursor : page.value.nextCursor;
          }
        }
        return next;
      });
      const failedWorkspaces = results.flatMap(({ workspace, cursor, page }) =>
        page.status === "rejected" ||
        (page.status === "fulfilled" && page.value.nextCursor === cursor)
          ? [workspace.name]
          : [],
      );
      setGmailInflowLoadHealth((current) =>
        gmailInflowHealthAfterLoadMore(current, failedWorkspaces),
      );
    } catch {
      if (gmailInflowRequestGateRef.current.isCurrent(requestGeneration)) {
        setGmailInflowLoadHealth((current) =>
          gmailInflowHealthAfterLoadMore(
            current,
            pendingPages.map(({ workspace }) => workspace.name),
          ),
        );
      }
    } finally {
      if (gmailInflowRequestGateRef.current.isCurrent(requestGeneration)) {
        setGmailInflowLoadingMore(false);
      }
    }
  }, [
    apiBaseUrl,
    gmailInflowCursors,
    gmailInflowLoadingMore,
    tokens,
    withAuthenticatedSession,
    workspaces,
  ]);

  const loadGoals = useCallback(async () => {
    if (!tokens) return;
    return goalsRequestGateRef.current.run(
      "goals",
      (signal) =>
        withAuthenticatedSession((accessToken) =>
          fetchGoals(apiBaseUrl, accessToken, signal),
        ),
      {
        loading: setGoalsLoading,
        data: (items) => setGoals(items),
        error: (error) =>
          setGoalsError(error ? copy.goals.loadProblem : undefined),
      },
    );
  }, [apiBaseUrl, tokens, withAuthenticatedSession]);

  const loadWeeklyReport = useCallback(
    async (workspaceId: string) => {
      if (!tokens) return undefined;
      void weeklyHistoryRequestGateRef.current.run(
        workspaceId,
        (signal) =>
          withAuthenticatedSession((accessToken) =>
            fetchWeeklyReportHistory(
              apiBaseUrl,
              accessToken,
              workspaceId,
              8,
              signal,
            ),
          ),
        {
          data: (history) => {
            if (selectedWorkspaceIdRef.current === workspaceId)
              setWeeklyReportHistory(history);
          },
          error: (error) => {
            if (error)
              setWeeklyReportError(copy.projects.weeklyReportLoadProblem);
          },
        },
      );
      return weeklyReportRequestGateRef.current.run(
        workspaceId,
        (signal) =>
          withAuthenticatedSession((accessToken) =>
            fetchWeeklyReport(
              apiBaseUrl,
              accessToken,
              workspaceId,
              undefined,
              signal,
            ),
          ),
        {
          data: (report) => {
            if (selectedWorkspaceIdRef.current === workspaceId)
              setWeeklyReport(report);
          },
          error: (error) =>
            setWeeklyReportError(
              error ? copy.projects.weeklyReportLoadProblem : undefined,
            ),
        },
      );
    },
    [apiBaseUrl, tokens, withAuthenticatedSession],
  );

  const loadProjectsForWorkspace = useCallback(
    async (
      workspaceId: string,
      preferredProjectId?: string,
      openWorkspace = false,
      refreshWeekly = true,
    ) => {
      if (
        !tokens ||
        (!openWorkspace && selectedWorkspaceIdRef.current !== workspaceId)
      )
        return false;
      if (refreshWeekly) void loadWeeklyReport(workspaceId);
      const result = await projectDirectoryRequestGateRef.current.run(
        workspaceId,
        (signal) =>
          withAuthenticatedSession((accessToken) =>
            fetchProjects(apiBaseUrl, accessToken, workspaceId, signal),
          ),
        {
          loading: (value) => {
            setProjectDirectoryLoading(value);
            if (!value) setProjectDirectoryScope(workspaceId);
          },
          data: (items) => {
            setProjects(items);
            setSelectedProjectId((current) => {
              const next = preferredProjectId ?? current;
              return items.some((project) => project.id === next)
                ? next
                : undefined;
            });
          },
          error: (error) =>
            setProjectsError(
              error ? copy.messages.projectsLoadNotice : undefined,
            ),
        },
      );
      return result !== undefined;
    },
    [apiBaseUrl, tokens, withAuthenticatedSession, loadWeeklyReport],
  );

  const loadProjectTasks = useCallback(
    async (projectId: string) => {
      if (!tokens) return undefined;
      return projectTasksRequestGateRef.current.run(
        projectId,
        (signal) =>
          withAuthenticatedSession((accessToken) =>
            fetchProjectTasks(apiBaseUrl, accessToken, projectId, signal),
          ),
        {
          loading: setProjectTasksLoading,
          data: (items) => {
            if (selectedProjectIdRef.current === projectId)
              setProjectTasks(items);
          },
          error: (error) => {
            if (selectedProjectIdRef.current === projectId)
              setProjectsError(
                error ? copy.messages.projectsLoadNotice : undefined,
              );
          },
        },
      );
    },
    [apiBaseUrl, tokens, withAuthenticatedSession],
  );

  const loadProjectCompletedTasks = useCallback(
    (projectId: string, query: ProjectCompletedQuery, signal: AbortSignal) =>
      withAuthenticatedSession((accessToken) =>
        fetchProjectCompletedTasks(
          apiBaseUrl,
          accessToken,
          projectId,
          query,
          signal,
        ),
      ),
    [apiBaseUrl, withAuthenticatedSession],
  );

  const loadProjectReports = useCallback(
    async (workspaceId: string, projectId: string) => {
      if (!tokens) return undefined;
      return projectReportsRequestGateRef.current.run(
        `${workspaceId}/${projectId}`,
        (signal) =>
          withAuthenticatedSession((accessToken) =>
            fetchProjectReports(
              apiBaseUrl,
              accessToken,
              workspaceId,
              projectId,
              signal,
            ),
          ),
        {
          loading: setReportsLoading,
          data: (reports) => {
            if (selectedProjectIdRef.current === projectId)
              setProjectReports(reports);
          },
          error: (error) =>
            setReportsError(
              error ? copy.projects.reportLoadProblem : undefined,
            ),
        },
      );
    },
    [apiBaseUrl, tokens, withAuthenticatedSession],
  );

  const createProjectWeeklyReport = useCallback(
    async (workspaceId: string, projectId: string): Promise<void> => {
      if (!tokens) return;
      setReportsSaving(true);
      setReportsError(undefined);
      try {
        const report = await withWorkFeedback("reportCreate", (accessToken) =>
          createProjectWeeklyReportRequest(
            apiBaseUrl,
            accessToken,
            workspaceId,
            projectId,
          ),
        );
        setProjectReports((current) => [
          report,
          ...current.filter((item) => item.id !== report.id),
        ]);
      } catch {
        setReportsError(copy.projects.reportGenerateProblem);
      } finally {
        setReportsSaving(false);
      }
    },
    [apiBaseUrl, tokens, withWorkFeedback],
  );

  const updateProjectReport = useCallback(
    async (
      report: Report,
      content: ProjectWeeklyReportContent,
    ): Promise<void> => {
      if (!tokens) return;
      setReportsSaving(true);
      setReportsError(undefined);
      try {
        const updated = await withWorkFeedback("reportSave", (accessToken) =>
          updateReportRequest(apiBaseUrl, accessToken, report, content),
        );
        setProjectReports((current) =>
          current.map((item) => (item.id === updated.id ? updated : item)),
        );
      } catch {
        setReportsError(copy.projects.reportSaveProblem);
      } finally {
        setReportsSaving(false);
      }
    },
    [apiBaseUrl, tokens, withWorkFeedback],
  );

  const finalizeProjectReport = useCallback(
    async (report: Report): Promise<void> => {
      if (!tokens) return;
      setReportsSaving(true);
      setReportsError(undefined);
      try {
        const finalized = await withWorkFeedback(
          "reportFinalize",
          (accessToken) =>
            finalizeReportRequest(apiBaseUrl, accessToken, report),
        );
        setProjectReports((current) =>
          current.map((item) => (item.id === finalized.id ? finalized : item)),
        );
      } catch {
        setReportsError(copy.projects.reportFinalizeProblem);
      } finally {
        setReportsSaving(false);
      }
    },
    [apiBaseUrl, tokens, withWorkFeedback],
  );

  const loadProjectWebhooks = useCallback(
    async (projectId: string) => {
      if (!tokens) return undefined;
      return projectWebhooksRequestGateRef.current
        .run(
          projectId,
          (signal) =>
            withAuthenticatedSession((accessToken) =>
              Promise.all([
                fetchProjectWebhooks(
                  apiBaseUrl,
                  accessToken,
                  projectId,
                  signal,
                ),
                fetchWebhookDeliveries(
                  apiBaseUrl,
                  accessToken,
                  projectId,
                  signal,
                ),
              ]),
            ),
          {
            loading: setWebhooksLoading,
            data: ([webhooks, deliveries]) => {
              if (selectedProjectIdRef.current !== projectId) return;
              setProjectWebhooks(webhooks);
              setWebhookDeliveries(deliveries);
            },
            error: (error) => {
              if (error) setProjectsError(copy.projects.webhookLoadProblem);
            },
          },
        )
        .then((result) =>
          result ? { webhooks: result[0], deliveries: result[1] } : undefined,
        );
    },
    [apiBaseUrl, tokens, withAuthenticatedSession],
  );

  const loadProjectItsmConnection = useCallback(
    async (projectId: string) => {
      if (!tokens) return undefined;
      return projectItsmRequestGateRef.current.run(
        projectId,
        (signal) =>
          withAuthenticatedSession((accessToken) =>
            fetchProjectItsmConnection(
              apiBaseUrl,
              accessToken,
              projectId,
              signal,
            ),
          ),
        {
          loading: setItsmLoading,
          data: (snapshot) => {
            if (selectedProjectIdRef.current === projectId)
              setProjectItsmConnection(snapshot);
          },
          error: (error) => {
            if (selectedProjectIdRef.current === projectId)
              setItsmError(error ? copy.projects.itsmLoadProblem : undefined);
          },
        },
      );
    },
    [apiBaseUrl, tokens, withAuthenticatedSession],
  );

  const loadProjectInflow = useCallback(
    async (projectId: string) => {
      if (!tokens) return undefined;
      const read = async (signal?: AbortSignal) => {
        const [sources, items] = await withAuthenticatedSession((accessToken) =>
          Promise.all([
            fetchProjectGoogleChatSources(
              apiBaseUrl,
              accessToken,
              projectId,
              signal,
            ),
            fetchProjectInflow(
              apiBaseUrl,
              accessToken,
              projectId,
              "all",
              signal,
            ),
          ]),
        );
        return { sources, items };
      };
      // Off-screen refreshes are used by assignment flows; they must not own the visible project's gate.
      if (selectedProjectIdRef.current !== projectId)
        return read().catch(() => undefined);
      return projectInflowRequestGateRef.current.run(projectId, read, {
        loading: setInflowLoading,
        data: ({ sources, items }) => {
          if (selectedProjectIdRef.current !== projectId) return;
          setProjectGoogleChatSources(sources);
          setProjectInflowItems(items);
        },
        error: (error) => {
          if (selectedProjectIdRef.current === projectId)
            setInflowError(error ? copy.projects.inflowLoadProblem : undefined);
        },
      });
    },
    [apiBaseUrl, tokens, withAuthenticatedSession],
  );

  const loadGoogleChatSpaces = useCallback(
    async (accountId: string): Promise<void> => {
      if (!tokens || !accountId) return;
      const generation = chatSpacesRequestGateRef.current.begin();
      setGoogleChatSpaces([]);
      setInflowLoading(true);
      setInflowError(undefined);
      try {
        const spaces = await withAuthenticatedSession((accessToken) =>
          fetchGoogleChatSpaces(apiBaseUrl, accessToken, accountId),
        );
        if (chatSpacesRequestGateRef.current.isCurrent(generation))
          setGoogleChatSpaces(spaces);
      } catch {
        if (chatSpacesRequestGateRef.current.isCurrent(generation))
          setInflowError(copy.projects.inflowLoadProblem);
      } finally {
        if (chatSpacesRequestGateRef.current.isCurrent(generation))
          setInflowLoading(false);
      }
    },
    [apiBaseUrl, tokens, withAuthenticatedSession],
  );

  const loadConversationMessages = useCallback(
    async (conversationId: string, background = false) => {
      if (!tokens || selectedConversationIdRef.current !== conversationId) {
        return;
      }
      const requestGeneration =
        conversationMessageRequestGateRef.current.begin();
      if (!background) {
        setConversationLoading(true);
        setConversationError(undefined);
      }
      try {
        const nextMessages = await withAuthenticatedSession((accessToken) =>
          fetchConversationMessages(apiBaseUrl, accessToken, conversationId),
        );
        if (
          conversationMessageRequestGateRef.current.isCurrent(
            requestGeneration,
          ) &&
          selectedConversationIdRef.current === conversationId
        ) {
          setConversationMessages(nextMessages);
        }
      } catch (error) {
        if (
          !background &&
          conversationMessageRequestGateRef.current.isCurrent(
            requestGeneration,
          ) &&
          selectedConversationIdRef.current === conversationId
        ) {
          setConversationMessages([]);
          setConversationError(
            error instanceof AgentRequestError && error.code === "notFound"
              ? copy.messages.conversationChanged
              : copy.messages.conversationLoadNotice,
          );
        }
      } finally {
        if (
          conversationMessageRequestGateRef.current.isCurrent(
            requestGeneration,
          ) &&
          selectedConversationIdRef.current === conversationId
        ) {
          setConversationLoading(false);
        }
      }
    },
    [apiBaseUrl, tokens, withAuthenticatedSession],
  );

  const refresh = useCallback(async () => {
    if (!sessionLoaded) return;
    if (!tokens) return;
    const epoch = sessionCoordinator.epoch;
    const conversationRequestGeneration =
      conversationListRequestGateRef.current.begin();
    await refreshRequestGateRef.current.run(
      "session-overview",
      async (signal) => {
        const results = await Promise.allSettled([
          withAuthenticatedSession((accessToken) =>
            fetchConversations(apiBaseUrl, accessToken, signal),
          ),
          withAuthenticatedSession((accessToken) =>
            fetchAgentAuthentication(apiBaseUrl, accessToken, signal),
          ),
          loadHomeSnapshot(),
        ]);
        if (!sessionCoordinator.isCurrent(epoch) || !sessionCoordinator.current)
          throw new SessionSuperseded();
        return results;
      },
      {
        loading: (value) => {
          if (value) {
            setMode("loading");
            setMessage(undefined);
          }
        },
        data: ([conversationsResult, authenticationResult, homeResult]) => {
          if (
            conversationsResult.status === "fulfilled" &&
            conversationListRequestGateRef.current.isCurrent(
              conversationRequestGeneration,
            )
          ) {
            acceptConversationList(conversationsResult.value);
          }
          if (authenticationResult.status === "fulfilled")
            setAgentAuthentication(authenticationResult.value);
          const available =
            conversationsResult.status === "fulfilled" ||
            authenticationResult.status === "fulfilled" ||
            (homeResult.status === "fulfilled" && homeResult.value);
          setMode(available ? "ready" : "error");
          if (conversationsResult.status === "rejected")
            setConversationError(copy.messages.conversationLoadNotice);
          if (!available) setMessage(copy.messages.conversationLoadNotice);
        },
        error: (error) => {
          if (!error) return;
          setMode("error");
          setMessage(copy.messages.conversationLoadNotice);
        },
      },
      16_000,
    );
  }, [
    acceptConversationList,
    loadHomeSnapshot,
    sessionLoaded,
    tokens,
    withAuthenticatedSession,
    sessionCoordinator,
  ]);

  const refreshSynchronizedProjections = useCallback(
    async (
      changes: SyncChange[],
      forceFull = false,
      signal?: AbortSignal,
    ): Promise<void> => {
      const entityTypes = new Set(changes.map((change) => change.entityType));
      if (forceFull || entityTypes.has("task"))
        setCompletedHistoryRevision((current) => current + 1);
      if (forceFull || entityTypes.has("task_completion_review"))
        window.dispatchEvent(new Event("completion-reviews-changed"));
      const affectsWork =
        forceFull ||
        [
          "task",
          "schedule_entry",
          "calendar_event",
          "calendar_account",
          "project",
          "goal",
          "intelligence_signal",
          "recommendation",
          "recommendation_decision",
          "recommendation_action_result",
          "project_inflow_item",
          "project_inflow_analysis",
          "itsm_issue_sync",
        ].some((entityType) => entityTypes.has(entityType));
      const affectsDecisions =
        forceFull ||
        [
          "intelligence_signal",
          "recommendation",
          "recommendation_decision",
          "recommendation_action_result",
        ].some((entityType) => entityTypes.has(entityType));
      const affectsConversations =
        forceFull ||
        ["conversation", "message", "agent_job"].some((entityType) =>
          entityTypes.has(entityType),
        );
      const affectsAgentSettings =
        forceFull || entityTypes.has("agent_preference");
      const affectsCalendarConnection =
        forceFull || entityTypes.has("calendar_account");
      const affectsGoogleChat =
        forceFull ||
        entityTypes.has("google_chat_account") ||
        entityTypes.has("project_google_chat_source") ||
        entityTypes.has("project_inflow_item") ||
        entityTypes.has("project_inflow_analysis");
      const affectsItsm =
        forceFull || entityTypes.has("project_itsm_connection");
      const affectsGmail =
        forceFull ||
        entityTypes.has("gmail_account") ||
        entityTypes.has("gmail_message") ||
        entityTypes.has("gmail_inflow_candidate");

      const required = async (operation: Promise<unknown>) => {
        const result = await operation;
        if (result === undefined || result === false)
          throw new Error("Projection read did not complete");
        return result;
      };
      const projections: Record<
        string,
        (signal: AbortSignal) => Promise<unknown>
      > = {};
      if (affectsWork) {
        projections.home = () =>
          required(loadHomeSnapshot({ background: true }));
        projections.planning = () => required(loadPlanningSnapshot());
        projections.goals = () => required(loadGoals());
        if (selectedWorkspaceId)
          projections.projects = () =>
            required(
              loadProjectsForWorkspace(
                selectedWorkspaceId,
                undefined,
                false,
                false,
              ),
            );
        if (selectedProjectId)
          projections.tasks = () =>
            required(loadProjectTasks(selectedProjectId));
      }
      if (affectsDecisions)
        projections.decisions = async (signal) => {
          const items = await withAuthenticatedSession((accessToken) =>
            fetchRecommendationHistory(apiBaseUrl, accessToken),
          );
          signal.throwIfAborted();
          setDecisionRecommendations(items);
        };
      if (affectsConversations) {
        projections.conversations = async () => {
          await required(refreshConversations());
          if (selectedConversationId)
            await loadConversationMessages(selectedConversationId, true);
        };
      }
      if (affectsAgentSettings)
        projections.agentSettings = async (signal) => {
          const settings = await withAuthenticatedSession((accessToken) =>
            fetchAgentModelSettings(apiBaseUrl, accessToken),
          );
          signal.throwIfAborted();
          setAgentModelSettings(settings);
        };
      if (affectsCalendarConnection)
        projections.calendarConnection = async (signal) => {
          const connection = await withAuthenticatedSession((accessToken) =>
            fetchGoogleCalendarConnection(apiBaseUrl, accessToken),
          );
          signal.throwIfAborted();
          setCalendarConnection(connection);
        };
      if (affectsGoogleChat) {
        projections.chatAccounts = () => required(loadGoogleChatAccounts());
        if (selectedProjectId)
          projections.inflow = () =>
            required(loadProjectInflow(selectedProjectId));
      }
      if (affectsItsm) {
        projections.itsmCandidates = async (signal) => {
          const candidates = await loadDecisionItsmCandidates();
          signal.throwIfAborted();
          decisionInboxRequestGateRef.current.invalidate();
          setDecisionsLoading(false);
          setDecisionItsmCandidates(candidates.items);
          setDecisionsError(
            candidates.partialFailure
              ? copy.decisions.partialLoadNotice
              : undefined,
          );
          if (candidates.partialFailure)
            throw new Error("ITSM candidates incomplete");
        };
        if (selectedProjectId)
          projections.itsmConnection = () =>
            required(loadProjectItsmConnection(selectedProjectId));
      }
      if (affectsGmail) {
        projections.gmailAccounts = () => required(loadGmailAccounts());
        projections.gmailInflow = () => loadGmailInflow(true);
      }
      await applySyncProjections(projections, signal);
    },
    [
      acceptConversationList,
      apiBaseUrl,
      planningRange.from,
      planningRange.to,
      selectedConversationId,
      selectedProjectId,
      selectedWorkspaceId,
      loadGoogleChatAccounts,
      loadHomeSnapshot,
      loadGmailAccounts,
      loadGmailInflow,
      loadProjectInflow,
      loadProjectItsmConnection,
      loadDecisionItsmCandidates,
      loadConversationMessages,
      refreshConversations,
      loadPlanningSnapshot,
      loadGoals,
      loadProjectTasks,
      loadProjectsForWorkspace,
      withAuthenticatedSession,
    ],
  );

  const pullSyncChanges = useCallback(async (): Promise<void> => {
    if (!tokens) return;
    return syncPullCoordinatorRef.current.request(async (signal) => {
      for (let pageNumber = 0; pageNumber < 20; pageNumber += 1) {
        const after = syncCursorRef.current;
        const page = await withAuthenticatedSession((accessToken) =>
          fetchSyncChanges(apiBaseUrl, accessToken, after, signal),
        );
        if (BigInt(page.currentCursor) < BigInt(after)) {
          await refreshSynchronizedProjections([], true, signal);
          signal.throwIfAborted();
          syncCursorRef.current = page.currentCursor;
          writeSyncCursor(page.currentCursor);
          return;
        }
        if (page.items.length === 0) return;

        await refreshSynchronizedProjections(page.items, false, signal);
        signal.throwIfAborted();
        const appliedCursor = laterSyncCursor(after, page.nextCursor);
        syncCursorRef.current = appliedCursor;
        writeSyncCursor(appliedCursor);
        if (!page.hasMore) return;
      }
    });
  }, [
    apiBaseUrl,
    refreshSynchronizedProjections,
    tokens,
    withAuthenticatedSession,
  ]);

  async function discardSession(expectedEpoch: number) {
    if (!sessionCoordinator.isCurrent(expectedEpoch)) return;
    const cleared = sessionCoordinator.clear().catch(() => false);
    const clearedEpoch = sessionCoordinator.epoch;
    syncPullCoordinatorRef.current.reset();
    refreshRequestGateRef.current.invalidate();
    planningRequestGateRef.current.invalidate();
    projectTasksRequestGateRef.current.invalidate();
    projectReportsRequestGateRef.current.invalidate();
    projectWebhooksRequestGateRef.current.invalidate();
    weeklyReportRequestGateRef.current.invalidate();
    weeklyHistoryRequestGateRef.current.invalidate();
    goalsRequestGateRef.current.invalidate();
    workspacesRequestGateRef.current.invalidate();
    calendarConnectionRequestGateRef.current.invalidate();
    gmailAccountsRequestGateRef.current.invalidate();
    workBriefRequestGateRef.current.invalidate();
    chatAuthorizationWindow.current?.close();
    chatAuthorizationWindow.current = undefined;
    setTokens(undefined);
    setHomeChatOpen(false);
    setDeliveryNotice(undefined);
    setDeliveryWatchStarted(undefined);
    clearWorkFeedback();
    assignment.close();
    setRecoveryEntry(0);
    knownDeliveryFailures.current = undefined;
    reportedInflowFailures.current.clear();
    setHomeChatDraft({ text: "" });
    setChatHistoryView(undefined);
    setChatHistoryJobs({});
    homeChatEntryGenerationRef.current += 1;
    setConversations([]);
    setHomeSnapshot(undefined);
    setHomeError(undefined);
    homeRequestGateRef.current.invalidate();
    projectDirectoryRequestGateRef.current.invalidate();
    setProjectDirectoryLoading(false);
    setProjectDirectoryScope(undefined);
    projectInflowRequestGateRef.current.invalidate();
    chatAccountsRequestGateRef.current.invalidate();
    setGoogleChatAccounts([]);
    setGoogleChatAccountsAvailable(undefined);
    setGoogleChatAccountsLoadFailed(false);
    setGoogleChatAuthorizationExpiresAt(undefined);
    setGoogleChatAuthorizationError(undefined);
    decisionInboxRequestGateRef.current.invalidate();
    setDecisionRecommendations([]);
    setDecisionInflowItems([]);
    setDecisionItsmCandidates([]);
    setDecisionsError(undefined);
    setPlanningSnapshot(undefined);
    setPlanningError(undefined);
    setPlanningProjectReferences([]);
    setWorkspaces([]);
    setWorkspacesReady(false);
    setProjects([]);
    setWeeklyReport(undefined);
    setWeeklyReportHistory([]);
    setGoals([]);
    setProjectTasks([]);
    setSelectedWorkspaceId(undefined);
    setSelectedProjectId(undefined);
    setHighlightedProjectTaskId(undefined);
    setHighlightedProjectInflowId(undefined);
    setHighlightedScheduleId(undefined);
    setHighlightedPlanningTaskId(undefined);
    setPlanningEditTarget(undefined);
    setProjectsError(undefined);
    setWeeklyReportError(undefined);
    setGoalsError(undefined);
    setConversationMessages([]);
    setCurrentConversationId(undefined);
    setAssistantDraft(undefined);
    setConversationJobs({});
    setAgentAuthentication(undefined);
    setAgentModelSettings(undefined);
    setAgentModelsError(undefined);
    setCalendarConnection(undefined);
    setCalendarError(undefined);
    setCalendarAuthorizationExpiresAt(undefined);
    setCalendarAction(undefined);
    setGmailAccountsAvailable(true);
    setGmailAccounts([]);
    setGmailError(undefined);
    setGmailAuthorizationPending(undefined);
    setGmailActions([]);
    setGmailInflowItems([]);
    setGmailInflowProjects([]);
    setGmailInflowCursors({});
    setGmailInflowLoadingMore(false);
    setGmailInflowLoadHealth(emptyGmailInflowLoadHealth);
    setGmailInflowError(undefined);
    setGmailInflowSavingId(undefined);
    setReminderSyncStatus("idle");
    setReminderSyncError(undefined);
    setRemoteReminderStatus("idle");
    pendingFirstConversation.current = undefined;
    historyJobRequestsRef.current.clear();
    conversationListRequestGateRef.current.invalidate();
    conversationMessageRequestGateRef.current.invalidate();
    gmailInflowRequestGateRef.current.invalidate();
    projectItsmRequestGateRef.current.invalidate();
    await cleared;
    if (sessionCoordinator.isCurrent(clearedEpoch))
      await bootstrapTrustedNetworkDevice();
  }
  recoverSessionRef.current = (epoch) => {
    void discardSession(epoch);
  };

  useEffect(() => {
    let current = true;

    if (!apiBaseUrl) {
      setMode("configuration");
      setSessionLoaded(true);
      return () => {
        current = false;
      };
    }

    void withinDeadline(() => readDeviceSession())
      .then(async (stored) => {
        if (!current) return;
        if (stored) {
          initializeSyncCursor();
          applyActiveSession(stored.tokens);
          setMode("loading");
        } else {
          await bootstrapTrustedNetworkDevice();
        }
      })
      .catch(() => {
        if (current) {
          void bootstrapTrustedNetworkDevice();
        }
      })
      .finally(() => {
        if (current) setSessionLoaded(true);
      });

    return () => {
      current = false;
    };
  }, [
    apiBaseUrl,
    applyActiveSession,
    bootstrapTrustedNetworkDevice,
    initializeSyncCursor,
  ]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(
    () => () => {
      for (const gate of [
        homeRequestGateRef,
        workBriefRequestGateRef,
        projectDirectoryRequestGateRef,
        planningRequestGateRef,
        projectTasksRequestGateRef,
        projectReportsRequestGateRef,
        projectWebhooksRequestGateRef,
        weeklyReportRequestGateRef,
        weeklyHistoryRequestGateRef,
        goalsRequestGateRef,
        workspacesRequestGateRef,
        calendarConnectionRequestGateRef,
        gmailAccountsRequestGateRef,
        refreshRequestGateRef,
        bootstrapRequestGateRef,
        conversationListRequestGateRef,
        conversationMessageRequestGateRef,
        projectInflowRequestGateRef,
        projectItsmRequestGateRef,
        chatAccountsRequestGateRef,
        gmailInflowRequestGateRef,
      ])
        gate.current.invalidate();
      syncPullCoordinatorRef.current.reset();
    },
    [],
  );

  useEffect(() => {
    if (!tokens || mode !== "ready") return;
    let active = true;
    const controller = new AbortController();
    let reconnectDelay = 1_000;

    const pullVisibleChanges = () => {
      if (document.visibilityState === "visible") {
        void pullSyncChanges().catch(() => undefined);
      }
    };
    const subscribe = async () => {
      while (active && !controller.signal.aborted) {
        try {
          await withAuthenticatedSession((accessToken) =>
            streamSyncCursor(
              apiBaseUrl,
              accessToken,
              syncCursorRef.current,
              controller.signal,
              () => void pullSyncChanges().catch(() => undefined),
            ),
          );
          reconnectDelay = 1_000;
        } catch (error) {
          if (
            !active ||
            controller.signal.aborted ||
            (error instanceof DOMException && error.name === "AbortError")
          ) {
            return;
          }
        }
        await new Promise<void>((resolve) => {
          const done = () => {
            window.clearTimeout(timer);
            controller.signal.removeEventListener("abort", done);
            resolve();
          };
          const timer = window.setTimeout(done, reconnectDelay);
          controller.signal.addEventListener("abort", done, { once: true });
          if (controller.signal.aborted) done();
        });
        reconnectDelay = Math.min(reconnectDelay * 2, 15_000);
      }
    };

    void pullSyncChanges().catch(() => undefined);
    void subscribe();
    const reconciliation = window.setInterval(pullVisibleChanges, 15_000);
    window.addEventListener("focus", pullVisibleChanges);
    document.addEventListener("visibilitychange", pullVisibleChanges);
    window.addEventListener("online", pullVisibleChanges);
    return () => {
      active = false;
      controller.abort();
      window.clearInterval(reconciliation);
      window.removeEventListener("focus", pullVisibleChanges);
      document.removeEventListener("visibilitychange", pullVisibleChanges);
      window.removeEventListener("online", pullVisibleChanges);
    };
  }, [apiBaseUrl, mode, pullSyncChanges, tokens, withAuthenticatedSession]);

  useLayoutEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      window.scrollTo({ top: 0, left: 0, behavior: "auto" });
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      window.scrollTo({
        top: 0,
        left: 0,
        behavior: "auto",
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [destination]);

  useEffect(() => {
    if (!tokens || mode !== "ready") return;
    return runWhenBrowserIsIdle(() => {
      void synchronizePlanningReminders();
    });
  }, [mode, planningSnapshot, synchronizePlanningReminders, tokens]);

  useEffect(() => {
    if (!tokens || mode !== "ready") return;
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") {
        void synchronizeDeviceSignals(false);
      }
    };
    const cancelInitialSync = runWhenBrowserIsIdle(() => {
      void synchronizeDeviceSignals(false);
    });
    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      cancelInitialSync();
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [mode, synchronizeDeviceSignals, tokens]);

  useEffect(() => {
    if (!desktopInflowNotificationsSupported()) return;
    let active = true;
    let enabled = desktopInflowNotificationsEnabled();
    const configure = () =>
      configureDesktopInflowNotifications(
        apiBaseUrl,
        enabled ? tokens?.accessToken : undefined,
      ).catch(() => {
        if (active)
          window.dispatchEvent(
            new CustomEvent(desktopNotificationConfigurationErrorEvent),
          );
      });
    const preferenceChanged = (event: Event) => {
      enabled = Boolean((event as CustomEvent<boolean>).detail);
      void configure();
    };
    const registration = listen("inflow-notification-auth-required", () => {
      if (!active || !tokens || !enabled) return;
      void withAuthenticatedSession(async (accessToken) => {
        await fetchPushRegistration(apiBaseUrl, accessToken);
        if (active)
          await configureDesktopInflowNotifications(apiBaseUrl, accessToken);
      }).catch(() => {
        if (active)
          window.dispatchEvent(
            new CustomEvent(desktopNotificationConfigurationErrorEvent),
          );
      });
    });
    void configure();
    window.addEventListener(
      desktopNotificationPreferenceEvent,
      preferenceChanged,
    );
    return () => {
      active = false;
      window.removeEventListener(
        desktopNotificationPreferenceEvent,
        preferenceChanged,
      );
      void registration.then((unlisten) => unlisten());
    };
  }, [apiBaseUrl, tokens, withAuthenticatedSession]);

  useEffect(() => {
    if (!tokens) return;
    let active = true;
    const openPendingReminder = () => {
      if (pendingReminderInFlightRef.current) return;
      pendingReminderInFlightRef.current = true;
      void peekPendingReminderNavigation()
        .then(async (navigation) => {
          if (!active || !navigation) return;
          if (navigation.itemType === "task_completion_review") {
            setHighlightedCompletionReviewId(navigation.itemId);
            navigate("home");
            window.dispatchEvent(new Event("completion-reviews-changed"));
            await acknowledgePendingReminderNavigation(navigation);
            return;
          }
          if (
            navigation.itemType === "google_chat_inflow" &&
            navigation.projectId
          ) {
            if (!workspacesReady) return;
            for (const workspace of workspaces) {
              const available = await withAuthenticatedSession((accessToken) =>
                fetchProjects(apiBaseUrl, accessToken, workspace.id),
              );
              const project = available.find(
                (item) => item.id === navigation.projectId,
              );
              if (!project) continue;
              await openProjectFromAssistant(project);
              const inflow = await loadProjectInflow(project.id);
              if (!active || !inflow) return;
              const item = inflow.items.find(
                (item) =>
                  item.conversationId === navigation.itemId ||
                  item.id === navigation.itemId,
              );
              setHighlightedProjectInflowId(item?.id);
              await acknowledgePendingReminderNavigation(navigation);
              return;
            }
            navigate("home");
            await acknowledgePendingReminderNavigation(navigation);
            return;
          }
          if (
            ["gmail_inflow", "brief", "weekly_report"].includes(
              navigation.itemType,
            )
          ) {
            navigate("home");
            await loadHomeSnapshot();
            await acknowledgePendingReminderNavigation(navigation);
            return;
          }
          if (navigation.destination === "home") {
            navigate("home");
            await acknowledgePendingReminderNavigation(navigation);
            return;
          }
          if (
            navigation.destination === "projects" &&
            navigation.itemType === "task" &&
            navigation.projectId
          ) {
            if (!workspacesReady) return;
            await openTaskFromAssistant({
              id: navigation.itemId,
              projectId: navigation.projectId,
            });
            if (!active) return;
            await acknowledgePendingReminderNavigation(navigation);
            return;
          }
          const snapshot = await loadPlanningSnapshot(
            undefined,
            planningViewRange(
              "month",
              navigation.targetAtEpochMillis
                ? new Date(navigation.targetAtEpochMillis)
                : new Date(),
            ),
          );
          if (!active || !snapshot) return;
          const reminderDestination = reminderFallbackDestination(navigation);
          navigate(reminderDestination, {
            calendarDataReady: reminderDestination === "calendar",
          });
          if (navigation.itemType === "schedule") {
            setHighlightedPlanningTaskId(undefined);
            setHighlightedScheduleId(navigation.itemId);
          } else {
            setHighlightedScheduleId(undefined);
            setHighlightedPlanningTaskId(navigation.itemId);
          }
          await acknowledgePendingReminderNavigation(navigation);
        })
        .catch(() => undefined)
        .finally(() => {
          pendingReminderInFlightRef.current = false;
        });
    };
    openPendingReminder();
    window.addEventListener("focus", openPendingReminder);
    const openPendingVisibleReminder = () => {
      if (document.visibilityState === "visible") openPendingReminder();
    };
    document.addEventListener("visibilitychange", openPendingVisibleReminder);
    return () => {
      active = false;
      window.removeEventListener("focus", openPendingReminder);
      document.removeEventListener(
        "visibilitychange",
        openPendingVisibleReminder,
      );
    };
  }, [loadPlanningSnapshot, projects, tokens, workspaces, workspacesReady]);

  useEffect(() => {
    if (!tokens) return;
    let active = true;
    let observedDay = localDayKey();
    let rolloverTimer: number | undefined;

    const scheduleRollover = () => {
      rolloverTimer = window.setTimeout(() => {
        if (!active) return;
        observedDay = localDayKey();
        void loadHomeSnapshot();
        scheduleRollover();
      }, millisecondsUntilNextLocalDay());
    };
    const refreshAfterDayChange = () => {
      const currentDay = localDayKey();
      if (
        document.visibilityState !== "visible" ||
        currentDay === observedDay
      ) {
        return;
      }
      observedDay = currentDay;
      void loadHomeSnapshot();
    };

    scheduleRollover();
    document.addEventListener("visibilitychange", refreshAfterDayChange);
    return () => {
      active = false;
      if (rolloverTimer !== undefined) {
        window.clearTimeout(rolloverTimer);
      }
      document.removeEventListener("visibilitychange", refreshAfterDayChange);
    };
  }, [loadHomeSnapshot, tokens]);

  useEffect(() => {
    if (destination !== "settings") return;
    void loadAgentModelSettings();
  }, [destination, loadAgentModelSettings]);

  useEffect(() => {
    const activation = calendarDestinationActivation(
      calendarDestinationActiveRef.current,
      destination === "calendar",
    );
    calendarDestinationActiveRef.current = activation.active;
    if (!activation.active) {
      calendarNavigationIntentRef.current = undefined;
    }
    if (activation.shouldLoad) {
      const intent = calendarNavigationIntentRef.current;
      calendarNavigationIntentRef.current = undefined;
      const planningLoad = calendarDestinationLoad(intent);
      void Promise.all([
        planningLoad.shouldLoadPlanning
          ? loadPlanningSnapshot(planningLoad.targetStartsAt)
          : Promise.resolve(undefined),
        loadGoogleCalendarConnection(),
      ]);
      return;
    }
    if (destination === "settings") {
      void loadGoogleCalendarConnection();
    }
  }, [destination, loadGoogleCalendarConnection, loadPlanningSnapshot]);

  useEffect(() => {
    if (destination !== "settings") return;
    void loadGmailAccounts();
  }, [destination, loadGmailAccounts]);

  // A broken calendar or mail connection is something the owner must not miss. The home checks both each
  // time it is opened, so a connection fixed in settings clears the notice on the way back.
  const homeConnectionsChecked = useRef(false);
  useEffect(() => {
    if (destination !== "home") {
      homeConnectionsChecked.current = false;
      return;
    }
    if (!tokens || homeConnectionsChecked.current) return;
    homeConnectionsChecked.current = true;
    void loadGoogleCalendarConnection();
    void loadGmailAccounts();
  }, [destination, tokens, loadGoogleCalendarConnection, loadGmailAccounts]);
  const homeConnectionIssues = useMemo(() => {
    const calendarBroken =
      Boolean(calendarError) ||
      calendarConnection?.status === "reauth_required" ||
      calendarConnection?.status === "revoked" ||
      calendarConnection?.status === "error" ||
      (calendarConnection?.status === "active" &&
        Boolean(calendarConnection.lastErrorCode));
    const gmailBroken =
      gmailAccountsAvailable &&
      (Boolean(gmailError) ||
        gmailAccounts.some(
          (account) =>
            account.status === "reauth_required" || account.status === "error",
        ));
    return [
      ...(calendarBroken ? [copy.settings.calendarTitle] : []),
      ...(gmailBroken ? ["Gmail"] : []),
    ];
  }, [
    calendarConnection,
    calendarError,
    gmailAccounts,
    gmailAccountsAvailable,
    gmailError,
  ]);

  useEffect(() => {
    if (!tokens || !calendarAuthorizationExpiresAt) return;
    let current = true;
    const expiresAt = new Date(calendarAuthorizationExpiresAt).getTime();
    const poll = async () => {
      if (!Number.isFinite(expiresAt) || Date.now() >= expiresAt) {
        if (current) {
          setCalendarAuthorizationExpiresAt(undefined);
          setCalendarError(copy.settings.calendarAuthorizationExpired);
        }
        return;
      }
      try {
        const connection = await withAuthenticatedSession((accessToken) =>
          fetchGoogleCalendarConnection(apiBaseUrl, accessToken),
        );
        if (!current) return;
        setCalendarConnection(connection);
        if (connection.status === "active") {
          setCalendarAuthorizationExpiresAt(undefined);
          setCalendarError(undefined);
          void loadHomeSnapshot();
          void loadPlanningSnapshot();
        }
      } catch {
        if (current) setCalendarError(copy.settings.calendarLoadFailed);
      }
    };
    void poll();
    const interval = window.setInterval(() => void poll(), 2_000);
    return () => {
      current = false;
      window.clearInterval(interval);
    };
  }, [
    apiBaseUrl,
    calendarAuthorizationExpiresAt,
    loadHomeSnapshot,
    loadPlanningSnapshot,
    tokens,
    withAuthenticatedSession,
  ]);

  useEffect(() => {
    if (!tokens || !gmailAuthorizationPending) return;
    let current = true;
    let pollInFlight = false;
    const expiresAt = new Date(gmailAuthorizationPending.expiresAt).getTime();
    const poll = async () => {
      if (pollInFlight) return;
      if (!Number.isFinite(expiresAt) || Date.now() >= expiresAt) {
        if (current) {
          setGmailAuthorizationPending(undefined);
          setGmailError(copy.settings.gmailAuthorizationExpired);
        }
        return;
      }
      pollInFlight = true;
      try {
        const response = await withAuthenticatedSession((accessToken) =>
          fetchGmailAccounts(apiBaseUrl, accessToken),
        );
        if (!current) return;
        setGmailAccountsAvailable(response.available);
        setGmailAccounts(response.items);
        setGmailError(undefined);
        const authorizationChanged = gmailAuthorizationChanged(
          gmailAuthorizationPending,
          response.items,
        );
        if (!response.available || authorizationChanged) {
          setGmailAuthorizationPending(undefined);
        }
      } catch {
        if (current) setGmailError(copy.settings.gmailLoadRecovery);
      } finally {
        pollInFlight = false;
      }
    };
    void poll();
    const interval = window.setInterval(() => void poll(), 2_000);
    return () => {
      current = false;
      window.clearInterval(interval);
    };
  }, [apiBaseUrl, gmailAuthorizationPending, tokens, withAuthenticatedSession]);

  useEffect(() => {
    if (
      !tokens ||
      mode !== "ready" ||
      workspacesReady ||
      projectsLoading ||
      ![
        "home",
        "calendar",
        "projects",
        "decisions",
        "meetings",
        "settings",
      ].includes(destination)
    ) {
      return;
    }
    if (destination !== "home") {
      void loadWorkspaces();
      return;
    }
    return runWhenBrowserIsIdle(() => {
      void loadWorkspaces();
    });
  }, [
    destination,
    loadWorkspaces,
    mode,
    projectsLoading,
    tokens,
    workspacesReady,
  ]);

  useEffect(() => {
    if (
      !workspacesReady ||
      (destination !== "calendar" && planningEditTarget?.kind !== "schedule")
    ) {
      return;
    }
    void loadPlanningProjectReferences();
  }, [
    destination,
    loadPlanningProjectReferences,
    planningEditTarget?.kind,
    workspacesReady,
  ]);

  useEffect(() => {
    if (
      !tokens ||
      !workspacesReady ||
      !["home", "decisions"].includes(destination)
    ) {
      return;
    }
    void loadGmailInflow();
  }, [destination, loadGmailInflow, tokens, workspacesReady]);

  useEffect(() => {
    if (destination !== "projects") return;
    void loadGoals();
  }, [destination, loadGoals]);

  useEffect(() => {
    if (destination !== "projects" && destination !== "home") return;
    void loadGoogleChatAccounts();
  }, [destination, loadGoogleChatAccounts]);

  useEffect(() => {
    if (
      selectedWorkspaceId &&
      (destination === "projects" || destination === "meetings")
    ) {
      if (projectDataReadyOnNavigationRef.current) {
        projectDataReadyOnNavigationRef.current = false;
        return;
      }
      void loadProjectsForWorkspace(selectedWorkspaceId);
    }
  }, [destination, loadProjectsForWorkspace, selectedWorkspaceId]);

  useEffect(() => {
    projectItsmRequestGateRef.current.invalidate();
    projectInflowRequestGateRef.current.invalidate();
    projectTasksRequestGateRef.current.retain(selectedProjectId);
    projectReportsRequestGateRef.current.retain(
      selectedProjectId
        ? `${selectedWorkspaceId}/${selectedProjectId}`
        : undefined,
    );
    projectWebhooksRequestGateRef.current.retain(selectedProjectId);
    setProjectTasks([]);
    setProjectReports([]);
    setProjectWebhooks([]);
    setWebhookDeliveries([]);
    setReportsError(undefined);
    setProjectGoogleChatSources([]);
    setProjectInflowItems([]);
    setInflowError(undefined);
    setInflowLoading(false);
    setProjectItsmConnection(undefined);
    setItsmError(undefined);
    setItsmLoading(false);
    setItsmSaving(false);
  }, [selectedProjectId, selectedWorkspaceId]);

  useEffect(() => {
    if (selectedProjectId && destination === "projects") {
      void loadProjectTasks(selectedProjectId);
      if (selectedWorkspaceId) {
        void loadProjectReports(selectedWorkspaceId, selectedProjectId);
      }
      void loadProjectWebhooks(selectedProjectId);
      void loadProjectItsmConnection(selectedProjectId);
      void loadProjectInflow(selectedProjectId);
    } else if (!selectedProjectId) {
      setProjectTasks([]);
      setProjectReports([]);
      setProjectWebhooks([]);
      setProjectItsmConnection(undefined);
      setItsmError(undefined);
      setWebhookDeliveries([]);
      setProjectGoogleChatSources([]);
      setProjectInflowItems([]);
      setGoogleChatSpaces([]);
    }
  }, [
    loadProjectInflow,
    loadProjectItsmConnection,
    loadProjectReports,
    loadProjectTasks,
    loadProjectWebhooks,
    destination,
    selectedWorkspaceId,
    selectedProjectId,
  ]);

  useEffect(() => {
    if (!tokens || !googleChatAuthorizationExpiresAt) return;
    const expiresAt = new Date(googleChatAuthorizationExpiresAt).getTime();
    if (expiresAt <= Date.now()) {
      chatAuthorizationWindow.current = undefined;
      setGoogleChatAuthorizationExpiresAt(undefined);
      setGoogleChatAuthorizationError(chatAccountsCopy.expired);
      return;
    }
    let current = true;
    const poll = async () => {
      if (expiresAt <= Date.now()) {
        if (current) {
          chatAuthorizationWindow.current = undefined;
          setGoogleChatAuthorizationExpiresAt(undefined);
          setGoogleChatAuthorizationError(chatAccountsCopy.expired);
        }
        return;
      }
      const accounts = await loadGoogleChatAccounts();
      if (
        current &&
        accounts &&
        hasNewGoogleChatAuthorization(
          accounts,
          chatAuthorizationBaseline.current,
        )
      ) {
        chatAuthorizationWindow.current = undefined;
        setGoogleChatAuthorizationExpiresAt(undefined);
      }
    };
    void poll();
    const interval = window.setInterval(() => void poll(), 2_000);
    return () => {
      current = false;
      window.clearInterval(interval);
    };
  }, [googleChatAuthorizationExpiresAt, loadGoogleChatAccounts, tokens]);

  useEffect(() => {
    if (
      !tokens ||
      !agentAuthentication ||
      !["requested", "awaiting_authorization"].includes(
        agentAuthentication.state,
      )
    ) {
      return;
    }
    let current = true;
    const poll = async () => {
      try {
        const authentication = await withAuthenticatedSession((accessToken) =>
          fetchAgentAuthentication(apiBaseUrl, accessToken),
        );
        if (current) setAgentAuthentication(authentication);
      } catch {
        if (current)
          setConversationError(copy.messages.authenticationLoadNotice);
      }
    };
    const interval = window.setInterval(() => void poll(), 1_500);
    return () => {
      current = false;
      window.clearInterval(interval);
    };
  }, [agentAuthentication, apiBaseUrl, tokens, withAuthenticatedSession]);

  useEffect(() => {
    const verificationUrl = agentAuthentication?.verificationUrl;
    if (
      agentAuthentication?.state !== "awaiting_authorization" ||
      !verificationUrl ||
      openedAuthenticationUrl.current === verificationUrl
    ) {
      return;
    }
    openedAuthenticationUrl.current = verificationUrl;
    void openExternalUrl(verificationUrl).catch(() => {
      setConversationError(copy.authentication.browserOpenFailed);
    });
  }, [agentAuthentication]);

  const synchronizeAssistantDestinations = useCallback(
    async (messages: ConversationMessage[]): Promise<void> => {
      const presentation = [...messages]
        .reverse()
        .find(
          (candidate) =>
            candidate.role === "assistant" && candidate.status === "completed",
        )?.presentation;
      if (!presentation) return;
      const project = [...presentation.items]
        .reverse()
        .find((item) => item.type === "project");
      const schedule = [...presentation.items]
        .reverse()
        .find((item) => item.type === "schedule");
      await Promise.all([
        project
          ? loadProjectsForWorkspace(
              project.workspaceId,
              project.id,
              true,
            ).then((loaded) => {
              if (loaded) setSelectedWorkspaceId(project.workspaceId);
            })
          : Promise.resolve(),
        schedule ? loadPlanningSnapshot(schedule.startsAt) : Promise.resolve(),
      ]);
    },
    [loadPlanningSnapshot, loadProjectsForWorkspace],
  );

  const activeJobs = useMemo(
    () =>
      Object.values(conversationJobs)
        .filter((job) => !isTerminalAgentJob(job.state))
        .sort((left, right) => left.id.localeCompare(right.id)),
    [conversationJobs],
  );
  const activeJobKey = activeJobs
    .map((job) => `${job.conversationId}:${job.id}`)
    .join(":");

  useEffect(() => {
    if (!tokens || activeJobs.length === 0) return;
    let current = true;
    const controller = new AbortController();
    const subscribe = async (job: AgentJob) => {
      try {
        await withAuthenticatedSession((accessToken) =>
          streamConversationUpdates(
            apiBaseUrl,
            accessToken,
            job.conversationId,
            controller.signal,
            (snapshot) => {
              if (!current || snapshot.job?.id !== job.id) return;
              const streamedJob = snapshot.job;
              if (streamedJob) {
                setConversationJobs((known) => ({
                  ...known,
                  [streamedJob.conversationId]: streamedJob,
                }));
              }
              if (job.conversationId === selectedConversationIdRef.current) {
                // A slower messages GET must not overwrite a newer live reply.
                conversationMessageRequestGateRef.current.invalidate();
                setConversationLoading(false);
                setConversationMessages(snapshot.messages);
              }
              if (streamedJob && isTerminalAgentJob(streamedJob.state)) {
                void refreshConversations();
                void loadHomeSnapshot();
                void loadPlanningSnapshot();
                if (selectedWorkspaceId) {
                  void loadProjectsForWorkspace(
                    selectedWorkspaceId,
                    selectedProjectId,
                  );
                }
                if (selectedProjectId) {
                  void loadProjectTasks(selectedProjectId);
                }
                void synchronizeAssistantDestinations(snapshot.messages);
              }
            },
          ),
        );
      } catch (error) {
        if (
          current &&
          job.conversationId === selectedConversationIdRef.current &&
          !(error instanceof DOMException && error.name === "AbortError")
        ) {
          setConversationError(copy.messages.conversationLoadNotice);
        }
      }
    };
    for (const job of activeJobs) void subscribe(job);
    return () => {
      current = false;
      controller.abort();
    };
  }, [
    activeJobKey,
    apiBaseUrl,
    loadConversationMessages,
    loadHomeSnapshot,
    loadPlanningSnapshot,
    loadProjectTasks,
    loadProjectsForWorkspace,
    refreshConversations,
    selectedConversationId,
    selectedProjectId,
    selectedWorkspaceId,
    synchronizeAssistantDestinations,
    tokens,
    withAuthenticatedSession,
  ]);

  function selectConversation(conversationId: string) {
    if (destination === "home") {
      setHomeChatOpen(true);
    } else if (destination !== "chat") {
      navigate("chat");
    } else if (chatHistoryView === "list") {
      setChatHistoryView("thread");
    }
    if (selectedConversationIdRef.current === conversationId) return;
    homeChatEntryGenerationRef.current += 1;
    setAssistantDraft(undefined);
    setCurrentConversationId(conversationId);
    setConversationMessages([]);
    void loadConversationMessages(conversationId);
    void restoreConversationJob(conversationId);
  }

  function hydrateConversationHistory() {
    if (!tokens) return;
    // Keep list metadata separate from jobs subscribed to transcript updates.
    const recent = conversations
      .filter((item) => item.title || item.lastMessageAt)
      .slice(0, 8);
    for (const item of recent) {
      if (
        conversationJobs[item.id] ||
        historyJobRequestsRef.current.has(item.id)
      )
        continue;
      historyJobRequestsRef.current.add(item.id);
      void withAuthenticatedSession((accessToken) =>
        fetchLatestConversationJob(apiBaseUrl, accessToken, item.id),
      )
        .then((job) => {
          if (job && activeSessionRef.current) {
            setChatHistoryJobs((current) => ({ ...current, [item.id]: job }));
          }
        })
        .catch(() => {
          // A status lookup must not make the history list unavailable.
        })
        .finally(() => historyJobRequestsRef.current.delete(item.id));
    }
  }

  function openConversationHistory() {
    navigate("chat", { openChatHistory: true });
    setAssistantDraft(undefined);
    startConversation();
    hydrateConversationHistory();
  }

  function backFromConversationHistory() {
    homeChatEntryGenerationRef.current += 1;
    setShortcutComposerFocus(false);
    setAssistantDraft(undefined);
    startConversation();
    if (chatHistoryView === "thread") {
      setChatHistoryView("list");
      hydrateConversationHistory();
      return;
    }
    setChatHistoryView(undefined);
    if (navigationHistoryRef.current.at(-1) === "home")
      navigationHistoryRef.current.pop();
    restoreHomeFocusRef.current = "history";
    setDestination("home");
  }

  async function restoreConversationJob(conversationId: string) {
    if (!tokens) return;
    try {
      const job = await withAuthenticatedSession((accessToken) =>
        fetchLatestConversationJob(apiBaseUrl, accessToken, conversationId),
      );
      if (job && selectedConversationIdRef.current === conversationId) {
        setConversationJobs((known) => ({
          ...known,
          [conversationId]: job,
        }));
      }
    } catch {
      if (selectedConversationIdRef.current === conversationId)
        setConversationError(copy.messages.conversationLoadNotice);
    }
  }

  function startConversation() {
    setCurrentConversationId(undefined);
    setConversationMessages([]);
    setConversationLoading(false);
    setConversationError(undefined);
  }

  async function startChatConversation(): Promise<boolean> {
    homeChatEntryGenerationRef.current += 1;
    if (chatHistoryView === "list") setChatHistoryView("thread");
    setAssistantDraft(undefined);
    startConversation();
    return true;
  }

  async function removeConversation(conversationId: string): Promise<void> {
    await withAuthenticatedSession((accessToken) =>
      deleteConversation(apiBaseUrl, accessToken, conversationId),
    );
    conversationListRequestGateRef.current.invalidate();
    setConversations((current) =>
      current.filter((item) => item.id !== conversationId),
    );
    const dropJob = (current: ConversationJobs) => {
      if (!(conversationId in current)) return current;
      const next = { ...current };
      delete next[conversationId];
      return next;
    };
    setConversationJobs(dropJob);
    setChatHistoryJobs(dropJob);
    if (selectedConversationIdRef.current === conversationId) {
      setAssistantDraft(undefined);
      startConversation();
    } else if (!selectedConversationIdRef.current) {
      // The invalidated list request will not clear its pending state.
      setConversationLoading(false);
    }
  }

  function openHomeAssistant() {
    if (homeConversationForeground) {
      document.getElementById("agent-message")?.focus();
      return;
    }
    homeChatEntryGenerationRef.current += 1;
    setHomeChatOpen(true);
    setAssistantDraft(undefined);
    startConversation();
  }

  function returnToHomeOverview() {
    homeChatEntryGenerationRef.current += 1;
    restoreHomeFocusRef.current = "overview";
    setAssistantDraft(undefined);
    startConversation();
    setHomeChatOpen(false);
  }

  function openQuestionFromShortcut() {
    if (destination === "home") {
      // On the AI overview, asking means writing in the current workspace, not navigating.
      const input = homeComposerRef.current;
      if (
        homeAppearance === "assistant" &&
        !homeConversationForeground &&
        input &&
        !input.disabled &&
        input.getClientRects().length
      ) {
        input.focus();
        return;
      }
      openHomeAssistant();
      setShortcutComposerFocus(true);
    } else if (destination === "chat") {
      if (chatHistoryView === "list") setChatHistoryView("thread");
      setShortcutComposerFocus(true);
    } else {
      navigate("chat", { focusAssistant: true });
    }
  }

  function saveShortcutSettings(value: Shortcuts) {
    if (!saveShortcuts(value)) return false;
    setShortcuts(value);
    return true;
  }

  async function decideHomeRecommendation(
    recommendation: Recommendation,
    decision: RecommendationDecision,
  ): Promise<boolean> {
    if (!tokens) return false;
    setHomeError(undefined);
    try {
      const revisitAt =
        decision === "defer"
          ? new Date(Date.now() + 4 * 60 * 60 * 1_000).toISOString()
          : undefined;
      const updated = await withAuthenticatedSession((accessToken) =>
        decideRecommendation(
          apiBaseUrl,
          accessToken,
          recommendation,
          decision,
          revisitAt,
        ),
      );
      setHomeSnapshot((current) =>
        current
          ? {
              ...current,
              recommendations: current.recommendations.filter(
                (item) => item.id !== recommendation.id,
              ),
            }
          : current,
      );
      setDecisionRecommendations((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      return true;
    } catch {
      setHomeError(copy.messages.recommendationDecisionNotice);
      return false;
    }
  }

  async function retryHomeRecommendationAnalysis(
    recommendation: Recommendation,
  ): Promise<boolean> {
    if (!tokens || agentAuthentication?.state !== "ready") {
      setConversationError(copy.messages.authenticationRequired);
      return false;
    }
    const queued = await sendConversationRequest(
      copy.decisions.retryAnalysisRequest(
        recommendation.title,
        recommendation.rationale,
      ),
      createUuidV7(),
      { startFresh: true },
    );
    if (!queued) return false;

    const statusUpdated = await decideHomeRecommendation(
      recommendation,
      "request_analysis",
    );
    if (!statusUpdated) {
      void loadDecisionInbox();
    }
    navigate("chat");
    return true;
  }

  const { requestCompletion, completionDialog } = useTaskCompletion(
    async (task, note) => {
      const completed = await withWorkFeedback(
        "taskComplete",
        (accessToken) => completeTask(apiBaseUrl, accessToken, task, note),
        (result) => result.status === "completed",
      );
      if (completed.status === "completed" && task.projectId)
        setDeliveryWatchStarted(Date.now());
      return completed;
    },
  );

  async function completeHomeTask(task: Task): Promise<void> {
    if (!tokens) return;
    setHomeError(undefined);
    try {
      const completed = await requestCompletion(task);
      if (completed.status !== "completed") return;
      applyCompletedTask(task, completed);
    } catch {
      setHomeError(copy.messages.taskCompletionNotice);
      setPlanningError(copy.messages.taskCompletionNotice);
      void loadHomeSnapshot();
      void loadPlanningSnapshot();
    }
  }

  function applyCompletedTask(task: Task, completed: Task) {
    releaseRegisteredHomeTask(task.id);
    homeRequestGateRef.current.invalidate();
    if (selectedProjectIdRef.current === task.projectId)
      projectInflowRequestGateRef.current.invalidate();
    void cancelLocalReminder("task", task.id).catch(() => false);
    setHomeSnapshot((current) =>
      current
        ? {
            ...current,
            tasks: current.tasks.filter((item) => item.id !== task.id),
            dueTasks: current.dueTasks.filter((item) => item.id !== task.id),
            inflow: current.inflow.filter(
              (item) => item.promotedTaskId !== task.id,
            ),
          }
        : current,
    );
    setPlanningSnapshot((current) =>
      current
        ? {
            ...current,
            tasks: current.tasks.filter((item) => item.id !== task.id),
            completedTasks: [
              completed,
              ...current.completedTasks.filter(
                (item) => item.id !== completed.id,
              ),
            ],
          }
        : current,
    );
    setProjectTasks((current) =>
      current.filter((item) => item.id !== completed.id),
    );
    setProjectInflowItems((current) =>
      current.filter(
        (item) => item.status !== "pending" || item.promotedTaskId !== task.id,
      ),
    );
    void loadHomeSnapshot();
    if (task.projectId) {
      if (selectedProjectId === task.projectId)
        void loadProjectInflow(task.projectId);
      setProjects((current) =>
        current.map((project) =>
          project.id === task.projectId
            ? {
                ...project,
                openTaskCount: Math.max(0, project.openTaskCount - 1),
              }
            : project,
        ),
      );
      if (selectedWorkspaceId) {
        void loadProjectsForWorkspace(selectedWorkspaceId, task.projectId);
      }
    }
    void loadGoals();
  }

  async function completeTaskFromAssistant(
    task: Pick<Task, "id" | "projectId">,
  ): Promise<Task> {
    setHomeError(undefined);
    try {
      const currentTask = await withAuthenticatedSession((accessToken) =>
        fetchTask(apiBaseUrl, accessToken, task.id),
      );
      if (currentTask.status !== "open") return currentTask;
      const completed = await requestCompletion(currentTask);
      if (completed.status !== "completed") return completed;
      applyCompletedTask(currentTask, completed);
      return completed;
    } catch (error) {
      setHomeError(copy.messages.taskCompletionNotice);
      void loadHomeSnapshot();
      void loadPlanningSnapshot();
      throw error;
    }
  }

  async function loadTaskFromAssistant(
    task: Pick<Task, "id" | "projectId">,
  ): Promise<Task> {
    return withAuthenticatedSession((accessToken) =>
      fetchTask(apiBaseUrl, accessToken, task.id),
    );
  }

  async function editTaskFromAssistant(
    task: Pick<Task, "id" | "projectId">,
  ): Promise<void> {
    setHomeError(undefined);
    try {
      const currentTask = await withAuthenticatedSession((accessToken) =>
        fetchTask(apiBaseUrl, accessToken, task.id),
      );
      setPlanningEditTarget({ kind: "task", item: currentTask });
    } catch (error) {
      setHomeError(copy.messages.taskSaveNotice);
      throw error;
    }
  }

  async function editScheduleFromAssistant(
    entry: Pick<ScheduleEntry, "id" | "startsAt">,
  ): Promise<void> {
    setHomeError(undefined);
    const snapshot = await loadPlanningSnapshot(entry.startsAt);
    const currentEntry = snapshot?.schedule.find(
      (item) => item.id === entry.id,
    );
    if (!currentEntry) {
      setHomeError(copy.home.scheduleDestinationNotice);
      throw new Error("schedule unavailable");
    }
    setPlanningEditTarget({ kind: "schedule", item: currentEntry });
  }

  function applyRestoredTask(previous: Task, restored: Task) {
    setPlanningSnapshot((current) =>
      current
        ? {
            ...current,
            tasks: [
              restored,
              ...current.tasks.filter((item) => item.id !== restored.id),
            ],
            completedTasks: current.completedTasks.filter(
              (item) => item.id !== restored.id,
            ),
          }
        : current,
    );
    setProjectTasks((current) => {
      const updated = current.map((item) =>
        item.id === restored.id ? restored : item,
      );
      return restored.projectId === selectedProjectId &&
        !updated.some((item) => item.id === restored.id)
        ? [restored, ...updated]
        : updated;
    });
    if (previous.projectId) {
      setProjects((current) =>
        current.map((project) =>
          project.id === previous.projectId
            ? { ...project, openTaskCount: project.openTaskCount + 1 }
            : project,
        ),
      );
      if (selectedWorkspaceId) {
        void loadProjectsForWorkspace(selectedWorkspaceId, previous.projectId);
      }
    }
    void loadHomeSnapshot();
    void loadGoals();
  }

  async function restoreTaskRecord(taskId: string): Promise<Task> {
    const currentTask = await withAuthenticatedSession((accessToken) =>
      fetchTask(apiBaseUrl, accessToken, taskId),
    );
    if (currentTask.status === "open") return currentTask;
    const restored = await withWorkFeedback("taskRestore", (accessToken) =>
      updateTask(apiBaseUrl, accessToken, currentTask, {
        title: currentTask.title,
        notes: currentTask.notes ?? undefined,
        assigneeName: currentTask.assigneeName ?? undefined,
        status: "open",
        priority: currentTask.priority,
        dueAt: currentTask.dueAt ?? undefined,
        parentTaskId: currentTask.parentTaskId,
      }),
    );
    applyRestoredTask(currentTask, restored);
    return restored;
  }

  async function restoreTaskFromAssistant(
    task: Pick<Task, "id" | "projectId">,
  ): Promise<Task> {
    setHomeError(undefined);
    try {
      return await restoreTaskRecord(task.id);
    } catch (error) {
      setHomeError(copy.messages.taskRestoreNotice);
      void loadHomeSnapshot();
      void loadPlanningSnapshot();
      throw error;
    }
  }

  async function restorePlanningTask(task: Task): Promise<void> {
    if (!tokens) return;
    setPlanningError(undefined);
    try {
      await restoreTaskRecord(task.id);
    } catch {
      setPlanningError(copy.messages.taskRestoreNotice);
      void loadPlanningSnapshot();
      if (selectedProjectId) void loadProjectTasks(selectedProjectId);
    }
  }

  async function createPlanningTask(input: {
    title: string;
    notes?: string;
    priority: number;
    dueAt?: string;
  }): Promise<void> {
    setPlanningError(undefined);
    try {
      const created = await withWorkFeedback("taskCreate", (accessToken) =>
        createTask(apiBaseUrl, accessToken, input),
      );
      exposeRegisteredHomeTask(created);
      setHighlightedScheduleId(undefined);
      setHighlightedPlanningTaskId(created.id);
      setPlanningSnapshot((current) =>
        current
          ? {
              ...current,
              tasks: [
                created,
                ...current.tasks.filter((item) => item.id !== created.id),
              ],
            }
          : current,
      );
      void Promise.all([loadHomeSnapshot(), loadPlanningSnapshot()]);
    } catch (error) {
      setPlanningError(copy.messages.taskCreateNotice);
      throw error;
    }
  }

  async function createPlanningSchedule(input: {
    title: string;
    notes?: string;
    startsAt: string;
    endsAt: string;
    projectId?: string | null;
    taskId?: string | null;
  }): Promise<void> {
    setPlanningError(undefined);
    const clientMutationId = createUuidV7();
    try {
      const created = await withWorkFeedback("scheduleCreate", (accessToken) =>
        createScheduleEntry(apiBaseUrl, accessToken, {
          ...input,
          clientMutationId,
        }),
      );
      setHighlightedPlanningTaskId(undefined);
      setHighlightedScheduleId(created.id);
      setPlanningSnapshot((current) =>
        current
          ? {
              ...current,
              schedule: [
                ...current.schedule.filter((item) => item.id !== created.id),
                created,
              ].sort(
                (left, right) =>
                  new Date(left.startsAt).getTime() -
                  new Date(right.startsAt).getTime(),
              ),
            }
          : current,
      );
      void Promise.all([
        loadHomeSnapshot(),
        loadPlanningSnapshot(created.startsAt),
      ]);
    } catch (error) {
      setPlanningError(copy.messages.scheduleCreateNotice);
      throw error;
    }
  }

  async function savePlanningTask(
    task: Task,
    input: {
      title: string;
      notes?: string;
      assigneeName?: string;
      workKind?: Task["workKind"];
      status: Task["status"];
      workflowState?: Task["workflowState"];
      waitingReason?: string | null;
      priority: number;
      dueAt?: string;
    },
  ): Promise<void> {
    setPlanningError(undefined);
    const updated = await withWorkFeedback("taskSave", async (accessToken) => {
      try {
        return await updateTask(apiBaseUrl, accessToken, task, input);
      } catch (error) {
        if (
          !(error instanceof PlanningRequestError) ||
          error.code !== "conflict"
        ) {
          throw error;
        }
        const latestTasks = task.projectId
          ? [await fetchTask(apiBaseUrl, accessToken, task.id)]
          : (
              await fetchPlanning(
                apiBaseUrl,
                accessToken,
                planningRange.from,
                planningRange.to,
              )
            ).tasks;
        const latest = latestTasks.find((item) => item.id === task.id);
        if (!latest) throw error;
        return updateTask(apiBaseUrl, accessToken, latest, input);
      }
    });
    setPlanningSnapshot((current) =>
      current
        ? {
            ...current,
            tasks: current.tasks.map((item) =>
              item.id === updated.id ? updated : item,
            ),
          }
        : current,
    );
    setProjectTasks((current) =>
      updated.status === "open"
        ? current.map((item) => (item.id === updated.id ? updated : item))
        : current.filter((item) => item.id !== updated.id),
    );
    if (task.projectId) setCompletedHistoryRevision((current) => current + 1);
    void Promise.all([
      loadHomeSnapshot(),
      loadPlanningSnapshot(),
      loadGoals(),
      task.projectId && task.projectId === selectedProjectId
        ? loadProjectTasks(task.projectId)
        : Promise.resolve(undefined),
    ]);
  }

  async function deletePlanningTask(task: Task): Promise<void> {
    setPlanningError(undefined);
    try {
      await withWorkFeedback("taskDelete", (accessToken) =>
        deleteTask(apiBaseUrl, accessToken, task),
      );
      releaseRegisteredHomeTask(task.id);
      await cancelLocalReminder("task", task.id).catch(() => false);
      setHomeSnapshot((current) =>
        current
          ? {
              ...current,
              tasks: current.tasks.filter((item) => item.id !== task.id),
            }
          : current,
      );
      setPlanningSnapshot((current) =>
        current
          ? {
              ...current,
              tasks: current.tasks.filter((item) => item.id !== task.id),
              completedTasks: current.completedTasks.filter(
                (item) => item.id !== task.id,
              ),
            }
          : current,
      );
      setProjectTasks((current) =>
        current.filter((item) => item.id !== task.id),
      );
      if (task.projectId && task.status === "open") {
        setProjects((current) =>
          current.map((project) =>
            project.id === task.projectId
              ? {
                  ...project,
                  openTaskCount: Math.max(0, project.openTaskCount - 1),
                }
              : project,
          ),
        );
      }
      void Promise.all([
        loadHomeSnapshot(),
        loadPlanningSnapshot(),
        loadGoals(),
        task.projectId && task.projectId === selectedProjectId
          ? loadProjectTasks(task.projectId)
          : Promise.resolve(undefined),
      ]);
    } catch (error) {
      setPlanningError(copy.messages.taskDeleteNotice);
      throw error;
    }
  }

  async function savePlanningSchedule(
    entry: ScheduleEntry,
    input: {
      title: string;
      notes?: string;
      startsAt: string;
      endsAt: string;
      linkage?: {
        projectId: string | null;
        taskId: string | null;
      };
    },
  ): Promise<void> {
    if (!entry.editable) throw new Error("schedule is read only");
    setPlanningError(undefined);
    const updated = await withWorkFeedback("scheduleSave", (accessToken) =>
      updateScheduleEntry(apiBaseUrl, accessToken, entry, input),
    );
    setPlanningSnapshot((current) =>
      current
        ? {
            ...current,
            schedule: current.schedule.map((item) =>
              item.id === updated.id ? updated : item,
            ),
          }
        : current,
    );
    void Promise.all([
      loadHomeSnapshot(),
      loadPlanningSnapshot(updated.startsAt),
    ]);
  }

  async function deletePlanningSchedule(entry: ScheduleEntry): Promise<void> {
    if (!entry.editable) throw new Error("schedule is read only");
    setPlanningError(undefined);
    await withWorkFeedback("scheduleDelete", (accessToken) =>
      deleteScheduleEntry(apiBaseUrl, accessToken, entry),
    );
    await cancelLocalReminder("schedule", entry.id).catch(() => false);
    setPlanningSnapshot((current) =>
      current
        ? {
            ...current,
            schedule: current.schedule.filter((item) => item.id !== entry.id),
          }
        : current,
    );
    void Promise.all([loadHomeSnapshot(), loadPlanningSnapshot()]);
  }

  function selectWorkspace(workspaceId: string) {
    if (workspaceId === selectedWorkspaceId) return;
    projectDirectoryRequestGateRef.current.invalidate();
    setProjectDirectoryLoading(true);
    setHighlightedProjectTaskId(undefined);
    setHighlightedProjectInflowId(undefined);
    setSelectedWorkspaceId(workspaceId);
    setSelectedProjectId(undefined);
    setProjects([]);
    setWeeklyReport(undefined);
    setWeeklyReportHistory([]);
    setProjectTasks([]);
    setProjectReports([]);
  }

  function selectProject(projectId: string) {
    projectTasksRequestGateRef.current.invalidate();
    projectReportsRequestGateRef.current.invalidate();
    projectWebhooksRequestGateRef.current.invalidate();
    setHighlightedProjectTaskId(undefined);
    setHighlightedProjectInflowId(undefined);
    setSelectedProjectId(projectId);
  }

  async function openProjectFromAssistant(
    project: Pick<Project, "id" | "workspaceId">,
  ): Promise<void> {
    const loaded = await loadProjectsForWorkspace(
      project.workspaceId,
      project.id,
      true,
    );
    if (!loaded) throw new Error("project destination unavailable");
    if (!(await loadProjectTasks(project.id))) {
      throw new Error("project destination unavailable");
    }
    setHighlightedProjectTaskId(undefined);
    setHighlightedProjectInflowId(undefined);
    setSelectedWorkspaceId(project.workspaceId);
    setSelectedProjectId(project.id);
    navigate("projects", { projectDataReady: true });
  }

  async function openTaskFromAssistant(
    task: Pick<Task, "id" | "projectId">,
  ): Promise<void> {
    if (!task.projectId) {
      const snapshot = await loadHomeSnapshot();
      if (!snapshot?.tasks.some((item) => item.id === task.id)) {
        throw new Error("task destination unavailable");
      }
      return;
    }
    const currentProject = projects.find(
      (project) => project.id === task.projectId,
    );
    if (currentProject) {
      const loaded = await loadProjectsForWorkspace(
        currentProject.workspaceId,
        currentProject.id,
      );
      if (!loaded) throw new Error("task destination unavailable");
      const tasks = await loadProjectTasks(currentProject.id);
      const target = await availableProjectTask(tasks, task);
      if (!target) {
        throw new Error("task destination unavailable");
      }
      setHighlightedProjectTaskId(target);
      setHighlightedProjectInflowId(undefined);
      setSelectedProjectId(currentProject.id);
      navigate("projects", { projectDataReady: true });
      return;
    }

    for (const workspace of workspaces) {
      try {
        const workspaceProjects = await withAuthenticatedSession(
          (accessToken) => fetchProjects(apiBaseUrl, accessToken, workspace.id),
        );
        const project = workspaceProjects.find(
          (item) => item.id === task.projectId,
        );
        if (!project) continue;
        const tasks = await loadProjectTasks(project.id);
        const target = await availableProjectTask(tasks, task);
        if (!target) continue;
        setProjects(workspaceProjects);
        setSelectedWorkspaceId(workspace.id);
        setSelectedProjectId(project.id);
        setHighlightedProjectTaskId(target);
        setHighlightedProjectInflowId(undefined);
        navigate("projects", { projectDataReady: true });
        return;
      } catch {
        // Keep searching the remaining personal workspaces.
      }
    }

    setHomeError(copy.home.taskDestinationNotice);
    throw new Error("task destination unavailable");
  }

  async function availableProjectTask(
    opened: readonly Task[] | undefined,
    target: Pick<Task, "id" | "projectId">,
  ): Promise<Task | undefined> {
    if (!opened) return undefined;
    const open = opened.find((item) => item.id === target.id);
    if (open) return open;
    const task = await loadTaskFromAssistant(target).catch(() => undefined);
    return task?.projectId === target.projectId && task?.status === "completed"
      ? task
      : undefined;
  }

  async function openScheduleFromAssistant(
    entry: Pick<ScheduleEntry, "id" | "startsAt">,
  ): Promise<void> {
    const snapshot = await loadPlanningSnapshot(entry.startsAt);
    if (!snapshot?.schedule.some((item) => item.id === entry.id)) {
      setHomeError(copy.home.scheduleDestinationNotice);
      setPlanningError(copy.home.scheduleDestinationNotice);
      return;
    }
    setHighlightedPlanningTaskId(undefined);
    setHighlightedScheduleId(entry.id);
    navigate("calendar", { calendarDataReady: true });
  }

  async function openPlanningTask(task: Task): Promise<void> {
    const snapshot = await loadPlanningSnapshot();
    if (!snapshot?.tasks.some((item) => item.id === task.id)) {
      setHomeError(copy.home.taskDestinationNotice);
      setPlanningError(copy.home.taskDestinationNotice);
      return;
    }
    setHighlightedScheduleId(undefined);
    setHighlightedPlanningTaskId(task.id);
    navigate("calendar", { calendarDataReady: true });
  }

  async function createWorkspaceProject(input: {
    title: string;
    objective?: string;
    managementMode: Project["managementMode"];
    reportingEnabled: boolean;
    staleThresholdDays: number;
    riskLevel: number;
    nextAction?: string;
    dueAt?: string;
  }): Promise<void> {
    if (!selectedWorkspaceId) throw new Error("workspace unavailable");
    setProjectsSaving(true);
    setProjectsError(undefined);
    try {
      const project = await withWorkFeedback("projectCreate", (accessToken) =>
        createProject(apiBaseUrl, accessToken, {
          workspaceId: selectedWorkspaceId,
          ...input,
        }),
      );
      await loadProjectsForWorkspace(selectedWorkspaceId, project.id);
    } catch (error) {
      setProjectsError(copy.messages.projectSaveNotice);
      throw error;
    } finally {
      setProjectsSaving(false);
    }
  }

  async function createWorkspaceGoal(input: {
    title: string;
    desiredOutcome: string;
    projectId?: string;
    targetAt?: string;
  }): Promise<void> {
    if (!selectedWorkspaceId) throw new Error("workspace unavailable");
    setGoalsSaving(true);
    setGoalsError(undefined);
    try {
      const goal = await withWorkFeedback("goalCreate", (accessToken) =>
        createGoal(apiBaseUrl, accessToken, {
          workspaceId: selectedWorkspaceId,
          ...input,
        }),
      );
      setGoals((current) => [goal, ...current]);
      void loadHomeSnapshot();
    } catch (error) {
      setGoalsError(copy.goals.saveProblem);
      throw error;
    } finally {
      setGoalsSaving(false);
    }
  }

  async function updateWorkspaceGoal(
    goal: Goal,
    input: {
      title: string;
      desiredOutcome: string;
      status: Goal["status"];
      projectId?: string;
      targetAt?: string;
    },
  ): Promise<void> {
    setGoalsSaving(true);
    setGoalsError(undefined);
    try {
      const updated = await withWorkFeedback("goalSave", (accessToken) =>
        updateGoal(apiBaseUrl, accessToken, goal, {
          workspaceId: goal.workspaceId ?? selectedWorkspaceId,
          ...input,
        }),
      );
      setGoals((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      void loadHomeSnapshot();
    } catch (error) {
      setGoalsError(copy.goals.saveProblem);
      void loadGoals();
      throw error;
    } finally {
      setGoalsSaving(false);
    }
  }

  async function updateWorkspaceProject(
    project: Project,
    input: {
      title: string;
      objective?: string;
      status: Project["status"];
      managementMode: Project["managementMode"];
      reportingEnabled: boolean;
      staleThresholdDays: number;
      riskLevel: number;
      nextAction?: string;
      dueAt?: string;
    },
  ): Promise<void> {
    setProjectsSaving(true);
    setProjectsError(undefined);
    try {
      const updated = await withWorkFeedback("projectSave", (accessToken) =>
        updateProject(apiBaseUrl, accessToken, project, input),
      );
      setProjects((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      if (selectedWorkspaceId) void loadWeeklyReport(selectedWorkspaceId);
      void loadGoals();
    } catch (error) {
      setProjectsError(copy.projects.projectUpdateNotice);
      if (selectedWorkspaceId) {
        void loadProjectsForWorkspace(selectedWorkspaceId, project.id);
      }
      throw error;
    } finally {
      setProjectsSaving(false);
    }
  }

  async function deleteWorkspaceProject(project: Project): Promise<void> {
    setProjectsSaving(true);
    setProjectsError(undefined);
    try {
      await withWorkFeedback("projectDelete", (accessToken) =>
        deleteProject(apiBaseUrl, accessToken, project),
      );
      setProjects((current) =>
        current.filter((item) => item.id !== project.id),
      );
      setSelectedProjectId(undefined);
      setHighlightedProjectTaskId(undefined);
      setHighlightedProjectInflowId(undefined);
      setProjectTasks([]);
      setProjectWebhooks([]);
      setWebhookDeliveries([]);
      await Promise.all([
        selectedWorkspaceId
          ? loadProjectsForWorkspace(selectedWorkspaceId)
          : Promise.resolve(false),
        loadHomeSnapshot(),
        loadPlanningSnapshot(),
        loadGoals(),
      ]);
    } catch (error) {
      setProjectsError(copy.projects.projectDeleteNotice);
      if (selectedWorkspaceId) {
        void loadProjectsForWorkspace(selectedWorkspaceId, project.id);
      }
      throw error;
    } finally {
      setProjectsSaving(false);
    }
  }

  async function createProjectTask(input: {
    title: string;
    parentTaskId?: string;
    workKind?: Task["workKind"];
  }): Promise<Task> {
    if (!selectedProjectId) throw new Error("project unavailable");
    setProjectsSaving(true);
    setProjectsError(undefined);
    try {
      const task = await withWorkFeedback("taskCreate", (accessToken) =>
        createTask(apiBaseUrl, accessToken, {
          title: input.title,
          priority: 1,
          projectId: selectedProjectId,
          parentTaskId: input.parentTaskId,
          workKind: input.workKind,
        }),
      );
      exposeRegisteredHomeTask(task);
      setProjectTasks((current) => [...current, task]);
      setProjects((current) =>
        current.map((project) =>
          project.id === selectedProjectId
            ? { ...project, openTaskCount: project.openTaskCount + 1 }
            : project,
        ),
      );
      await Promise.all([
        selectedWorkspaceId
          ? loadProjectsForWorkspace(selectedWorkspaceId, selectedProjectId)
          : Promise.resolve(false),
        loadHomeSnapshot(),
        loadGoals(),
      ]);
      return task;
    } catch (error) {
      setProjectsError(copy.messages.projectTaskSaveNotice);
      throw error;
    } finally {
      setProjectsSaving(false);
    }
  }

  async function completeProjectTask(task: Task): Promise<void> {
    if (!tokens) return;
    setProjectsSaving(true);
    setProjectsError(undefined);
    try {
      const completed = await requestCompletion(task);
      if (completed.status !== "completed") return;
      await cancelLocalReminder("task", task.id).catch(() => false);
      setProjectTasks((current) =>
        current.filter((item) => item.id !== completed.id),
      );
      setPlanningSnapshot((current) =>
        current
          ? {
              ...current,
              tasks: current.tasks.filter((item) => item.id !== completed.id),
              completedTasks: [
                completed,
                ...current.completedTasks.filter(
                  (item) => item.id !== completed.id,
                ),
              ],
            }
          : current,
      );
      if (task.projectId) {
        setProjects((current) =>
          current.map((project) =>
            project.id === task.projectId
              ? {
                  ...project,
                  openTaskCount: Math.max(0, project.openTaskCount - 1),
                }
              : project,
          ),
        );
      }
      await Promise.all([
        selectedWorkspaceId
          ? loadProjectsForWorkspace(selectedWorkspaceId, selectedProjectId)
          : Promise.resolve(false),
        loadHomeSnapshot(),
        loadGoals(),
      ]);
    } catch {
      setProjectsError(copy.messages.taskCompletionNotice);
      if (selectedProjectId) void loadProjectTasks(selectedProjectId);
    } finally {
      setProjectsSaving(false);
    }
  }

  async function updateProjectTask(
    task: Task,
    input: {
      title: string;
      notes?: string;
      assigneeName?: string;
      workKind?: Task["workKind"];
      status: Task["status"];
      workflowState?: Task["workflowState"];
      waitingReason?: string | null;
      priority: number;
      dueAt?: string;
      parentTaskId?: string | null;
    },
  ): Promise<void> {
    setProjectsSaving(true);
    setProjectsError(undefined);
    try {
      const updated = await withWorkFeedback(
        "taskSave",
        async (accessToken) => {
          try {
            return await updateTask(apiBaseUrl, accessToken, task, input);
          } catch (error) {
            if (
              !(error instanceof PlanningRequestError) ||
              error.code !== "conflict" ||
              !task.projectId
            ) {
              throw error;
            }
            const latest = await fetchTask(apiBaseUrl, accessToken, task.id);
            if (
              latest.projectId !== task.projectId ||
              latest.status === "cancelled"
            )
              throw error;
            return updateTask(apiBaseUrl, accessToken, latest, input);
          }
        },
      );
      setProjectTasks((current) => {
        if (updated.status !== "open")
          return current.filter((item) => item.id !== updated.id);
        if (current.some((item) => item.id === updated.id))
          return current.map((item) =>
            item.id === updated.id ? updated : item,
          );
        return updated.projectId === selectedProjectIdRef.current
          ? [updated, ...current]
          : current;
      });
      const openDelta =
        Number(updated.status === "open") - Number(task.status === "open");
      if (openDelta && task.projectId) {
        setProjects((current) =>
          current.map((project) =>
            project.id === task.projectId
              ? {
                  ...project,
                  openTaskCount: Math.max(0, project.openTaskCount + openDelta),
                }
              : project,
          ),
        );
      }
      await Promise.all([
        selectedWorkspaceId
          ? loadProjectsForWorkspace(selectedWorkspaceId, selectedProjectId)
          : Promise.resolve(false),
        loadHomeSnapshot(),
        loadPlanningSnapshot(),
        loadGoals(),
      ]);
    } catch {
      setProjectsError(copy.messages.projectTaskSaveNotice);
      if (selectedProjectId) void loadProjectTasks(selectedProjectId);
      throw new Error("task update failed");
    } finally {
      setProjectsSaving(false);
    }
  }

  async function deleteProjectTask(task: Task): Promise<void> {
    setProjectsSaving(true);
    setProjectsError(undefined);
    try {
      await withWorkFeedback("taskDelete", (accessToken) =>
        deleteTask(apiBaseUrl, accessToken, task),
      );
      releaseRegisteredHomeTask(task.id);
      await cancelLocalReminder("task", task.id).catch(() => false);
      setProjectTasks((current) =>
        current.filter((item) => item.id !== task.id),
      );
      setPlanningSnapshot((current) =>
        current
          ? {
              ...current,
              tasks: current.tasks.filter((item) => item.id !== task.id),
              completedTasks: current.completedTasks.filter(
                (item) => item.id !== task.id,
              ),
            }
          : current,
      );
      if (task.status === "open" && task.projectId) {
        setProjects((current) =>
          current.map((project) =>
            project.id === task.projectId
              ? {
                  ...project,
                  openTaskCount: Math.max(0, project.openTaskCount - 1),
                }
              : project,
          ),
        );
      }
      await Promise.all([
        selectedWorkspaceId
          ? loadProjectsForWorkspace(selectedWorkspaceId, selectedProjectId)
          : Promise.resolve(false),
        loadHomeSnapshot(),
        loadPlanningSnapshot(),
        loadGoals(),
      ]);
    } catch (error) {
      setProjectsError(copy.projects.taskRemoveNotice);
      if (selectedProjectId) void loadProjectTasks(selectedProjectId);
      throw error;
    } finally {
      setProjectsSaving(false);
    }
  }

  async function createWorkspaceWebhook(input: {
    provider: ManagedWebhookProvider;
    url: string;
    events: ProjectWebhookEvent[];
    mentionDirectory: WebhookMentionDirectory;
  }): Promise<void> {
    if (!selectedProjectId) throw new Error("project unavailable");
    setProjectsSaving(true);
    setProjectsError(undefined);
    try {
      const webhook = await withAuthenticatedSession((accessToken) =>
        createProjectWebhook(apiBaseUrl, accessToken, selectedProjectId, input),
      );
      setProjectWebhooks((current) => [...current, webhook]);
    } catch (error) {
      setProjectsError(copy.projects.webhookSaveProblem);
      throw error;
    } finally {
      setProjectsSaving(false);
    }
  }

  async function updateWorkspaceWebhook(
    webhook: ProjectWebhook,
    input: {
      provider: ManagedWebhookProvider;
      destinationMode: WebhookDestinationMode;
      url?: string;
      events: ProjectWebhookEvent[];
      enabled: boolean;
      mentionDirectory: WebhookMentionDirectory;
    },
  ): Promise<void> {
    setProjectsSaving(true);
    setProjectsError(undefined);
    try {
      const updated = await withAuthenticatedSession((accessToken) =>
        updateProjectWebhook(apiBaseUrl, accessToken, webhook, input),
      );
      setProjectWebhooks((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
    } catch (error) {
      setProjectsError(copy.projects.webhookUpdateProblem);
      void loadProjectWebhooks(webhook.projectId);
      throw error;
    } finally {
      setProjectsSaving(false);
    }
  }

  async function testWorkspaceWebhook(webhook: ProjectWebhook): Promise<void> {
    setProjectsSaving(true);
    setProjectsError(undefined);
    try {
      await withAuthenticatedSession((accessToken) =>
        testProjectWebhook(apiBaseUrl, accessToken, webhook),
      );
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const snapshot = await loadProjectWebhooks(webhook.projectId);
        const latestTest = snapshot?.deliveries.find(
          (delivery) =>
            delivery.webhookId === webhook.id &&
            delivery.eventType === "webhook.test",
        );
        if (
          latestTest?.status === "delivered" ||
          latestTest?.status === "failed"
        ) {
          break;
        }
        if (attempt < 7) {
          await new Promise<void>((resolve) => {
            const timeoutId = window.setTimeout(() => {
              window.clearTimeout(timeoutId);
              resolve();
            }, 400);
          });
        }
      }
    } catch (error) {
      setProjectsError(copy.projects.webhookTestProblem);
      throw error;
    } finally {
      setProjectsSaving(false);
    }
  }

  async function deleteWorkspaceWebhook(
    webhook: ProjectWebhook,
  ): Promise<void> {
    setProjectsSaving(true);
    setProjectsError(undefined);
    try {
      await withAuthenticatedSession((accessToken) =>
        deleteProjectWebhook(apiBaseUrl, accessToken, webhook),
      );
      setProjectWebhooks((current) =>
        current.filter((item) => item.id !== webhook.id),
      );
    } catch (error) {
      setProjectsError(copy.projects.webhookDeleteProblem);
      throw error;
    } finally {
      setProjectsSaving(false);
    }
  }

  async function reloadWorkspaceItsm(): Promise<void> {
    if (!selectedProjectId) return;
    await loadProjectItsmConnection(selectedProjectId);
  }

  async function connectWorkspaceItsm(): Promise<void> {
    if (!selectedProjectId) throw new Error("project unavailable");
    const requestGeneration = projectItsmRequestGateRef.current.begin();
    setItsmSaving(true);
    setItsmError(undefined);
    try {
      const connection = await withAuthenticatedSession((accessToken) =>
        connectProjectItsm(apiBaseUrl, accessToken, selectedProjectId),
      );
      if (projectItsmRequestGateRef.current.isCurrent(requestGeneration)) {
        setProjectItsmConnection({ available: true, item: connection });
      }
    } catch (error) {
      if (projectItsmRequestGateRef.current.isCurrent(requestGeneration)) {
        setItsmError(copy.projects.itsmConnectProblem);
      }
      throw error;
    } finally {
      if (projectItsmRequestGateRef.current.isCurrent(requestGeneration)) {
        setItsmSaving(false);
      }
    }
  }

  async function disconnectWorkspaceItsm(
    connection: ProjectItsmConnection,
  ): Promise<void> {
    const requestGeneration = projectItsmRequestGateRef.current.begin();
    setItsmSaving(true);
    setItsmError(undefined);
    try {
      await withAuthenticatedSession((accessToken) =>
        disconnectProjectItsm(apiBaseUrl, accessToken, connection),
      );
      if (projectItsmRequestGateRef.current.isCurrent(requestGeneration)) {
        setProjectItsmConnection((current) => ({
          available: current?.available ?? true,
          item: null,
        }));
      }
    } catch (error) {
      if (projectItsmRequestGateRef.current.isCurrent(requestGeneration)) {
        setItsmError(copy.projects.itsmDisconnectProblem);
        setItsmSaving(false);
        void loadProjectItsmConnection(connection.projectId);
      }
      throw error;
    } finally {
      if (projectItsmRequestGateRef.current.isCurrent(requestGeneration)) {
        setItsmSaving(false);
      }
    }
  }

  async function confirmWorkspaceItsm(
    connection: ProjectItsmConnection,
  ): Promise<void> {
    const requestGeneration = projectItsmRequestGateRef.current.begin();
    setItsmSaving(true);
    setItsmError(undefined);
    try {
      const confirmed = await withAuthenticatedSession((accessToken) =>
        confirmProjectItsm(apiBaseUrl, accessToken, connection),
      );
      if (
        projectItsmRequestGateRef.current.isCurrent(requestGeneration) &&
        connection.projectId === selectedProjectId
      ) {
        setProjectItsmConnection({ available: true, item: confirmed });
      }
    } catch (error) {
      if (projectItsmRequestGateRef.current.isCurrent(requestGeneration)) {
        setItsmSaving(false);
        if (connection.projectId === selectedProjectId) {
          setItsmError(copy.projects.itsmConfirmProblem);
          void loadProjectItsmConnection(connection.projectId);
        }
      }
      throw error;
    } finally {
      if (projectItsmRequestGateRef.current.isCurrent(requestGeneration)) {
        setItsmSaving(false);
      }
    }
  }

  async function confirmDecisionItsm(
    candidate: ProjectItsmDecisionCandidate,
  ): Promise<void> {
    let confirmed: ProjectItsmConnection;
    try {
      confirmed = await withAuthenticatedSession((accessToken) =>
        confirmProjectItsm(apiBaseUrl, accessToken, candidate.connection),
      );
    } catch (error) {
      await loadDecisionInbox();
      throw error;
    }
    decisionInboxRequestGateRef.current.invalidate();
    setDecisionsLoading(false);
    if (candidate.connection.projectId === selectedProjectId) {
      setProjectItsmConnection({ available: true, item: confirmed });
    }
    setDecisionItsmCandidates((current) =>
      current.filter((item) => item.connection.id !== candidate.connection.id),
    );
  }

  async function createWorkspaceGoogleChatSource(input: {
    accountId: string;
    spaceName: string;
    displayName: string;
    acknowledgeWithReaction: boolean;
    importHistory: boolean;
    purpose?: ChatSourcePurpose;
  }): Promise<void> {
    if (!selectedProjectId) throw new Error("project unavailable");
    setInflowSaving(true);
    setInflowError(undefined);
    try {
      const source = await withAuthenticatedSession((accessToken) =>
        createProjectGoogleChatSource(
          apiBaseUrl,
          accessToken,
          selectedProjectId,
          input,
        ),
      );
      setProjectGoogleChatSources((current) => [...current, source]);
      await syncWorkspaceGoogleChatSource(source);
    } catch (error) {
      setInflowError(copy.projects.inflowSourceProblem);
      throw error;
    } finally {
      setInflowSaving(false);
    }
  }

  async function deleteWorkspaceGoogleChatSource(
    source: ProjectGoogleChatSource,
  ): Promise<void> {
    setInflowSaving(true);
    setInflowError(undefined);
    try {
      await withAuthenticatedSession((accessToken) =>
        deleteProjectGoogleChatSource(apiBaseUrl, accessToken, source),
      );
      setProjectGoogleChatSources((current) =>
        current.filter((item) => item.id !== source.id),
      );
      setProjectInflowItems((current) =>
        current.filter((item) => item.sourceId !== source.id),
      );
    } catch (error) {
      setInflowError(copy.projects.inflowSourceProblem);
      throw error;
    } finally {
      setInflowSaving(false);
    }
  }

  async function updateWorkspaceChatPurpose(
    source: ProjectGoogleChatSource,
    purpose: ChatSourcePurpose,
  ): Promise<void> {
    setInflowSaving(true);
    setInflowError(undefined);
    try {
      const updated = await withAuthenticatedSession((access) =>
        updateChatSourcePurpose(apiBaseUrl, access, source, purpose),
      );
      if (source.projectId === selectedProjectIdRef.current)
        setProjectGoogleChatSources((current) =>
          current.map((item) => (item.id === source.id ? updated : item)),
        );
    } catch (error) {
      if (source.projectId === selectedProjectIdRef.current)
        setInflowError(chatRoutingCopy.purposeError);
      const latest = await withAuthenticatedSession((access) =>
        fetchProjectGoogleChatSources(apiBaseUrl, access, source.projectId),
      ).catch(() => undefined);
      if (latest && source.projectId === selectedProjectIdRef.current)
        setProjectGoogleChatSources(latest);
      throw error;
    } finally {
      setInflowSaving(false);
    }
  }

  async function syncWorkspaceGoogleChatSource(
    source: ProjectGoogleChatSource,
  ): Promise<void> {
    if (source.projectId === selectedProjectIdRef.current) {
      setInflowLoading(true);
      setInflowError(undefined);
    }
    try {
      await withAuthenticatedSession((accessToken) =>
        syncProjectGoogleChatSource(apiBaseUrl, accessToken, source),
      );
      await loadProjectInflow(source.projectId);
    } catch (error) {
      if (source.projectId === selectedProjectIdRef.current) {
        setInflowError(googleChatSyncProblem(error));
        setInflowLoading(false);
      }
      await loadGoogleChatAccounts();
      throw error;
    }
  }

  async function promoteWorkspaceInflow(
    item: ProjectInflowItem,
    input: PromoteInflowInput,
  ): Promise<void> {
    const origin =
      destination === "home" || destination === "projects"
        ? destination
        : undefined;
    const holdMs = approvalHoldMs();
    if (origin) clearWorkFeedback();
    const receiptKey = origin
      ? assignment.start(
          origin,
          item,
          input.title,
          input.assigneeName?.trim() ? "assignment" : "registration",
          document.activeElement?.matches(
            origin === "projects"
              ? "dialog.inflow-promotion-dialog form :focus-visible"
              : ".home-inflow-review__detail form :focus-visible",
          ),
          holdMs,
          input.assigneeName?.trim() || undefined,
        )
      : undefined;
    // Nothing is written while the approval waits on screen; "되돌리기" ends it here.
    if (receiptKey !== undefined && holdMs > 0) {
      const proceed = await approvalHolds.hold(receiptKey);
      if (!proceed) {
        assignment.close(receiptKey);
        setDeliveryNotice({
          message: assignmentReceiptCopy.undone,
          failed: false,
        });
        throw new ApprovalUndone();
      }
      assignment.release(receiptKey);
    }
    let registered = false;
    setInflowSaving(true);
    setInflowError(undefined);
    try {
      const updated = await withAuthenticatedSession((accessToken) =>
        decideProjectInflow(apiBaseUrl, accessToken, item, {
          decision: "promote",
          ...input,
        }),
      );
      registered = Boolean(updated.promotedTaskId);
      if (
        updated.registeredTask &&
        updated.registeredTask.id === updated.promotedTaskId
      )
        exposeRegisteredHomeTask(updated.registeredTask);
      if (receiptKey !== undefined) assignment.finish(receiptKey, updated);
      if (updated.promotedTaskId) {
        ticketPromptSession.rememberPromotion(updated.promotedTaskId, item);
      }
      setDeliveryWatchStarted(Date.now());
      const reflectionFailed = showInflowDeliveryFailure(
        updated,
        receiptKey === undefined,
      );
      if (
        !reflectionFailed &&
        destination === "home" &&
        receiptKey === undefined
      )
        setDeliveryNotice({
          message: copy.projects.inflowRegistrationSaved,
          failed: false,
        });
      homeRequestGateRef.current.invalidate();
      if (selectedProjectIdRef.current === item.projectId)
        projectInflowRequestGateRef.current.invalidate();
      setProjectInflowItems((current) =>
        current.filter(
          (currentItem) =>
            inflowConversationKey(currentItem) !== inflowConversationKey(item),
        ),
      );
      setDecisionInflowItems((current) =>
        current.filter(
          (currentItem) =>
            inflowConversationKey(currentItem) !== inflowConversationKey(item),
        ),
      );
      setHomeSnapshot((current) =>
        current
          ? {
              ...current,
              inflow: current.inflow.filter(
                (currentItem) =>
                  inflowConversationKey(currentItem) !==
                  inflowConversationKey(item),
              ),
              recentInflow: reflectionFailed
                ? [
                    updated,
                    ...current.recentInflow.filter(
                      (entry) =>
                        inflowConversationKey(entry) !==
                        inflowConversationKey(updated),
                    ),
                  ]
                : current.recentInflow,
            }
          : current,
      );
      await loadHomeSnapshot({ background: true });
      if (selectedProjectIdRef.current === item.projectId) {
        await Promise.all([
          loadProjectTasks(item.projectId),
          loadProjectInflow(item.projectId),
        ]);
      }
    } catch (error) {
      if (receiptKey !== undefined && !registered)
        assignment.finish(receiptKey);
      setInflowError(copy.projects.inflowDecisionProblem);
      await loadHomeSnapshot().catch(() => undefined);
      throw error;
    } finally {
      setInflowSaving(false);
    }
  }

  async function dismissWorkspaceInflow(
    item: ProjectInflowItem,
    input?: { reason?: string; replyToSource?: boolean; markSeen?: boolean },
  ): Promise<void> {
    setInflowSaving(true);
    setInflowError(undefined);
    try {
      const updated = await withWorkFeedback(
        input?.markSeen ? "inflowSeen" : "inflowDismiss",
        (accessToken) =>
          decideProjectInflow(apiBaseUrl, accessToken, item, {
            ...(input?.markSeen
              ? { decision: "mark_seen" as const }
              : {
                  decision: "dismiss" as const,
                  reason: input?.reason,
                  replyToSource: input?.replyToSource ?? false,
                }),
          }),
      );
      let reflectionFailed = false;
      if (!input?.markSeen && input?.replyToSource) {
        setDeliveryWatchStarted(Date.now());
        reflectionFailed = showInflowDeliveryFailure(updated);
      }
      homeRequestGateRef.current.invalidate();
      if (selectedProjectIdRef.current === item.projectId)
        projectInflowRequestGateRef.current.invalidate();
      const reconcile = (items: ProjectInflowItem[]) =>
        items.flatMap((currentItem) =>
          inflowConversationKey(currentItem) !== inflowConversationKey(item)
            ? [currentItem]
            : input?.markSeen
              ? [{ ...currentItem, reviewed: true, version: updated.version }]
              : [],
        );
      setProjectInflowItems(reconcile);
      setDecisionInflowItems(reconcile);
      setHomeSnapshot((current) =>
        current
          ? {
              ...current,
              inflow: reconcile(current.inflow),
              recentInflow: reflectionFailed
                ? [
                    updated,
                    ...current.recentInflow.filter(
                      (entry) =>
                        inflowConversationKey(entry) !==
                        inflowConversationKey(updated),
                    ),
                  ]
                : current.recentInflow,
            }
          : current,
      );
      await loadHomeSnapshot({ background: true });
      if (selectedProjectId === item.projectId) {
        await loadProjectInflow(item.projectId);
      }
    } catch (error) {
      setInflowError(copy.projects.inflowDecisionProblem);
      throw error;
    } finally {
      setInflowSaving(false);
    }
  }

  async function markWorkspaceInflowsSeen(items: readonly ProjectInflowItem[]) {
    setInflowSaving(true);
    setInflowError(undefined);
    try {
      const result = await runWorkFeedback(
        "inflowSeen",
        () =>
          markInflowSeenBatch(items, (item) =>
            withAuthenticatedSession((accessToken) =>
              decideProjectInflow(apiBaseUrl, accessToken, item, {
                decision: "mark_seen",
              }),
            ),
          ),
        (batch) => batch.updatedVersions.size > 0 && batch.failed.length === 0,
      );
      const projectId = selectedProjectIdRef.current;
      const refreshProject =
        projectId && items.some((item) => item.projectId === projectId);
      if (result.updatedVersions.size) {
        homeRequestGateRef.current.invalidate();
        if (refreshProject) projectInflowRequestGateRef.current.invalidate();
        const reconcile = (current: ProjectInflowItem[]) =>
          reconcileInflowSeenBatch(current, result.updatedVersions);
        setProjectInflowItems(reconcile);
        setDecisionInflowItems(reconcile);
        setHomeSnapshot((current) =>
          current ? { ...current, inflow: reconcile(current.inflow) } : current,
        );
      }
      void loadHomeSnapshot();
      if (refreshProject) void loadProjectInflow(projectId);
      return result;
    } finally {
      setInflowSaving(false);
    }
  }

  async function retryWorkspaceInflowCompletion(
    item: ProjectInflowItem,
  ): Promise<void> {
    setInflowSaving(true);
    setInflowError(undefined);
    try {
      const updated = await withAuthenticatedSession((accessToken) =>
        decideProjectInflow(apiBaseUrl, accessToken, item, {
          decision:
            item.status === "dismissed"
              ? "retry_dismissal_reply"
              : "retry_completion",
        }),
      );
      setHomeSnapshot((current) =>
        current
          ? {
              ...current,
              recentInflow: current.recentInflow.map((entry) =>
                inflowConversationKey(entry) === inflowConversationKey(item)
                  ? {
                      ...entry,
                      version: updated.version,
                      completionStatus: updated.completionStatus,
                      completionReactionCompleted:
                        updated.completionReactionCompleted,
                      completionReplyCompleted:
                        updated.completionReplyCompleted,
                      completionErrorCode: updated.completionErrorCode,
                      completionAttemptCount: updated.completionAttemptCount,
                      dismissalReplyStatus: updated.dismissalReplyStatus,
                    }
                  : entry,
              ),
            }
          : current,
      );
      await Promise.all([
        loadHomeSnapshot(),
        selectedProjectId === item.projectId
          ? loadProjectInflow(item.projectId)
          : Promise.resolve(),
      ]);
    } catch (error) {
      setInflowError(copy.projects.inflowDecisionProblem);
      throw error;
    } finally {
      setInflowSaving(false);
    }
  }

  async function retryWorkspaceInflowAnalysis(
    item: ProjectInflowItem,
  ): Promise<void> {
    setInflowSaving(true);
    setInflowError(undefined);
    try {
      await withAuthenticatedSession((accessToken) =>
        decideProjectInflow(apiBaseUrl, accessToken, item, {
          decision: "retry_analysis",
        }),
      );
      await Promise.all([
        loadHomeSnapshot(),
        selectedProjectId === item.projectId
          ? loadProjectInflow(item.projectId)
          : Promise.resolve(),
      ]);
    } catch (error) {
      setInflowError(copy.projects.inflowDecisionProblem);
      throw error;
    } finally {
      setInflowSaving(false);
    }
  }

  async function promoteGmailInflow(
    candidate: GmailInflowCandidate,
    input: PromoteGmailInflowInput,
  ): Promise<void> {
    if (gmailInflowSavingId) return;
    setGmailInflowSavingId(candidate.id);
    try {
      await withWorkFeedback("taskCreate", (accessToken) =>
        decideGmailInflow(apiBaseUrl, accessToken, candidate, {
          decision: "promote",
          ...input,
        }),
      );
      setGmailInflowItems((current) =>
        current.filter((item) => item.id !== candidate.id),
      );
      await Promise.all([loadHomeSnapshot(), loadPlanningSnapshot()]);
    } finally {
      setGmailInflowSavingId(undefined);
    }
  }

  async function dismissGmailInflow(
    candidate: GmailInflowCandidate,
  ): Promise<void> {
    if (gmailInflowSavingId) return;
    setGmailInflowSavingId(candidate.id);
    try {
      await withWorkFeedback("gmailDismiss", (accessToken) =>
        decideGmailInflow(apiBaseUrl, accessToken, candidate, {
          decision: "dismiss",
        }),
      );
      setGmailInflowItems((current) =>
        current.filter((item) => item.id !== candidate.id),
      );
    } finally {
      setGmailInflowSavingId(undefined);
    }
  }

  async function deferGmailInflow(
    candidate: GmailInflowCandidate,
    revisitAt: string,
  ): Promise<void> {
    if (gmailInflowSavingId) return;
    setGmailInflowSavingId(candidate.id);
    try {
      await withWorkFeedback("gmailDefer", (accessToken) =>
        decideGmailInflow(apiBaseUrl, accessToken, candidate, {
          decision: "defer",
          revisitAt,
        }),
      );
      setGmailInflowItems((current) =>
        current.filter((item) => item.id !== candidate.id),
      );
    } finally {
      setGmailInflowSavingId(undefined);
    }
  }

  async function retryGmailInflowAnalysis(
    candidate: GmailInflowCandidate,
  ): Promise<void> {
    if (gmailInflowSavingId) return;
    setGmailInflowSavingId(candidate.id);
    try {
      const updated = await withAuthenticatedSession((accessToken) =>
        decideGmailInflow(apiBaseUrl, accessToken, candidate, {
          decision: "retry_analysis",
        }),
      );
      setGmailInflowItems((current) =>
        updated.analysisStatus === "ready" ||
        updated.analysisStatus === "failed"
          ? current.map((item) => (item.id === updated.id ? updated : item))
          : current.filter((item) => item.id !== updated.id),
      );
    } finally {
      setGmailInflowSavingId(undefined);
    }
  }

  async function openNewAssistantRequest(): Promise<void> {
    await startChatConversation();
    navigate("chat");
  }

  async function handleVoiceTranscript(value: string): Promise<void> {
    await startChatConversation();
    setAssistantDraft({ id: createUuidV7(), text: value, autoSend: true });
    navigate("chat");
  }

  async function handleVoiceCommand(
    value: string,
  ): Promise<VoiceCommandOutcome> {
    if (!tokens) {
      return {
        kind: "failed",
        message: copy.voice.commandFailed,
      };
    }
    const clientMutationId = createUuidV7();
    try {
      const result = await withAuthenticatedSession((accessToken) =>
        processVoiceCommand(apiBaseUrl, accessToken, value, clientMutationId),
      );
      if (result.kind === "schedule_listed" || result.kind === "tasks_listed") {
        return {
          kind: "query",
          message: result.message,
          destination: result.destination === "calendar" ? "calendar" : "home",
          items: result.items,
        };
      }
      if (
        result.kind === "schedule_created" ||
        result.kind === "task_created"
      ) {
        await Promise.all([loadHomeSnapshot(), loadPlanningSnapshot()]);
        return {
          kind: "handled",
          message: result.message,
          destination: result.destination === "calendar" ? "calendar" : "home",
          items: result.items,
        };
      }
      if (result.kind === "needs_details") {
        return { kind: "needs-details", message: result.message };
      }
      return { kind: "conversation", message: result.message };
    } catch {
      return {
        kind: "failed",
        message: copy.voice.commandFailed,
      };
    }
  }

  async function beginAgentAuthentication(): Promise<void> {
    if (!tokens || authenticationRequesting) return;
    setAuthenticationRequesting(true);
    openedAuthenticationUrl.current = undefined;
    setConversationError(undefined);
    try {
      setAgentAuthentication(
        await withAuthenticatedSession((accessToken) =>
          requestAgentAuthentication(apiBaseUrl, accessToken),
        ),
      );
    } catch {
      setConversationError(copy.messages.authenticationStartNotice);
    } finally {
      setAuthenticationRequesting(false);
    }
  }

  async function sendConversationRequest(
    text: string,
    clientMessageId: string,
    options: ConversationSendOptions = {},
  ): Promise<boolean> {
    if (!tokens || agentAuthentication?.state !== "ready") {
      setConversationError(copy.messages.authenticationRequired);
      return false;
    }
    const entry = homeChatEntryGenerationRef.current;
    let conversationId = conversationIdForRequest(
      selectedConversationId,
      options,
    );
    setConversationError(undefined);
    try {
      if (!conversationId) {
        // Keep the same conversation and message IDs if the first send needs a retry.
        const pending =
          pendingFirstConversation.current?.messageId === clientMessageId
            ? pendingFirstConversation.current
            : {
                messageId: clientMessageId,
                id: createUuidV7(),
                created: false,
              };
        pendingFirstConversation.current = pending;
        if (!pending.created) {
          const conversation = await withAuthenticatedSession((accessToken) =>
            createConversation(
              apiBaseUrl,
              accessToken,
              pending.id,
              options.rememberForHome ? null : conversationTitle(text),
              options.rememberForHome ? "home" : "chat",
              options.rememberForHome === true,
            ),
          );
          pending.created = true;
          pending.id = conversation.id;
          conversationListRequestGateRef.current.invalidate();
          setConversations((current) =>
            mergeCreatedConversation(current, conversation),
          );
        }
        conversationId = pending.id;
      }
      if (!conversationId) {
        setConversationError(copy.messages.conversationSendNotice);
        return false;
      }
      const targetConversationId = conversationId;
      const queued = await withAuthenticatedSession((accessToken) =>
        queueAgentTurn(
          apiBaseUrl,
          accessToken,
          targetConversationId,
          text.trim(),
          clientMessageId,
        ),
      );
      if (pendingFirstConversation.current?.messageId === clientMessageId)
        pendingFirstConversation.current = undefined;
      setConversationJobs((known) => ({
        ...known,
        [queued.conversationId]: {
          id: queued.jobId,
          conversationId: queued.conversationId,
          state: queued.state,
          createdAt: new Date().toISOString(),
          finishedAt: null,
          version: 1,
          pendingAction: null,
        },
      }));
      if (homeChatEntryGenerationRef.current === entry) {
        if (selectedConversationIdRef.current !== queued.conversationId) {
          setCurrentConversationId(queued.conversationId);
          setConversationMessages([]);
        }
        const acceptedAt = new Date().toISOString();
        setConversationMessages((current) =>
          current.some((message) => message.id === queued.messageId)
            ? current
            : [
                ...current,
                {
                  id: queued.messageId,
                  role: "user",
                  content: text.trim(),
                  presentation: null,
                  status: "completed",
                  createdAt: acceptedAt,
                  completedAt: acceptedAt,
                  version: 1,
                },
              ],
        );
      }
      void refreshConversations();
      if (isTerminalAgentJob(queued.state)) {
        void loadConversationMessages(queued.conversationId, true);
        void loadHomeSnapshot();
      }
      return true;
    } catch (error) {
      if (homeChatEntryGenerationRef.current === entry) {
        setConversationError(
          error instanceof AgentRequestError && error.code === "conflict"
            ? copy.messages.conversationBusy
            : copy.messages.conversationSendNotice,
        );
      }
      return false;
    }
  }

  async function resolveConversationAction(
    decision: "approve" | "decline",
  ): Promise<void> {
    if (!tokens || !selectedConversationId) return;
    const job = conversationJobs[selectedConversationId];
    if (!job || job.state !== "waiting_approval") return;
    setConversationLoading(true);
    setConversationError(undefined);
    try {
      const resolved = await withAuthenticatedSession((accessToken) =>
        resolveAgentAction(apiBaseUrl, accessToken, job.id, decision),
      );
      setConversationJobs((known) => ({
        ...known,
        [resolved.conversationId]: resolved,
      }));
      await Promise.all([
        loadConversationMessages(resolved.conversationId, true),
        loadHomeSnapshot(),
        refreshConversations(),
      ]);
    } catch {
      setConversationError(copy.messages.actionResolutionNotice);
    } finally {
      setConversationLoading(false);
    }
  }

  const showLaunchSplash =
    !sessionLoaded ||
    (mode === "loading" &&
      homeSnapshot === undefined &&
      agentAuthentication === undefined &&
      conversations.length === 0);
  const latestAssistantMessage =
    assistantResponseAfterLatestRequest(conversationMessages);
  const googleChatAuthorization = {
    launching: googleChatAuthorizationLaunching,
    waiting: Boolean(googleChatAuthorizationExpiresAt),
    error: googleChatAuthorizationError,
    externalBrowser: isTauri(),
    cancelWaiting: () => {
      chatAuthorizationWindow.current?.close();
      chatAuthorizationWindow.current = undefined;
      setGoogleChatAuthorizationExpiresAt(undefined);
    },
  };

  async function refreshCurrentDestination(): Promise<void> {
    if (destination === "decisions") {
      await loadDecisionInbox();
      return;
    }
    if (destination === "calendar") {
      await Promise.all([
        loadPlanningSnapshot(),
        loadGoogleCalendarConnection(),
      ]);
      return;
    }
    if (destination === "projects") {
      await Promise.all([
        loadGoals(),
        loadGoogleChatAccounts(),
        selectedWorkspaceId
          ? loadProjectsForWorkspace(selectedWorkspaceId, selectedProjectId)
          : loadWorkspaces(),
        selectedProjectId
          ? Promise.all([
              loadProjectTasks(selectedProjectId),
              loadProjectWebhooks(selectedProjectId),
              loadProjectItsmConnection(selectedProjectId),
              loadProjectInflow(selectedProjectId),
            ])
          : Promise.resolve(),
      ]);
      return;
    }
    if (destination === "settings") {
      await Promise.all([
        loadAgentModelSettings(),
        loadGoogleCalendarConnection(),
        loadGmailAccounts(),
        synchronizeDeviceSignals(false),
      ]);
      return;
    }
    await Promise.all([
      refresh(),
      destination === "home" ? loadGoogleChatAccounts() : Promise.resolve(),
      destination === "home" && workspacesReady
        ? loadGmailInflow()
        : Promise.resolve(),
    ]);
  }

  function navigate(
    nextDestination: OsDestination,
    options: {
      projectDataReady?: boolean;
      calendarDataReady?: boolean;
      focusAssistant?: boolean;
      focusCalendar?: boolean;
      openScheduledWork?: boolean;
      toggleHomeAppearance?: boolean;
      openHomeSection?: "requests" | "today";
      openChatHistory?: boolean;
      openDeliveryRecovery?: boolean;
    } = {},
  ): void {
    if (
      nextDestination !== destination &&
      document.querySelector('.meeting-transcript-editor[data-dirty="true"]') &&
      !window.confirm(copy.meetings.transcriptDiscardConfirm)
    ) {
      return;
    }
    if (nextDestination !== destination) {
      navigationHistoryRef.current = [
        ...navigationHistoryRef.current.slice(-31),
        destination,
      ];
    }
    homeChatEntryGenerationRef.current += 1;
    if (options.toggleHomeAppearance) toggleHomeAppearance();
    setHomeChatOpen(false);
    setChatHistoryView(options.openChatHistory ? "list" : undefined);
    setRecoveryEntry((current) =>
      options.openDeliveryRecovery ? current + 1 : 0,
    );
    setShortcutComposerFocus(options.focusAssistant === true);
    if (options.openScheduledWork)
      setDeckIntent({ id: Date.now(), view: "scheduled" });
    else if (options.openHomeSection)
      setDeckIntent({ id: Date.now(), view: options.openHomeSection });
    else if (options.focusCalendar)
      setDeckIntent({ id: Date.now(), view: "calendar-focus" });
    if (mobileLayout) startTransition(() => setDestination(nextDestination));
    else setDestination(nextDestination);
    if (nextDestination === "home" && !options.toggleHomeAppearance)
      startConversation();
    if (nextDestination === "calendar") {
      const latestSchedule = [
        ...(latestAssistantMessage?.presentation?.items ?? []),
      ]
        .reverse()
        .find((item) => item.type === "schedule");
      const intent: CalendarNavigationIntent = {
        planningReady: options.calendarDataReady === true,
        targetStartsAt: latestSchedule?.startsAt,
      };
      calendarNavigationIntentRef.current = intent;
      if (nextDestination === destination) {
        const planningLoad = calendarDestinationLoad(intent);
        calendarNavigationIntentRef.current = undefined;
        if (planningLoad.shouldLoadPlanning) {
          void loadPlanningSnapshot(planningLoad.targetStartsAt);
        }
      }
      return;
    }
    if (nextDestination === "projects") {
      if (options.projectDataReady) {
        projectDataReadyOnNavigationRef.current =
          nextDestination !== destination;
        return;
      }
      const latestProject = [
        ...(latestAssistantMessage?.presentation?.items ?? []),
      ]
        .reverse()
        .find((item) => item.type === "project");
      if (latestProject) {
        setSelectedWorkspaceId(latestProject.workspaceId);
        setSelectedProjectId(latestProject.id);
      }
    }
  }

  useOpenDeckBridge({
    enabled: !!tokens && desktopInflowNotificationsSupported(),
    load: () =>
      withAuthenticatedSession((access) =>
        loadDeckSnapshot(apiBaseUrl, access),
      ),
    mutate: async (mutation) => {
      const result = await withAuthenticatedSession((access) =>
        executeDeckMutation(apiBaseUrl, access, mutation),
      );
      if (!result.error)
        void Promise.all([loadHomeSnapshot(), loadPlanningSnapshot()]);
      return result;
    },
    act: async (action: DeckAction, signal: AbortSignal) => {
      const ensureActive = () => {
        if (signal.aborted) throw Error("ACTION_TIMEOUT");
      };
      ensureActive();
      if (
        document.querySelector(
          '.meeting-transcript-editor[data-dirty="true"]',
        ) ||
        [
          ...document.querySelectorAll('dialog[open], [aria-modal="true"]'),
        ].some((element) => element.getClientRects().length > 0)
      )
        throw Error("BUSY_EDITING");
      if (action.operation === "open-task" && action.itemId) {
        const task = await withAuthenticatedSession((access) =>
          fetchTask(apiBaseUrl, access, action.itemId!),
        );
        const planning = await loadPlanningSnapshot(task.dueAt ?? undefined);
        if (!planning?.tasks.some((item) => item.id === task.id))
          throw Error("NOT_FOUND");
        ensureActive();
        setHighlightedScheduleId(undefined);
        setHighlightedPlanningTaskId(task.id);
        navigate("calendar", { calendarDataReady: true });
        return;
      }
      if (action.operation === "open-schedule" && action.itemId) {
        const snapshot = await withAuthenticatedSession((access) =>
          loadDeckSnapshot(apiBaseUrl, access),
        );
        const event = snapshot.events.find((x) => x.id === action.itemId);
        if (!event) throw Error("NOT_FOUND");
        ensureActive();
        const planning = await loadPlanningSnapshot(
          event.startsAt,
          undefined,
          true,
        );
        const entry = planning?.schedule.find((x) => x.id === action.itemId);
        if (!entry) throw Error("NOT_FOUND");
        ensureActive();
        navigate("calendar", { calendarDataReady: true });
        setHighlightedPlanningTaskId(undefined);
        setHighlightedScheduleId(entry.id);
        return;
      }
      const requestedView = action.view || "home";
      // Existing Open Deck buttons may still address the removed page.
      const view = requestedView === "memory" ? "home" : requestedView;
      setDeckIntent(
        ["scheduled", "new-schedule", "new-task", "requests"].includes(view)
          ? { id: Date.now(), view }
          : undefined,
      );
      navigate(
        view === "assistant"
          ? "chat"
          : view === "new-schedule" || view === "new-task" || view === "tasks"
            ? "calendar"
            : view === "requests" ||
                view === "scheduled" ||
                view === "notifications"
              ? "home"
              : (view as OsDestination),
      );
    },
  });
  useEffect(() => installAndroidBackBridge(), []);
  useEffect(() => {
    if (
      destination !== "home" ||
      homeChatVisible ||
      !restoreHomeFocusRef.current
    )
      return;
    const target = restoreHomeFocusRef.current;
    restoreHomeFocusRef.current = undefined;
    document
      .getElementById(
        target === "history" ? "home-chat-history" : "home-overview-title",
      )
      ?.focus({ preventScroll: true });
  }, [destination, homeChatVisible]);
  useEffect(() => {
    if (destination === "home" || destination === "decisions")
      void loadDecisionInbox();
  }, [destination, loadDecisionInbox]);

  useEffect(
    () =>
      registerMobileBackHandler(() => {
        if (planningEditTarget) {
          setPlanningEditTarget(undefined);
          return true;
        }
        if (homeChatVisible) {
          returnToHomeOverview();
          return true;
        }
        if (destination === "chat" && chatHistoryView) {
          backFromConversationHistory();
          return true;
        }
        if (destination === "projects" && selectedProjectId) {
          setHighlightedProjectTaskId(undefined);
          setHighlightedProjectInflowId(undefined);
          setSelectedProjectId(undefined);
          setProjectTasks([]);
          setProjectWebhooks([]);
          setWebhookDeliveries([]);
          setProjectGoogleChatSources([]);
          setProjectInflowItems([]);
          setGoogleChatSpaces([]);
          return true;
        }
        const previousDestination = navigationHistoryRef.current.pop();
        if (previousDestination) {
          setDestination(previousDestination);
          return true;
        }
        if (destination !== "home") {
          setDestination("home");
          return true;
        }
        return false;
      }, 10),
    [
      destination,
      homeChatVisible,
      chatHistoryView,
      planningEditTarget,
      selectedProjectId,
    ],
  );

  const receipt = visibleAssignment;
  // The AI home shows the result as one line in its briefing; everywhere else it is the floating box.
  const renderAssignmentResult = (line: boolean) =>
    receipt ? (
      <AssignmentReceipt
        key={`${receipt.key}-${line ? "line" : "box"}`}
        line={line}
        receipt={receipt}
        waitForReflection={receipt.origin === "home"}
        showExecution={
          receipt.origin === "home" && homeAppearance === "assistant"
        }
        expandedDetails={
          receipt.origin === "home"
            ? expandedHomeAssignmentKey === receipt.key
            : undefined
        }
        onExpandedDetailsChange={
          receipt.origin === "home"
            ? (open) => {
                setExpandedHomeAssignmentKey(open ? receipt.key : undefined);
              }
            : undefined
        }
        actions={{
          close: (restoreFocus) => {
            if (restoreFocus) {
              const target =
                receipt.origin === "home"
                  ? (document.querySelector<HTMLElement>(
                      ".home-inflow-tabs [aria-selected='true']",
                    ) ?? document.getElementById("home-overview-title"))
                  : document.querySelector<HTMLElement>(
                      ".project-detail-tabs [aria-selected='true']",
                    );
              target?.focus({ preventScroll: true });
            }
            assignment.close(receipt.key);
          },
          hideFeedback: () => assignment.hideFeedback(receipt.key),
          undo: () => approvalHolds.undo(receipt.key),
          sendNow: () => approvalHolds.sendNow(receipt.key),
          refresh: assignment.refresh,
          openTask: async (id) => {
            await openTaskFromAssistant({
              id,
              projectId: receipt.item.projectId,
            });
            assignment.close(receipt.key);
          },
          retry: async (target) => {
            try {
              if (target === "source") {
                if (!receipt.data) return;
                await retryWorkspaceInflowCompletion({
                  ...receipt.item,
                  version: receipt.data.version,
                  status: "promoted",
                });
              } else if (target.kind === "webhook") {
                await withAuthenticatedSession((token) =>
                  retryWebhookDelivery(
                    apiBaseUrl,
                    token,
                    receipt.item.projectId,
                    target.id,
                  ),
                );
                setDeliveryWatchStarted(Date.now());
              } else {
                await withAuthenticatedSession((token) =>
                  retryDeliveryRecovery(apiBaseUrl, token, target),
                );
                setDeliveryWatchStarted(Date.now());
              }
              assignment.retryAccepted(
                receipt.key,
                target === "source" ? target : target.id,
              );
            } finally {
              assignment.refresh();
            }
          },
        }}
      />
    ) : undefined;
  const assignmentResult = renderAssignmentResult(false);
  const homeAssignmentFeedback =
    receipt?.origin === "home" &&
    assignmentResult &&
    (!receipt.feedbackHidden ||
      receipt.readError ||
      receipt.data?.reaction === "failed" ||
      receipt.data?.reply === "failed" ||
      receipt.data?.deliveries.some(({ status }) => status === "failed"))
      ? {
          item: receipt.item,
          replaceForm:
            receipt.phase !== "error" ||
            Boolean(receipt.taskId ?? receipt.data?.taskId),
          holding: receipt.phase === "holding",
          working:
            receipt.phase === "submitting" ||
            Boolean(
              receipt.data?.deliveries.some(({ status }) =>
                ["queued", "sending", "retry_wait"].includes(status),
              ) ||
              receipt.data?.reaction === "pending" ||
              receipt.data?.reply === "pending",
            ),
          result: assignmentResult,
          line:
            homeAppearance === "assistant"
              ? renderAssignmentResult(true)
              : undefined,
        }
      : undefined;

  const renderConversation = () => (
    <ConversationWorkspace
      inlineHome={inlineChat}
      workspaceSnapshot={homeSnapshot}
      conversations={conversations}
      messages={conversationMessages}
      selectedConversationId={selectedConversationId}
      job={
        selectedConversationId
          ? conversationJobs[selectedConversationId]
          : undefined
      }
      hasActiveJob={Boolean(
        selectedConversationId &&
        conversationJobs[selectedConversationId] &&
        !isTerminalAgentJob(conversationJobs[selectedConversationId].state),
      )}
      authentication={agentAuthentication}
      authenticationRequesting={authenticationRequesting}
      loading={conversationLoading}
      error={conversationError ?? (mode === "error" ? message : undefined)}
      initialDraft={assistantDraft}
      shortcutFocus={shortcutComposerFocus}
      onShortcutFocusHandled={consumeShortcutComposerFocus}
      onReturnHome={
        homeChatVisible
          ? returnToHomeOverview
          : chatHistoryView === "list"
            ? backFromConversationHistory
            : undefined
      }
      historyOnly={chatHistoryView === "list"}
      historyJobs={
        chatHistoryView === "list"
          ? { ...chatHistoryJobs, ...conversationJobs }
          : undefined
      }
      onReturnToHistory={
        chatHistoryView === "thread" ? backFromConversationHistory : undefined
      }
      onSelect={selectConversation}
      onInitialDraftApplied={() => setAssistantDraft(undefined)}
      onStartConversation={startChatConversation}
      onDeleteConversation={removeConversation}
      runFeedback={runWorkFeedback}
      onStartAuthentication={beginAgentAuthentication}
      onSend={(text, id) =>
        sendConversationRequest(
          text,
          id,
          homeChatVisible && !selectedConversationIdRef.current
            ? freshHomeRequest()
            : {},
        )
      }
      onResolveAction={resolveConversationAction}
      renderResult={(reply, onContinue) => {
        if (!reply.presentation) return null;
        const presentation = presentationForMessage(reply);
        if (!presentation.sections.length) return null;
        return (
          <AssistantInteractiveCanvas
            key={reply.id}
            presentation={{ ...presentation, summary: "" }}
            onContinue={onContinue}
            onLoadTask={loadTaskFromAssistant}
            onCompleteTask={completeTaskFromAssistant}
            onRestoreTask={restoreTaskFromAssistant}
            onEditTask={editTaskFromAssistant}
            onEditSchedule={editScheduleFromAssistant}
            onOpenTask={openTaskFromAssistant}
            onOpenProject={openProjectFromAssistant}
            onOpenSchedule={openScheduleFromAssistant}
          />
        );
      }}
    />
  );
  const shell = (
    <div
      className="app-shell"
      data-app-state={showLaunchSplash ? "launching" : "active"}
    >
      {showLaunchSplash ? (
        <LaunchSplash />
      ) : mode === "configuration" ? (
        <main className="setup-main">
          <ServerConfigurationPanel />
        </main>
      ) : mode === "server-unreachable" ? (
        <main className="setup-main">
          <PersonalServerRecoveryPanel
            message={message ?? copy.messages.serverOffline}
            onRetry={() => void bootstrapTrustedNetworkDevice()}
          />
        </main>
      ) : (
        <OsShell
          destination={destination}
          homeChatVisible={homeChatVisible && !inlineChat}
          onOpenHomeChat={
            homeAppearance === "assistant"
              ? openQuestionFromShortcut
              : openHomeAssistant
          }
          shortcuts={shortcuts}
          onSaveShortcuts={saveShortcutSettings}
          onQuestionShortcut={openQuestionFromShortcut}
          onCalendarShortcut={() =>
            navigate("calendar", { focusCalendar: true })
          }
          onScheduledWorkShortcut={() =>
            navigate("home", { openScheduledWork: true })
          }
          onInboxShortcut={() =>
            navigate("home", { openHomeSection: "requests" })
          }
          onTodayShortcut={() => navigate("home", { openHomeSection: "today" })}
          onHomeModeShortcut={() => {
            if (destination === "home" && !homeChatVisible)
              toggleHomeAppearance();
            else navigate("home", { toggleHomeAppearance: true });
          }}
          onQuickTaskComplete={async (id) => {
            const task = projectTasks.find((candidate) => candidate.id === id);
            if (task) await completeProjectTask(task);
          }}
          onNavigate={navigate}
          onVoiceTranscript={handleVoiceTranscript}
          onVoiceCommand={handleVoiceCommand}
          onRefresh={() => void refreshCurrentDestination()}
          refreshing={
            mode === "loading" ||
            (destination === "home" && homeLoading) ||
            (destination === "calendar" && planningLoading) ||
            (destination === "projects" &&
              (projectsLoading ||
                projectTasksLoading ||
                goalsLoading ||
                inflowLoading)) ||
            (destination === "decisions" && decisionsLoading)
          }
        >
          <WorkspaceRouteBoundary
            key={destination}
            loadingFallback={<WorkspaceRouteFallback />}
            onRetry={() => window.location.reload()}
          >
            {destination === "home" && (
              <div
                className="home-overview-frame"
                hidden={homeChatVisible && !inlineChat}
              >
                <HomeWorkspace
                  inlineConversation={
                    inlineChat ? (
                      // A local boundary: if the view is still loading, only the conversation area waits.
                      <Suspense fallback={null}>
                        {renderConversation()}
                      </Suspense>
                    ) : undefined
                  }
                  onCloseInlineConversation={returnToHomeOverview}
                  onInlineChatSelected={setInlineChatSelected}
                  appearance={homeAppearance}
                  composerRef={homeComposerRef}
                  onToggleAppearance={toggleHomeAppearance}
                  modeShortcut={shortcuts.homeMode}
                  connectionNotice={
                    <GoogleChatRecoveryNotice
                      accounts={usedGoogleChatAccountsNeedingReauth(
                        googleChatAccounts,
                      )}
                      available={googleChatAccountsAvailable}
                      auth={googleChatAuthorization}
                      onConnect={beginGoogleChatConnection}
                    />
                  }
                  connectionIssues={homeConnectionIssues}
                  deliveryFailureCount={actionableDeliveryFailureCount(
                    homeSnapshot?.deliveryRecovery ?? [],
                    homeSnapshot?.recentInflow ?? [],
                  )}
                  onOpenDeliveryHistory={openDeliveryHistory}
                  completionReviews={(onPendingCountChange, inline) => (
                    <CompletionReviewPanel
                      baseUrl={apiBaseUrl}
                      authenticate={withAuthenticatedSession}
                      runFeedback={runWorkFeedback}
                      inlineReport={inline}
                      onPendingCountChange={onPendingCountChange}
                      highlightedId={highlightedCompletionReviewId}
                      onChanged={async (approved) => {
                        if (approved) setDeliveryWatchStarted(Date.now());
                        await loadHomeSnapshot();
                      }}
                    />
                  )}
                  highlightedCompletionReviewId={highlightedCompletionReviewId}
                  onRequestOpenHandled={consumeDeckIntent}
                  requestOpenRequest={
                    deckIntent?.view === "requests" ? deckIntent.id : undefined
                  }
                  todayOpenRequest={
                    deckIntent?.view === "today" ? deckIntent.id : undefined
                  }
                  scheduledOpenRequest={
                    deckIntent?.view === "scheduled" ? deckIntent.id : undefined
                  }
                  scheduledWork={(inline = false, active = false) => (
                    <ScheduledWorkPanel
                      inlineReport={inline}
                      inlineActive={active}
                      runFeedback={runWorkFeedback}
                      onOpenRequestHandled={consumeDeckIntent}
                      openRequest={
                        !inline && deckIntent?.view === "scheduled"
                          ? deckIntent.id
                          : undefined
                      }
                      baseUrl={apiBaseUrl}
                      authenticate={withAuthenticatedSession}
                    />
                  )}
                  snapshot={homeSnapshot}
                  registeredTasks={registeredHomeTasks}
                  onRegistrationListed={releaseRegisteredHomeTask}
                  followups={{
                    list: () =>
                      withAuthenticatedSession((token) =>
                        fetchDeadlineFollowups(apiBaseUrl, token),
                      ),
                    approve: (item, message) =>
                      withAuthenticatedSession((token) =>
                        approveDeadlineFollowup(
                          apiBaseUrl,
                          token,
                          item,
                          message,
                        ),
                      ),
                  }}
                  onLoadAllTasks={() =>
                    withAuthenticatedSession((accessToken) =>
                      fetchOpenTasks(apiBaseUrl, accessToken),
                    )
                  }
                  loading={homeLoading || mode === "loading"}
                  error={homeError ?? (mode === "error" ? message : undefined)}
                  assistantReady={agentAuthentication?.state === "ready"}
                  homeChatDraft={homeChatDraft}
                  setHomeChatDraft={setHomeChatDraft}
                  onOpenConversationHistory={openConversationHistory}
                  onOpenAssistant={openHomeAssistant}
                  onOpenPlanning={() => navigate("calendar")}
                  onSendAssistant={async (text, clientMessageId) => {
                    const entry = homeChatEntryGenerationRef.current;
                    const accepted = await sendConversationRequest(
                      text,
                      clientMessageId,
                      freshHomeRequest(),
                    );
                    if (
                      accepted &&
                      homeChatEntryGenerationRef.current === entry
                    ) {
                      setHomeChatOpen(true);
                    }
                    return accepted;
                  }}
                  onCompleteTask={completeHomeTask}
                  onLoadAssistantTask={loadTaskFromAssistant}
                  onEditTask={(task) =>
                    setPlanningEditTarget({ kind: "task", item: task })
                  }
                  onEditSchedule={(entry) =>
                    setPlanningEditTarget({ kind: "schedule", item: entry })
                  }
                  onOpenPlanningTask={openPlanningTask}
                  onOpenTask={openTaskFromAssistant}
                  onOpenProject={openProjectFromAssistant}
                  onOpenSchedule={openScheduleFromAssistant}
                  suppressDecisionSuggestions
                  onOpenDecisionInbox={() => navigate("decisions")}
                  onOpenMeetings={() => navigate("meetings")}
                  onOpenSettings={() => navigate("settings")}
                  onDecideRecommendation={decideHomeRecommendation}
                  inflowSaving={inflowSaving}
                  assignmentFeedback={homeAssignmentFeedback}
                  onPromoteInflow={promoteWorkspaceInflow}
                  onDismissInflow={dismissWorkspaceInflow}
                  onMarkInflowsSeen={markWorkspaceInflowsSeen}
                  onRetryInflowAnalysis={retryWorkspaceInflowAnalysis}
                  onReviewInflowChange={setInflowChangeItem}
                  gmailInflowItems={gmailInflowItems}
                  gmailInflowProjects={gmailInflowProjects}
                  gmailInflowLoading={gmailInflowLoading}
                  gmailInflowLoadingMore={gmailInflowLoadingMore}
                  gmailInflowLoadMoreError={
                    gmailInflowLoadHealth.initialFailedWorkspaces.length ===
                      0 &&
                    gmailInflowLoadHealth.loadMoreFailedWorkspaces.length > 0
                  }
                  gmailInflowHasMore={Object.values(gmailInflowCursors).some(
                    Boolean,
                  )}
                  gmailInflowError={
                    gmailInflowError ??
                    (gmailInflowLoadHealth.initialFailedWorkspaces.length > 0
                      ? copy.gmailInflow.initialPartialProblem(
                          gmailInflowLoadHealth.initialFailedWorkspaces,
                        )
                      : gmailInflowLoadHealth.loadMoreFailedWorkspaces.length >
                          0
                        ? copy.gmailInflow.moreLoadProblem
                        : undefined)
                  }
                  gmailInflowSavingId={gmailInflowSavingId}
                  onReloadGmailInflow={loadGmailInflow}
                  onLoadMoreGmailInflow={loadMoreGmailInflow}
                  onPromoteGmailInflow={promoteGmailInflow}
                  onDismissGmailInflow={dismissGmailInflow}
                  onDeferGmailInflow={deferGmailInflow}
                  onRetryGmailInflowAnalysis={retryGmailInflowAnalysis}
                />
              </div>
            )}
            {destination === "calendar" && (
              <PlanningWorkspace
                onExternalCreateHandled={consumeDeckIntent}
                onKeyboardFocusHandled={consumeDeckIntent}
                keyboardFocusRequest={
                  deckIntent?.view === "calendar-focus"
                    ? deckIntent.id
                    : undefined
                }
                externalCreateRequest={
                  deckIntent?.view === "new-schedule" ||
                  deckIntent?.view === "new-task"
                    ? {
                        id: deckIntent.id,
                        kind:
                          deckIntent.view === "new-schedule"
                            ? "schedule"
                            : "task",
                      }
                    : undefined
                }
                snapshot={planningSnapshot}
                projects={planningProjectReferences}
                range={planningRange}
                calendarConnection={calendarConnection}
                loading={planningLoading || mode === "loading"}
                error={
                  planningError ?? (mode === "error" ? message : undefined)
                }
                highlightedScheduleId={highlightedScheduleId}
                highlightedTaskId={highlightedPlanningTaskId}
                onCompleteTask={completeHomeTask}
                onRestoreTask={restorePlanningTask}
                onCreateTask={createPlanningTask}
                onCreateSchedule={createPlanningSchedule}
                onEditTask={(task) =>
                  setPlanningEditTarget({ kind: "task", item: task })
                }
                onEditSchedule={(entry, proposed) =>
                  setPlanningEditTarget({
                    kind: "schedule",
                    item: entry,
                    proposed,
                  })
                }
                onRangeChange={changePlanningRange}
                onSyncCalendar={syncGoogleCalendar}
              />
            )}
            {destination === "projects" && (
              <ProjectsWorkspace
                onPrepareTaskQuestion={async (project, task) => {
                  if (!(await startChatConversation())) return false;
                  setAssistantDraft({
                    id: createUuidV7(),
                    text: assignmentReceiptCopy.projectQuestion(
                      project,
                      task.title,
                      task.waitingReason ?? undefined,
                    ),
                    autoSend: false,
                  });
                  navigate("chat", { focusAssistant: true });
                  return true;
                }}
                chatRouting={{
                  baseUrl: apiBaseUrl,
                  authenticate: withAuthenticatedSession,
                }}
                scheduledWork={
                  <ScheduledWorkPanel
                    runFeedback={runWorkFeedback}
                    onOpenRequestHandled={consumeDeckIntent}
                    openRequest={
                      deckIntent?.view === "scheduled"
                        ? deckIntent.id
                        : undefined
                    }
                    baseUrl={apiBaseUrl}
                    authenticate={withAuthenticatedSession}
                    workspaceId={selectedWorkspaceId}
                    projectId={selectedProjectId}
                  />
                }
                workspaces={workspaces}
                goals={goals}
                projects={projects.filter(
                  (project) => project.workspaceId === selectedWorkspaceId,
                )}
                weeklyReport={
                  weeklyReport?.workspaceId === selectedWorkspaceId
                    ? weeklyReport
                    : undefined
                }
                weeklyReportHistory={weeklyReportHistory.filter(
                  ({ report }) => report.workspaceId === selectedWorkspaceId,
                )}
                tasks={projectTasks}
                reports={projectReports}
                reportsLoading={reportsLoading}
                reportsSaving={reportsSaving}
                reportsError={reportsError}
                webhooks={projectWebhooks}
                webhookDeliveries={webhookDeliveries}
                itsmConnection={projectItsmConnection}
                googleChatAccountsAvailable={googleChatAccountsAvailable}
                googleChatAccounts={googleChatAccounts}
                googleChatAccountsLoadFailed={googleChatAccountsLoadFailed}
                googleChatAuthorization={googleChatAuthorization}
                onReloadGoogleChatAccounts={() => void loadGoogleChatAccounts()}
                googleChatSpaces={googleChatSpaces}
                googleChatSources={projectGoogleChatSources}
                projectInflowItems={projectInflowItems}
                selectedWorkspaceId={selectedWorkspaceId}
                selectedProjectId={selectedProjectId}
                highlightedTaskId={highlightedProjectTask?.id}
                highlightedTaskCompleted={
                  highlightedProjectTask?.status === "completed"
                }
                completedHistoryRevision={completedHistoryRevision}
                onLoadCompletedTasks={loadProjectCompletedTasks}
                highlightedInflowId={highlightedProjectInflowId}
                loaded={
                  workspacesReady &&
                  (!projectDirectoryLoading ||
                    projectDirectoryScope === selectedWorkspaceId)
                }
                loading={
                  projectsLoading ||
                  projectTasksLoading ||
                  projectDirectoryLoading ||
                  goalsLoading ||
                  mode === "loading"
                }
                webhookLoading={webhooksLoading}
                itsmLoading={itsmLoading}
                inflowLoading={inflowLoading}
                saving={
                  projectsSaving || goalsSaving || inflowSaving || itsmSaving
                }
                error={goalsError ?? projectsError}
                weeklyReportError={weeklyReportError}
                onLoadReportEvidence={(projectId, metric, start, end, after) =>
                  withAuthenticatedSession((access) =>
                    fetchReportEvidence(
                      apiBaseUrl,
                      access,
                      projectId,
                      metric,
                      start,
                      end,
                      after,
                    ),
                  )
                }
                inflowError={inflowError}
                itsmError={itsmError}
                onSelectWorkspace={selectWorkspace}
                onSelectProject={selectProject}
                onOpenGoalTask={(taskId, projectId) =>
                  void openTaskFromAssistant({ id: taskId, projectId })
                }
                onClearProject={() => {
                  setHighlightedProjectTaskId(undefined);
                  setHighlightedProjectInflowId(undefined);
                  setSelectedProjectId(undefined);
                  setProjectTasks([]);
                  setProjectReports([]);
                  setProjectWebhooks([]);
                  setProjectItsmConnection(undefined);
                  setItsmError(undefined);
                  setWebhookDeliveries([]);
                  setProjectGoogleChatSources([]);
                  setProjectInflowItems([]);
                  setGoogleChatSpaces([]);
                }}
                onCreateProject={createWorkspaceProject}
                onCreateGoal={createWorkspaceGoal}
                onUpdateGoal={updateWorkspaceGoal}
                onUpdateProject={updateWorkspaceProject}
                onDeleteProject={deleteWorkspaceProject}
                onCreateTask={createProjectTask}
                onCompleteTask={completeProjectTask}
                onUpdateTask={updateProjectTask}
                onDeleteTask={deleteProjectTask}
                onCreateWeeklyReport={createProjectWeeklyReport}
                onUpdateReport={updateProjectReport}
                onFinalizeReport={finalizeProjectReport}
                onCreateWebhook={createWorkspaceWebhook}
                onUpdateWebhook={updateWorkspaceWebhook}
                onTestWebhook={testWorkspaceWebhook}
                onDeleteWebhook={deleteWorkspaceWebhook}
                onOpenDeliveryHistory={openDeliveryHistory}
                onReloadItsmConnection={reloadWorkspaceItsm}
                onConnectItsm={connectWorkspaceItsm}
                onConfirmItsm={confirmWorkspaceItsm}
                onDisconnectItsm={disconnectWorkspaceItsm}
                onConnectGoogleChatAccount={beginGoogleChatConnection}
                onDisconnectGoogleChatAccount={
                  disconnectWorkspaceGoogleChatAccount
                }
                onLoadGoogleChatSpaces={loadGoogleChatSpaces}
                onCreateGoogleChatSource={createWorkspaceGoogleChatSource}
                onUpdateGoogleChatSourcePurpose={updateWorkspaceChatPurpose}
                onDeleteGoogleChatSource={deleteWorkspaceGoogleChatSource}
                onSyncGoogleChatSource={syncWorkspaceGoogleChatSource}
                onPromoteInflow={promoteWorkspaceInflow}
                onDismissInflow={dismissWorkspaceInflow}
                onRetryInflowAnalysis={retryWorkspaceInflowAnalysis}
                onReviewInflowChange={setInflowChangeItem}
              />
            )}
            {destination === "decisions" && (
              <DecisionInboxWorkspace
                mode="history"
                recoveryEntry={recoveryEntry}
                recovery={{
                  deliveryItems: homeSnapshot?.deliveryRecovery ?? [],
                  sourceItems: homeSnapshot?.recentInflow ?? [],
                  onRetryDelivery: async (item) => {
                    await withAuthenticatedSession((accessToken) =>
                      retryDeliveryRecovery(apiBaseUrl, accessToken, item),
                    );
                    await loadHomeSnapshot();
                  },
                }}
                recommendations={decisionRecommendations}
                inflowItems={decisionInflowItems}
                itsmCandidates={decisionItsmCandidates}
                loading={decisionsLoading || mode === "loading"}
                error={decisionsError}
                inflowSaving={inflowSaving}
                gmailReview={{
                  items: gmailInflowItems,
                  projects: gmailInflowProjects,
                  loading: gmailInflowLoading,
                  loadingMore: gmailInflowLoadingMore,
                  loadMoreError:
                    gmailInflowLoadHealth.initialFailedWorkspaces.length ===
                      0 &&
                    gmailInflowLoadHealth.loadMoreFailedWorkspaces.length > 0,
                  hasMore: Object.values(gmailInflowCursors).some(Boolean),
                  error:
                    gmailInflowError ??
                    (gmailInflowLoadHealth.initialFailedWorkspaces.length > 0
                      ? copy.gmailInflow.initialPartialProblem(
                          gmailInflowLoadHealth.initialFailedWorkspaces,
                        )
                      : gmailInflowLoadHealth.loadMoreFailedWorkspaces.length >
                          0
                        ? copy.gmailInflow.moreLoadProblem
                        : undefined),
                  savingId: gmailInflowSavingId,
                  onReload: loadGmailInflow,
                  onLoadMore: loadMoreGmailInflow,
                  onPromote: promoteGmailInflow,
                  onDismiss: dismissGmailInflow,
                  onDefer: deferGmailInflow,
                  onRetryAnalysis: retryGmailInflowAnalysis,
                  onOpenTask: async (taskId) => {
                    const task = await loadTaskFromAssistant({
                      id: taskId,
                      projectId: null,
                    });
                    await openTaskFromAssistant(task);
                    if (!task.projectId) {
                      setHighlightedPlanningTaskId(task.id);
                      navigate("calendar");
                    }
                  },
                }}
                onOpenConversation={selectConversation}
                onOpenTask={async (taskId) => {
                  const task = await loadTaskFromAssistant({
                    id: taskId,
                    projectId: null,
                  });
                  await openTaskFromAssistant(task);
                  if (!task.projectId) {
                    setHighlightedPlanningTaskId(task.id);
                    navigate("calendar");
                  }
                }}
                onPromoteInflow={promoteWorkspaceInflow}
                onDismissInflow={dismissWorkspaceInflow}
                onRetryInflowAnalysis={retryWorkspaceInflowAnalysis}
                onRetryInflowCompletion={retryWorkspaceInflowCompletion}
                onConfirmItsm={confirmDecisionItsm}
                onDecide={decideHomeRecommendation}
                onRetryAnalysis={retryHomeRecommendationAnalysis}
              />
            )}
            {destination === "meetings" && tokens && (
              <MeetingsWorkspace
                runFeedback={runWorkFeedback}
                apiBaseUrl={apiBaseUrl}
                accessToken={tokens.accessToken}
                workspaces={workspaces}
                projects={projects}
                selectedWorkspaceId={selectedWorkspaceId}
                onSelectWorkspace={selectWorkspace}
              />
            )}
            {destination === "settings" && (
              <SettingsWorkspace
                shortcuts={shortcuts}
                onSaveShortcuts={saveShortcutSettings}
                authentication={agentAuthentication}
                requesting={authenticationRequesting}
                modelSettings={agentModelSettings}
                modelsLoading={agentModelsLoading}
                modelsSaving={agentModelsSaving}
                modelsError={agentModelsError}
                calendarConnection={calendarConnection}
                calendarLoading={calendarLoading}
                calendarAction={calendarAction}
                calendarAuthorizationPending={Boolean(
                  calendarAuthorizationExpiresAt,
                )}
                calendarError={calendarError}
                workspaces={workspaces}
                gmailAvailable={gmailAccountsAvailable}
                gmailAccounts={gmailAccounts}
                gmailLoading={gmailLoading}
                gmailActions={gmailActions}
                gmailAuthorizationPendingWorkspaceId={
                  gmailAuthorizationPending?.workspaceId
                }
                gmailError={gmailError}
                reminderSyncStatus={reminderSyncStatus}
                reminderSyncError={reminderSyncError}
                remoteReminderStatus={remoteReminderStatus}
                deviceSignalStates={deviceSignalStates}
                nativeCallLogPermission={nativeCallLogPermission}
                deviceSignalsLoading={deviceSignalsLoading}
                deviceSignalsError={deviceSignalsError}
                onStartAuthentication={beginAgentAuthentication}
                onReloadModels={loadAgentModelSettings}
                onSaveModel={saveAgentModelSettings}
                onStartCalendarConnection={beginGoogleCalendarConnection}
                onReloadCalendarConnection={loadGoogleCalendarConnection}
                onSyncCalendar={syncGoogleCalendar}
                onDisconnectCalendar={disconnectGoogleCalendarConnection}
                onReloadGmailAccounts={loadGmailAccounts}
                onStartGmailConnection={beginGmailConnection}
                onCancelGmailAuthorization={cancelGmailAuthorization}
                onSyncGmailAccount={syncGmailAccount}
                onDisconnectGmailAccount={disconnectGmailConnection}
                onRetryReminderSync={synchronizePlanningReminders}
                onEnableDeviceSignals={() => synchronizeDeviceSignals(true)}
                onRefreshDeviceSignals={() => synchronizeDeviceSignals(false)}
              />
            )}
            {(destination === "chat" || (homeChatVisible && !inlineChat)) &&
              renderConversation()}
          </WorkspaceRouteBoundary>
          {workNotice && (
            <WorkspaceActionFeedback
              key={workNotice.id}
              notice={workNotice}
              onDismiss={dismissWorkFeedback}
              suppressed={Boolean(deliveryNotice?.failed)}
            />
          )}
          {((receipt?.origin !== "home" && assignmentResult) ||
            deliveryNotice) &&
            createPortal(
              <div className="workspace-feedback-stack">
                <DeliveryFeedback
                  notice={deliveryNotice}
                  onOpen={openDeliveryHistory}
                  onClose={() => setDeliveryNotice(undefined)}
                />
                {receipt?.origin !== "home" && assignmentResult}
              </div>,
              document.body,
            )}
          {completionDialog}
          {inflowChangeItem && (
            <InflowChangeDialog
              key={inflowChangeItem.id}
              item={inflowChangeItem}
              onLoad={async (id) =>
                loadTaskFromAssistant({ id, projectId: null })
              }
              onClose={() => setInflowChangeItem(undefined)}
              onApprove={async (task, notes, dueAt) => {
                await withAuthenticatedSession((token) =>
                  approveInflowChange(
                    apiBaseUrl,
                    token,
                    inflowChangeItem,
                    task,
                    notes,
                    dueAt,
                  ),
                );
                await Promise.all([loadHomeSnapshot(), loadPlanningSnapshot()]);
                if (selectedProjectId)
                  await loadProjectTasks(selectedProjectId);
              }}
            />
          )}
          {planningEditTarget && (
            <Suspense fallback={null}>
              <PlanningItemEditor
                target={planningEditTarget}
                linkableTasks={[
                  ...(planningSnapshot?.tasks ?? []),
                  ...(planningSnapshot?.completedTasks ?? []),
                ]}
                projects={planningProjectReferences}
                onClose={() => setPlanningEditTarget(undefined)}
                onSaveTask={savePlanningTask}
                onSaveSchedule={savePlanningSchedule}
                onDeleteTask={deletePlanningTask}
                onDeleteSchedule={deletePlanningSchedule}
              />
            </Suspense>
          )}
        </OsShell>
      )}
    </div>
  );
  return (
    <TicketPromptRuntime.Provider value={ticketPromptRuntime}>
      <RequestQuestionRuntime.Provider value={askAboutRequest}>
        {shell}
      </RequestQuestionRuntime.Provider>
    </TicketPromptRuntime.Provider>
  );
}

function LaunchSplash() {
  return (
    <main className="launch-splash" aria-busy="true">
      <div className="launch-splash__content">
        <span className="launch-splash__mark" aria-hidden="true">
          <Sparkles />
        </span>
        <div className="launch-splash__copy">
          <strong>{copy.productName}</strong>
          <p role="status" aria-live="polite">
            {copy.launch.loading}
          </p>
        </div>
        <div className="launch-splash__progress" aria-hidden="true">
          <span />
        </div>
      </div>
    </main>
  );
}

function WorkspaceRouteFallback() {
  return (
    <section className="workspace-route-fallback" aria-busy="true">
      <SkeletonBlock className="workspace-route-fallback__heading" />
      <SkeletonBlock className="workspace-route-fallback__summary" />
      <div className="workspace-route-fallback__surface" aria-hidden="true">
        <SkeletonBlock />
        <SkeletonBlock />
        <SkeletonBlock />
      </div>
      <span className="sr-only" role="status" aria-live="polite">
        {copy.launch.loading}
      </span>
    </section>
  );
}

function PersonalServerRecoveryPanel({
  message,
  onRetry,
}: {
  message: string;
  onRetry(): void;
}) {
  return (
    <section className="setup-panel" aria-labelledby="personal-server-title">
      <div className="setup-panel__intro">
        <Server aria-hidden="true" />
        <h1 id="personal-server-title">{copy.personalServer.title}</h1>
        <p className="setup-panel__description" role="alert">
          {message}
        </p>
      </div>
      <button
        className="primary-button focus-visible-control"
        type="button"
        onClick={onRetry}
      >
        {copy.actions.retryPersonalServer}
      </button>
    </section>
  );
}

function ServerConfigurationPanel() {
  return (
    <section className="setup-panel" aria-labelledby="configuration-title">
      <div className="setup-panel__intro">
        <Server aria-hidden="true" />
        <p className="setup-panel__eyebrow">{copy.configuration.eyebrow}</p>
        <h1 id="configuration-title">{copy.configuration.title}</h1>
        <p className="setup-panel__description">
          {copy.configuration.description}
        </p>
      </div>
      <aside
        className="setup-panel__scope"
        aria-label={copy.configuration.nextTitle}
      >
        <strong>{copy.configuration.nextTitle}</strong>
        <p>{copy.configuration.nextDescription}</p>
      </aside>
    </section>
  );
}
function conversationTitle(value: string) {
  const title = value.trim().replace(/\s+/g, " ").slice(0, 36);
  return title || null;
}

function googleChatSyncProblem(error: unknown): string {
  if (!(error instanceof GoogleChatRequestError)) {
    return copy.projects.inflowSyncProblem;
  }
  if (
    error.serverCode === "google_chat.authorization_rejected" ||
    error.serverCode === "google_chat.required_scope_missing"
  ) {
    return copy.projects.inflowReconnectProblem;
  }
  return error.retryable
    ? copy.projects.inflowSyncProblem
    : copy.projects.inflowLoadProblem;
}

function currentLocalDayRange(now = new Date()): [Date, Date] {
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const to = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return [from, to];
}

function currentReminderRange(now = new Date()): [Date, Date] {
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 91);
  return [from, to];
}

function runWhenBrowserIsIdle(work: () => void, timeout = 1_000): () => void {
  if (typeof window.requestIdleCallback === "function") {
    const idleCallback = window.requestIdleCallback(work, { timeout });
    return () => window.cancelIdleCallback(idleCallback);
  }
  const timer = globalThis.setTimeout(work, 160);
  return () => globalThis.clearTimeout(timer);
}

async function openExternalUrl(url: string): Promise<void> {
  try {
    await openUrl(url);
  } catch {
    const opened = window.open(url, "_blank", "noopener,noreferrer");
    if (!opened) throw new Error("external navigation unavailable");
  }
}

function isTerminalAgentJob(state: AgentJob["state"]) {
  return ["completed", "failed", "cancelled", "declined"].includes(state);
}
