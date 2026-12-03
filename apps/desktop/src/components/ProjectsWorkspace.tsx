import {
  DeadlinePicker,
  isoToSeoulLocalDateTime,
  resolveOptionalSeoulDateTime,
} from "./DeadlinePicker";
import { deadlinePickerCopy } from "../copy/deadlinePicker";
import type { TaskWorkKind } from "../api/planning";
import { TaskSelectionControl } from "./TaskSelectionControl";
import {
  ArrowLeft,
  BarChart3,
  BriefcaseBusiness,
  CalendarDays,
  ChevronRight,
  Circle,
  CircleAlert,
  RotateCcw,
  Trash2,
  FolderKanban,
  History,
  ListTodo,
  Pencil,
  PlugZap,
  Plus,
  X,
} from "lucide-react";
import {
  FormEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { workspaceNextActionCopy as nextActionCopy } from "../copy/workspaceNextActions";
import { assignmentReceiptCopy as actionCopy } from "../copy/assignmentReceipt";
import { prepareProjectTaskReview } from "../workspaceNextActions";
import { workspaceScrollport } from "../workspaceScroll";
import {
  focusWorkspaceActionTarget,
  WorkspaceNextAction,
} from "./WorkspaceNextAction";

import {
  type Project,
  type WeeklyProjectReport,
  type WeeklyReport,
  type WeeklyReportSnapshot,
  type Workspace,
} from "../api/projects";
import { type ProjectWeeklyReportContent, type Report } from "../api/reports";
import {
  type GoogleChatAccount,
  type GoogleChatSpace,
  type ProjectGoogleChatSource,
  type ChatSourcePurpose,
  type ProjectInflowItem,
} from "../api/googleChat";
import { type Goal } from "../api/goals";
import { type Task } from "../api/planning";
import {
  type ManagedWebhookProvider,
  type ProjectWebhook,
  type ProjectWebhookEvent,
  type WebhookMentionDirectory,
  type WebhookDestinationMode,
  type WebhookDelivery,
} from "../api/webhooks";
import {
  type ProjectItsmConnection,
  type ProjectItsmConnectionSnapshot,
} from "../api/itsm";
import { copy } from "../copy";
import {
  SkeletonBlock,
  SkeletonGroup,
  useDelayedSkeleton,
} from "./ContentSkeleton";
import { LinkifiedText } from "./ExternalTextLink";
import { TaskTicketPrompt } from "./TicketPromptDraft";
import { EmptySurface } from "./HomeWorkspace";
import { GoalsPanel } from "./GoalsPanel";
import { ProjectWebhookPanel } from "./ProjectWebhookPanel";
import { ProjectItsmConnectionPanel } from "./ProjectItsmConnectionPanel";
import {
  ProjectInflowPanel,
  projectInflowAttentionCount,
  type PromoteInflowInput,
} from "./ProjectInflowPanel";
import { registerMobileBackHandler } from "../mobileBack";
import { ReportEvidencePanel } from "./ReportEvidencePanel";
import { ProjectChatRoutingPanel } from "./ProjectChatRoutingPanel";
import type { ChatAuthenticate } from "../api/chatRouting";
import type { ReportEvidenceMetric, ReportEvidencePage } from "../api/projects";
import type {
  ProjectCompletedPage,
  ProjectCompletedQuery,
} from "../api/projects";
import { ProjectCompletedHistory } from "./ProjectCompletedHistory";
import { GoogleChatAccountSettings } from "./ProjectChatAccounts";
import type { GoogleChatAuthFeedback } from "../googleChatRecovery";
import "./weeklyReportDisclosure.css";
import "./projectWorkspaceLayout.css";

type ProjectDetailTab =
  "tasks" | "weekly" | "inflow" | "integrations" | "activity";
const PROJECT_DETAIL_TABS: ProjectDetailTab[] = [
  "tasks",
  "inflow",
  "weekly",
  "activity",
  "integrations",
];

type ProjectsWorkspaceProps = {
  onPrepareTaskQuestion?(project: string, task: Task): Promise<boolean>;
  onLoadReportEvidence?(
    projectId: string,
    metric: ReportEvidenceMetric,
    start: string,
    end: string,
    after?: string,
  ): Promise<ReportEvidencePage>;
  scheduledWork?: ReactNode;
  chatRouting?: { baseUrl: string; authenticate: ChatAuthenticate };
  workspaces: Workspace[];
  goals: Goal[];
  projects: Project[];
  weeklyReport: WeeklyReport | undefined;
  weeklyReportHistory: WeeklyReportSnapshot[];
  tasks: Task[];
  reports: Report[];
  reportsLoading: boolean;
  reportsSaving: boolean;
  reportsError: string | undefined;
  webhooks: ProjectWebhook[];
  webhookDeliveries: WebhookDelivery[];
  itsmConnection: ProjectItsmConnectionSnapshot | undefined;
  googleChatAccountsAvailable: boolean | undefined;
  googleChatAccounts: GoogleChatAccount[];
  googleChatAccountsLoadFailed: boolean;
  googleChatAuthorization: GoogleChatAuthFeedback;
  onReloadGoogleChatAccounts(): void;
  googleChatSpaces: GoogleChatSpace[];
  googleChatSources: ProjectGoogleChatSource[];
  projectInflowItems: ProjectInflowItem[];
  selectedWorkspaceId: string | undefined;
  selectedProjectId: string | undefined;
  highlightedTaskId: string | undefined;
  highlightedTaskCompleted: boolean;
  completedHistoryRevision: number;
  onLoadCompletedTasks(
    projectId: string,
    query: ProjectCompletedQuery,
    signal: AbortSignal,
  ): Promise<ProjectCompletedPage>;
  highlightedInflowId: string | undefined;
  loaded: boolean;
  loading: boolean;
  webhookLoading: boolean;
  itsmLoading: boolean;
  inflowLoading: boolean;
  saving: boolean;
  error: string | undefined;
  weeklyReportError: string | undefined;
  inflowError: string | undefined;
  itsmError: string | undefined;
  onSelectWorkspace(workspaceId: string): void;
  onSelectProject(projectId: string): void;
  onOpenGoalTask(taskId: string, projectId: string): void;
  onClearProject(): void;
  onCreateProject(input: {
    title: string;
    objective?: string;
    managementMode: Project["managementMode"];
    reportingEnabled: boolean;
    staleThresholdDays: number;
    riskLevel: number;
    nextAction?: string;
    dueAt?: string;
  }): Promise<void>;
  onCreateGoal(input: {
    title: string;
    desiredOutcome: string;
    projectId?: string;
    targetAt?: string;
  }): Promise<void>;
  onUpdateGoal(
    goal: Goal,
    input: {
      title: string;
      desiredOutcome: string;
      status: Goal["status"];
      projectId?: string;
      targetAt?: string;
    },
  ): Promise<void>;
  onUpdateProject(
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
  ): Promise<void>;
  onDeleteProject(project: Project): Promise<void>;
  onCreateTask(input: {
    title: string;
    parentTaskId?: string;
    workKind?: TaskWorkKind;
  }): Promise<Task>;
  onCompleteTask(task: Task): Promise<void>;
  onUpdateTask(
    task: Task,
    input: {
      title: string;
      notes?: string;
      assigneeName?: string;
      workKind?: TaskWorkKind;
      status: Task["status"];
      workflowState?: Task["workflowState"];
      waitingReason?: string | null;
      priority: number;
      dueAt?: string;
      parentTaskId?: string | null;
    },
  ): Promise<void>;
  onDeleteTask(task: Task): Promise<void>;
  onCreateWeeklyReport(workspaceId: string, projectId: string): Promise<void>;
  onUpdateReport(
    report: Report,
    content: ProjectWeeklyReportContent,
  ): Promise<void>;
  onFinalizeReport(report: Report): Promise<void>;
  onCreateWebhook(input: {
    provider: ManagedWebhookProvider;
    url: string;
    events: ProjectWebhookEvent[];
    mentionDirectory: WebhookMentionDirectory;
  }): Promise<void>;
  onUpdateWebhook(
    webhook: ProjectWebhook,
    input: {
      provider: ManagedWebhookProvider;
      destinationMode: WebhookDestinationMode;
      url?: string;
      events: ProjectWebhookEvent[];
      enabled: boolean;
      mentionDirectory: WebhookMentionDirectory;
    },
  ): Promise<void>;
  onTestWebhook(webhook: ProjectWebhook): Promise<void>;
  onDeleteWebhook(webhook: ProjectWebhook): Promise<void>;
  onOpenDeliveryHistory(): void;
  onReloadItsmConnection(): Promise<void>;
  onConnectItsm(): Promise<void>;
  onConfirmItsm(connection: ProjectItsmConnection): Promise<void>;
  onDisconnectItsm(connection: ProjectItsmConnection): Promise<void>;
  onConnectGoogleChatAccount(): Promise<void>;
  onDisconnectGoogleChatAccount?(account: GoogleChatAccount): Promise<void>;
  onLoadGoogleChatSpaces(accountId: string): Promise<void>;
  onCreateGoogleChatSource(input: {
    accountId: string;
    spaceName: string;
    displayName: string;
    acknowledgeWithReaction: boolean;
    importHistory: boolean;
    purpose?: ChatSourcePurpose;
  }): Promise<void>;
  onUpdateGoogleChatSourcePurpose?(
    source: ProjectGoogleChatSource,
    purpose: ChatSourcePurpose,
  ): Promise<void>;
  onDeleteGoogleChatSource(source: ProjectGoogleChatSource): Promise<void>;
  onSyncGoogleChatSource(source: ProjectGoogleChatSource): Promise<void>;
  onPromoteInflow(
    item: ProjectInflowItem,
    input: PromoteInflowInput,
  ): Promise<void>;
  onDismissInflow(
    item: ProjectInflowItem,
    input?: { reason?: string; replyToSource?: boolean; markSeen?: boolean },
  ): Promise<void>;
  onRetryInflowAnalysis(item: ProjectInflowItem): Promise<void>;
  onReviewInflowChange?(item: ProjectInflowItem): void;
};

export function ProjectsWorkspace({
  onPrepareTaskQuestion,
  scheduledWork,
  chatRouting,
  workspaces,
  goals,
  projects,
  weeklyReport,
  weeklyReportHistory,
  tasks,
  reports,
  reportsLoading,
  reportsSaving,
  reportsError,
  webhooks,
  webhookDeliveries,
  itsmConnection,
  googleChatAccountsAvailable,
  googleChatAccounts,
  googleChatAccountsLoadFailed,
  googleChatAuthorization,
  onReloadGoogleChatAccounts,
  googleChatSpaces,
  googleChatSources,
  projectInflowItems,
  selectedWorkspaceId,
  selectedProjectId,
  highlightedTaskId,
  highlightedTaskCompleted,
  completedHistoryRevision,
  onLoadCompletedTasks,
  highlightedInflowId,
  loaded,
  loading,
  webhookLoading,
  itsmLoading,
  inflowLoading,
  saving,
  error,
  weeklyReportError,
  onLoadReportEvidence,
  inflowError,
  itsmError,
  onSelectWorkspace,
  onSelectProject,
  onOpenGoalTask,
  onClearProject,
  onCreateProject,
  onCreateGoal,
  onUpdateGoal,
  onUpdateProject,
  onDeleteProject,
  onCreateTask,
  onCompleteTask,
  onUpdateTask,
  onDeleteTask,
  onCreateWeeklyReport,
  onUpdateReport,
  onFinalizeReport,
  onCreateWebhook,
  onUpdateWebhook,
  onTestWebhook,
  onDeleteWebhook,
  onOpenDeliveryHistory,
  onReloadItsmConnection,
  onConnectItsm,
  onConfirmItsm,
  onDisconnectItsm,
  onConnectGoogleChatAccount,
  onDisconnectGoogleChatAccount,
  onLoadGoogleChatSpaces,
  onCreateGoogleChatSource,
  onUpdateGoogleChatSourcePurpose,
  onDeleteGoogleChatSource,
  onSyncGoogleChatSource,
  onPromoteInflow,
  onDismissInflow,
  onRetryInflowAnalysis,
  onReviewInflowChange,
}: ProjectsWorkspaceProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [objective, setObjective] = useState("");
  const [nextAction, setNextAction] = useState("");
  const [managementMode, setManagementMode] =
    useState<Project["managementMode"]>("completion");
  const [reportingEnabled, setReportingEnabled] = useState(true);
  const [staleThresholdDays, setStaleThresholdDays] = useState("7");
  const [riskLevel, setRiskLevel] = useState("0");
  const [dueDate, setDueDate] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskFormOpen, setTaskFormOpen] = useState(false);
  const [directoryAccountsOpen, setDirectoryAccountsOpen] = useState(false);
  const [taskParentId, setTaskParentId] = useState("");
  const [formError, setFormError] = useState<string>();
  const [editingProjectId, setEditingProjectId] = useState<string>();
  const [selectedTaskId, setSelectedTaskId] = useState<string>();
  const [creatingTask, setCreatingTask] = useState(false);
  const [createdTask, setCreatedTask] = useState<Task>();
  const [preparingQuestion, setPreparingQuestion] = useState(false);
  const [questionError, setQuestionError] = useState<string>();
  const [editingTaskId, setEditingTaskId] = useState<string>();
  const [activeProjectTab, setActiveProjectTab] =
    useState<ProjectDetailTab>("tasks");
  const [restoreListFocus, setRestoreListFocus] = useState(false);
  const directoryAccountsRef = useRef<HTMLDivElement>(null);
  const directoryAccountsButton = useRef<HTMLButtonElement>(null);
  const taskFormInputRef = useRef<HTMLInputElement>(null);
  const taskFormToggleRef = useRef<HTMLButtonElement>(null);
  const projectListHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const workspaceTabsRef = useRef<HTMLDivElement>(null);
  const projectTabsRef = useRef<HTMLElement>(null);
  const projectFocusRequest = useRef<string | undefined>(undefined);
  const highlightedTaskRef = useRef<HTMLLIElement | null>(null);
  const initialLoading = loading && !loaded;
  const skeletonVisible = useDelayedSkeleton(initialLoading);
  const showingSkeleton = initialLoading || skeletonVisible;

  const selectedProject = projects.find(
    (project) => project.id === selectedProjectId,
  );
  const scopedGoalCount = goals.filter(
    (goal) => goal.workspaceId === selectedWorkspaceId,
  ).length;
  const selectedWeeklyReport = weeklyReport?.projects.find(
    (project) => project.projectId === selectedProjectId,
  );
  const selectedWeeklyHistory = weeklyReportHistory
    .map((snapshot) => {
      const project = snapshot.report.projects.find(
        (item) => item.projectId === selectedProjectId,
      );
      return project ? { snapshot, project } : undefined;
    })
    .filter(
      (
        item,
      ): item is {
        snapshot: WeeklyReportSnapshot;
        project: WeeklyProjectReport;
      } => item !== undefined,
    )
    .filter(
      (item) => item.snapshot.report.periodStart !== weeklyReport?.periodStart,
    );
  const openTasks = tasks.filter((task) => task.status === "open");
  const projectTaskListRef = useRef<HTMLUListElement>(null);
  const preparedTask = prepareProjectTaskReview(
    openTasks.filter((task) => task.projectId === selectedProject?.id),
    new Date(),
  );
  const rootOpenTasks = openTasks.filter((task) => !task.parentTaskId);
  const openTaskRows = taskHierarchyRows(openTasks);
  const inflowAttentionTotal = projectInflowAttentionCount(projectInflowItems);
  const connectionTotal =
    projectConnectionCount(webhooks, itsmConnection) +
    googleChatSources.filter((source) => source.enabled).length;
  const projectChatProps = {
    accountsAvailable: googleChatAccountsAvailable,
    accounts: googleChatAccounts,
    accountAuthorization: googleChatAuthorization,
    accountLoadFailed: googleChatAccountsLoadFailed,
    onReloadAccounts: onReloadGoogleChatAccounts,
    spaces: googleChatSpaces,
    sources: googleChatSources,
    items: projectInflowItems,
    loading: inflowLoading,
    saving,
    problemMessage: inflowError,
    onConnectAccount: onConnectGoogleChatAccount,
    onDisconnectAccount: onDisconnectGoogleChatAccount,
    onLoadSpaces: onLoadGoogleChatSpaces,
    onCreateSource: onCreateGoogleChatSource,
    onUpdateSourcePurpose: onUpdateGoogleChatSourcePurpose,
    onDeleteSource: onDeleteGoogleChatSource,
    onSyncSource: onSyncGoogleChatSource,
    onPromote: onPromoteInflow,
    onDismiss: onDismissInflow,
    onRetryAnalysis: onRetryInflowAnalysis,
    onOpenDeliveryHistory,
    onReviewChange: onReviewInflowChange,
    onOpenTask: (taskId: string) => {
      if (!selectedProject) return;
      setActiveProjectTab("tasks");
      setSelectedTaskId(taskId);
      onOpenGoalTask(taskId, selectedProject.id);
    },
  };

  useEffect(() => {
    setTaskTitle("");
    setTaskParentId("");
    setTaskFormOpen(false);
    setDirectoryAccountsOpen(false);
    setCreatedTask(undefined);
    setQuestionError(undefined);
    setEditingProjectId(undefined);
    setSelectedTaskId(undefined);
    setEditingTaskId(undefined);
    setActiveProjectTab("tasks");
  }, [selectedProjectId]);

  useEffect(() => {
    if (directoryAccountsOpen)
      focusWorkspaceActionTarget(
        directoryAccountsRef.current?.querySelector("h3"),
      );
  }, [directoryAccountsOpen]);

  useEffect(() => {
    if (taskFormOpen) taskFormInputRef.current?.focus({ preventScroll: true });
  }, [taskFormOpen]);

  useEffect(() => {
    if (selectedProjectId || !restoreListFocus) return;
    projectListHeadingRef.current?.focus();
    setRestoreListFocus(false);
  }, [restoreListFocus, selectedProjectId]);

  useLayoutEffect(() => {
    if (!selectedProjectId || projectFocusRequest.current !== selectedProjectId)
      return;
    if (focusActiveProjectTab(projectTabsRef.current, { preventScroll: true })) {
      workspaceScrollport(workspaceTabsRef.current)?.scrollTo({ top: 0, behavior: "instant" });
      if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: "instant" });
      projectFocusRequest.current = undefined;
    }
  }, [selectedProjectId, showingSkeleton]);

  function selectProjectFromControl(projectId: string, keyboard: boolean) {
    projectFocusRequest.current = undefined;
    if (
      projectId !== selectedProjectId ||
      (keyboard && !focusActiveProjectTab(projectTabsRef.current))
    ) {
      projectFocusRequest.current = projectId;
    }
    onSelectProject(projectId);
  }

  useEffect(() => {
    if (highlightedTaskId) {
      setActiveProjectTab(highlightedTaskCompleted ? "activity" : "tasks");
      setSelectedTaskId(highlightedTaskId);
    }
  }, [highlightedTaskCompleted, highlightedTaskId, selectedProjectId]);

  useEffect(() => {
    if (!highlightedTaskId || activeProjectTab !== "tasks") return;
    const element = highlightedTaskRef.current;
    if (!element) return;
    element.scrollIntoView({
      block: "center",
      behavior: preferredScrollBehavior(),
    });
    element.focus({ preventScroll: true });
  }, [activeProjectTab, highlightedTaskId, tasks]);

  useEffect(() => {
    if (!highlightedInflowId) return;
    setActiveProjectTab("inflow");
    const frame = window.requestAnimationFrame(() => {
      const target = document.getElementById(
        `project-inflow-item-${highlightedInflowId}`,
      );
      if (!target) return;
      target.scrollIntoView({
        block: "center",
        behavior: preferredScrollBehavior(),
      });
      target.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [highlightedInflowId, projectInflowItems]);

  useEffect(() => {
    if (
      !formOpen &&
      !editingTaskId &&
      !selectedTaskId &&
      !taskFormOpen &&
      !directoryAccountsOpen
    )
      return;
    return registerMobileBackHandler(() => {
      if (editingTaskId) {
        setEditingTaskId(undefined);
        return true;
      }
      if (selectedTaskId) {
        setSelectedTaskId(undefined);
        return true;
      }
      if (formOpen) {
        setFormOpen(false);
        return true;
      }
      if (taskFormOpen) {
        setTaskFormOpen(false);
        taskFormToggleRef.current?.focus({ preventScroll: true });
        return true;
      }
      if (directoryAccountsOpen) {
        setDirectoryAccountsOpen(false);
        directoryAccountsButton.current?.focus({ preventScroll: true });
        return true;
      }
      return false;
    }, 80);
  }, [
    directoryAccountsOpen,
    editingTaskId,
    formOpen,
    selectedTaskId,
    taskFormOpen,
  ]);

  async function submitProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim()) {
      setFormError(copy.projects.titleRequired);
      return;
    }
    setFormError(undefined);
    try {
      await onCreateProject({
        title: title.trim(),
        objective: objective.trim() || undefined,
        managementMode,
        reportingEnabled,
        staleThresholdDays: Number(staleThresholdDays),
        riskLevel: Number(riskLevel),
        nextAction: nextAction.trim() || undefined,
        dueAt:
          managementMode === "completion" ? dateInputToIso(dueDate) : undefined,
      });
      setTitle("");
      setObjective("");
      setNextAction("");
      setManagementMode("completion");
      setReportingEnabled(true);
      setStaleThresholdDays("7");
      setRiskLevel("0");
      setDueDate("");
      setFormOpen(false);
    } catch {
      setFormError(copy.projects.projectSaveNotice);
    }
  }

  async function submitTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!taskTitle.trim() || saving || creatingTask) return;
    setCreatedTask(undefined);
    setCreatingTask(true);
    try {
      const task = await onCreateTask({
        title: taskTitle.trim(),
        parentTaskId: taskParentId || undefined,
      });
      setCreatedTask(task);
      setTaskTitle("");
      setTaskParentId("");
    } catch {
      setFormError(copy.projects.taskSaveNotice);
    } finally {
      setCreatingTask(false);
    }
  }

  return (
    <section
      className="projects-page projects-page--work-first"
      aria-busy={loading || saving}
      data-refreshing={loading && loaded}
      data-project-selected={Boolean(selectedProject)}
    >
      {!selectedProject && (
        <>
          <header className="projects-heading">
            <div>
              <h1>{copy.projects.title}</h1>
            </div>
            <div className="projects-heading__actions">
              <button
                ref={directoryAccountsButton}
                className="secondary-button focus-visible-control"
                type="button"
                aria-expanded={directoryAccountsOpen}
                aria-controls="projects-directory-accounts"
                onClick={() => setDirectoryAccountsOpen((open) => !open)}
              >
                <PlugZap aria-hidden="true" /> {copy.projects.manageAccounts}
              </button>
              <button
                className="primary-button focus-visible-control"
                type="button"
                onClick={() => setFormOpen((open) => !open)}
                aria-expanded={formOpen}
              >
                <Plus aria-hidden="true" />
                {copy.actions.createProject}
              </button>
            </div>
          </header>

          <div
            id="projects-directory-accounts"
            ref={directoryAccountsRef}
            hidden={!directoryAccountsOpen}
          >
            {directoryAccountsOpen && (
              <GoogleChatAccountSettings
                accounts={googleChatAccounts}
                available={googleChatAccountsAvailable}
                auth={googleChatAuthorization}
                loadFailed={googleChatAccountsLoadFailed}
                onReload={onReloadGoogleChatAccounts}
                connectedHere={new Map()}
                onConnect={onConnectGoogleChatAccount}
                onDisconnect={onDisconnectGoogleChatAccount}
              />
            )}
          </div>
        </>
      )}

      {(workspaces.length > 0 || showingSkeleton) && (
        <div
          ref={workspaceTabsRef}
          className="workspace-tabs"
          role="tablist"
          aria-label={copy.projects.scopeLabel}
        >
          {workspaces.length > 0 ? (
            workspaces.map((workspace) => {
              const selected = workspace.id === selectedWorkspaceId;
              return (
                <button
                  className="workspace-tabs__button focus-visible-control"
                  data-active={selected}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  key={workspace.id}
                  onClick={() => onSelectWorkspace(workspace.id)}
                >
                  <BriefcaseBusiness aria-hidden="true" />
                  {workspace.name}
                </button>
              );
            })
          ) : (
            <WorkspaceTabsSkeleton visible={skeletonVisible} />
          )}
        </div>
      )}

      {!selectedProject && scheduledWork}

      {(error || formError) && (
        <p className="inline-alert" role="alert">
          {formError || error}
        </p>
      )}

      {formOpen && !selectedProject && (
        <form
          className="project-create-form"
          onSubmit={(event) => void submitProject(event)}
        >
          <div className="project-create-form__heading">
            <div>
              <h2>{copy.projects.createTitle}</h2>
              <p>{copy.projects.createDescription}</p>
            </div>
          </div>
          <label htmlFor="project-title">
            <span>{copy.projects.projectNameLabel}</span>
            <input
              id="project-title"
              autoFocus
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              disabled={saving}
              maxLength={200}
              placeholder={copy.projects.projectNameHint}
            />
          </label>
          <label htmlFor="project-objective">
            <span>{copy.projects.objectiveLabel}</span>
            <textarea
              id="project-objective"
              value={objective}
              onChange={(event) => setObjective(event.target.value)}
              disabled={saving}
              maxLength={10000}
              placeholder={copy.projects.objectiveHint}
              rows={3}
            />
          </label>
          <label htmlFor="project-next-action">
            <span>{copy.projects.nextActionLabel}</span>
            <input
              id="project-next-action"
              value={nextAction}
              onChange={(event) => setNextAction(event.target.value)}
              disabled={saving}
              maxLength={500}
              placeholder={copy.projects.nextActionHint}
            />
          </label>
          <div className="project-management-fields">
            <label htmlFor="project-management-mode">
              {copy.projects.managementModeLabel}
            </label>
            <label className="project-reporting-toggle">
              <input
                type="checkbox"
                aria-label={copy.projects.weeklyReportingLabel}
                checked={reportingEnabled}
                onChange={(event) => setReportingEnabled(event.target.checked)}
                disabled={saving}
              />
              <span>{copy.projects.weeklyReportingLabel}</span>
              <small>{copy.projects.weeklyReportingDescription}</small>
            </label>
            <select
              id="project-management-mode"
              value={managementMode}
              onChange={(event) => {
                const nextMode = event.target
                  .value as Project["managementMode"];
                setManagementMode(nextMode);
                if (nextMode === "operation") setDueDate("");
              }}
              disabled={saving}
            >
              <option value="completion">
                {copy.projects.managementModes.completion}
              </option>
              <option value="operation">
                {copy.projects.managementModes.operation}
              </option>
            </select>
            <small>
              {copy.projects.managementModeDescription[managementMode]}
            </small>
            {managementMode === "operation" && (
              <label htmlFor="project-stale-threshold">
                <span>{copy.projects.staleThresholdLabel}</span>
                <select
                  id="project-stale-threshold"
                  value={staleThresholdDays}
                  onChange={(event) =>
                    setStaleThresholdDays(event.target.value)
                  }
                  disabled={saving}
                >
                  {[3, 5, 7, 14, 30].map((days) => (
                    <option value={days} key={days}>
                      {copy.projects.staleThresholdOption(days)}
                    </option>
                  ))}
                </select>
                <small>{copy.projects.staleThresholdDescription}</small>
              </label>
            )}
          </div>
          <div className="project-create-form__split">
            <label htmlFor="project-risk-level">
              <span>{copy.projects.riskLabel}</span>
              <select
                id="project-risk-level"
                value={riskLevel}
                onChange={(event) => setRiskLevel(event.target.value)}
                disabled={saving}
              >
                <option value="0">{copy.projects.riskLevels[0]}</option>
                <option value="1">{copy.projects.riskLevels[1]}</option>
                <option value="2">{copy.projects.riskLevels[2]}</option>
                <option value="3">{copy.projects.riskLevels[3]}</option>
              </select>
            </label>
            {managementMode === "completion" && (
              <label htmlFor="project-due-date">
                <span>{copy.projects.dueDateLabel}</span>
                <input
                  id="project-due-date"
                  type="date"
                  value={dueDate}
                  onInput={(event) => setDueDate(event.currentTarget.value)}
                  disabled={saving}
                />
              </label>
            )}
          </div>
          <div className="project-create-form__actions">
            <button
              className="secondary-button focus-visible-control"
              type="button"
              disabled={saving}
              onClick={() => setFormOpen(false)}
            >
              {copy.actions.cancel}
            </button>
            <button
              className="primary-button focus-visible-control"
              type="submit"
              disabled={saving}
            >
              {saving ? copy.actions.saving : copy.actions.createProject}
            </button>
          </div>
        </form>
      )}

      <div
        className="projects-layout"
        data-project-selected={Boolean(selectedProject)}
        data-empty={!showingSkeleton && projects.length === 0}
      >
        {!showingSkeleton && projects.length === 0 && !formOpen && (
          <section
            className="projects-zero-state"
            aria-labelledby="projects-zero-state-title"
          >
            <span className="projects-zero-state__icon" aria-hidden="true">
              <FolderKanban />
            </span>
            <div>
              <h2 id="projects-zero-state-title">{copy.projects.emptyTitle}</h2>
              <p>{copy.projects.emptyDescription}</p>
            </div>
            <button
              className="primary-button focus-visible-control"
              type="button"
              onClick={() => setFormOpen(true)}
            >
              <Plus aria-hidden="true" />
              {copy.actions.createProject}
            </button>
          </section>
        )}
        {!selectedProject && (
          <section
            className="projects-list"
            aria-labelledby="projects-list-title"
          >
            <div className="projects-section-heading">
              <div>
                <h2
                  id="projects-list-title"
                  ref={projectListHeadingRef}
                  tabIndex={-1}
                >
                  {copy.projects.listTitle}
                </h2>
              </div>
              {!showingSkeleton && (
                <span>{copy.projects.projectCount(projects.length)}</span>
              )}
            </div>
            <div className="projects-surface">
              {showingSkeleton ? (
                <ProjectListSkeleton rows={4} visible={skeletonVisible} />
              ) : projects.length ? (
                <ul className="project-list">
                  {projects.map((project) => (
                    <li key={project.id}>
                      <button
                        className="project-list__item focus-visible-control"
                        data-active={project.id === selectedProjectId}
                        type="button"
                        onClick={(event) => {
                          setEditingProjectId(undefined);
                          selectProjectFromControl(
                            project.id,
                            event.detail === 0,
                          );
                        }}
                      >
                        <span className="project-list__main">
                          <strong>{project.title}</strong>
                        </span>
                        <span className="project-list__meta">
                          {project.managementMode === "completion" ? (
                            <>
                              <span>
                                {copy.projects.projectProgress(
                                  project.progressPercent,
                                )}
                              </span>
                              <span
                                className="project-list__progress"
                                role="progressbar"
                                aria-label={copy.projects.projectProgress(
                                  project.progressPercent,
                                )}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuenow={Math.max(
                                  0,
                                  Math.min(100, project.progressPercent),
                                )}
                              >
                                <span
                                  style={{
                                    width: `${Math.round(Math.max(0, Math.min(100, project.progressPercent)))}%`,
                                  }}
                                />
                              </span>
                            </>
                          ) : (
                            <span>
                              {copy.projects.operationSummary(
                                project.openTaskCount,
                                project.backlogDelta,
                              )}
                            </span>
                          )}
                        </span>
                        <ChevronRight
                          className="project-list__arrow"
                          aria-hidden="true"
                        />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptySurface
                  title={copy.projects.emptyTitle}
                  description={copy.projects.emptyDescription}
                />
              )}
            </div>
          </section>
        )}

        {selectedProject && (
          <section
            className="project-detail"
            data-workspace-focus-scope
            aria-labelledby="project-detail-title"
          >
            {showingSkeleton ? (
              <div className="project-detail__panel">
                <ProjectDetailSkeleton visible={skeletonVisible} />
              </div>
            ) : selectedProject ? (
              <>
                <button
                  className="project-detail__back focus-visible-control"
                  type="button"
                  onClick={() => {
                    setRestoreListFocus(true);
                    onClearProject();
                  }}
                >
                  <ArrowLeft aria-hidden="true" />
                  {copy.projects.backToList}
                </button>
                <section className="project-detail__overview project-detail__work-header">
                  <div className="project-detail__heading">
                    <div>
                      <h1 id="project-detail-title">{selectedProject.title}</h1>
                      <span>
                        {statusLabel(selectedProject.status)} ·{" "}
                        {
                          copy.projects.managementModes[
                            selectedProject.managementMode
                          ]
                        }
                      </span>
                    </div>
                    <div className="project-detail__heading-actions">
                      {selectedProject.riskLevel > 0 && (
                        <span
                          className="project-risk"
                          data-risk={selectedProject.riskLevel}
                        >
                          <CircleAlert aria-hidden="true" />
                          {riskLabel(selectedProject.riskLevel)}
                        </span>
                      )}
                      <button
                        className="secondary-button project-detail__edit-button focus-visible-control"
                        type="button"
                        aria-label={copy.projects.editProject}
                        disabled={saving}
                        onClick={() => {
                          setFormError(undefined);
                          setEditingProjectId(selectedProject.id);
                        }}
                      >
                        <Pencil aria-hidden="true" />
                        <span>{copy.projects.editProject}</span>
                      </button>
                    </div>
                  </div>
                  <details className="project-goals-drawer project-overview-disclosure">
                    <summary className="focus-visible-control">
                      <strong>{copy.projects.overviewDisclosure}</strong>
                      <ChevronRight aria-hidden="true" />
                    </summary>
                    <div className="projects-secondary-tools__body">
                      <p>
                        {selectedProject.objective ||
                          copy.projects.objectiveEmpty}
                      </p>
                      <div
                        className="project-next-action"
                        data-has-next-action={Boolean(
                          selectedProject.nextAction,
                        )}
                      >
                        <span>{copy.projects.nextActionLabel}</span>
                        <strong>
                          {selectedProject.nextAction ||
                            copy.projects.noNextAction}
                        </strong>
                      </div>
                      <div
                        className="project-detail__secondary"
                        data-mobile-expanded="true"
                      >
                        <div
                          className="project-detail__meta"
                          aria-label={copy.projects.currentStateLabel}
                        >
                          <span>
                            <strong>{copy.projects.statusLabel}</strong>
                            {statusLabel(selectedProject.status)}
                          </span>
                          <span>
                            <strong>{copy.projects.managementModeLabel}</strong>
                            {
                              copy.projects.managementModes[
                                selectedProject.managementMode
                              ]
                            }
                          </span>
                          {selectedProject.managementMode === "completion" ? (
                            <span>
                              <CalendarDays aria-hidden="true" />
                              <strong>{copy.projects.dueDateLabel}</strong>
                              {formatDueDate(selectedProject.dueAt)}
                            </span>
                          ) : (
                            <span>
                              <strong>
                                {copy.projects.staleThresholdLabel}
                              </strong>
                              {copy.projects.staleThresholdOption(
                                selectedProject.staleThresholdDays,
                              )}
                            </span>
                          )}
                        </div>
                        {selectedProject.managementMode === "completion" ? (
                          <CompletionProjectProgress
                            project={selectedProject}
                          />
                        ) : (
                          <OperationProjectHealth project={selectedProject} />
                        )}
                      </div>
                    </div>
                  </details>
                  {scheduledWork}
                  {editingProjectId === selectedProject.id ? (
                    <ProjectEditForm
                      key={`${selectedProject.id}:${selectedProject.version}`}
                      project={selectedProject}
                      saving={saving}
                      onSave={async (input) => {
                        setFormError(undefined);
                        try {
                          await onUpdateProject(selectedProject, input);
                          setEditingProjectId(undefined);
                        } catch {
                          setFormError(copy.projects.projectUpdateNotice);
                        }
                      }}
                      onDelete={async () => {
                        await onDeleteProject(selectedProject);
                        setRestoreListFocus(true);
                      }}
                    />
                  ) : null}
                </section>
                <nav
                  ref={projectTabsRef}
                  className="project-detail-tabs"
                  role="tablist"
                  aria-label={copy.projects.detailTabsLabel}
                >
                  {PROJECT_DETAIL_TABS.map((tab) => (
                    <ProjectDetailTabButton
                      key={tab}
                      id={tab}
                      active={activeProjectTab === tab}
                      label={copy.projects.detailTabs[tab]}
                      mobileLabel={copy.projects.detailTabsMobile[tab]}
                      count={
                        {
                          tasks: openTasks.length,
                          inflow: inflowAttentionTotal,
                          weekly: selectedWeeklyReport ? 1 : 0,
                          activity: selectedProject.completedTaskCount,
                          integrations: connectionTotal,
                        }[tab]
                      }
                      onSelect={setActiveProjectTab}
                    />
                  ))}
                </nav>
                {activeProjectTab === "tasks" && (
                  <div
                    className="project-detail__tasks"
                    role="tabpanel"
                    aria-label={copy.projects.detailTabs.tasks}
                  >
                    <div className="projects-section-heading">
                      <div>
                        <h3>{copy.projects.workItemsTitle}</h3>
                      </div>
                      <button
                        ref={taskFormToggleRef}
                        className="secondary-button focus-visible-control"
                        type="button"
                        aria-expanded={taskFormOpen}
                        aria-controls="project-add-task"
                        disabled={
                          saving || selectedProject.status === "completed"
                        }
                        onClick={() => setTaskFormOpen((open) => !open)}
                      >
                        {taskFormOpen ? (
                          <X aria-hidden="true" />
                        ) : (
                          <Plus aria-hidden="true" />
                        )}
                        {taskFormOpen
                          ? copy.actions.cancel
                          : copy.projects.addProjectTaskAction}
                      </button>
                    </div>
                    {taskFormOpen && (
                      <form
                        id="project-add-task"
                        className="project-task-form"
                        aria-busy={creatingTask}
                        onSubmit={(event) => void submitTask(event)}
                      >
                        <label className="sr-only" htmlFor="project-task-title">
                          {copy.projects.workItemLabel}
                        </label>
                        <input
                          ref={taskFormInputRef}
                          id="project-task-title"
                          value={taskTitle}
                          onChange={(event) => setTaskTitle(event.target.value)}
                          disabled={
                            saving || selectedProject.status === "completed"
                          }
                          maxLength={200}
                          placeholder={copy.projects.workItemHint}
                        />
                        <label
                          className="sr-only"
                          htmlFor="project-task-parent"
                        >
                          {copy.projects.parentTaskLabel}
                        </label>
                        <select
                          id="project-task-parent"
                          value={taskParentId}
                          disabled={
                            saving || selectedProject.status === "completed"
                          }
                          onChange={(event) =>
                            setTaskParentId(event.target.value)
                          }
                        >
                          <option value="">
                            {copy.projects.parentTaskNone}
                          </option>
                          {rootOpenTasks.map((task) => (
                            <option value={task.id} key={task.id}>
                              {task.title}
                            </option>
                          ))}
                        </select>
                        <button
                          className="secondary-button focus-visible-control"
                          type="submit"
                          disabled={
                            saving ||
                            selectedProject.status === "completed" ||
                            !taskTitle.trim()
                          }
                        >
                          {creatingTask && (
                            <span
                              className="button-spinner"
                              aria-hidden="true"
                            />
                          )}
                          {creatingTask
                            ? actionCopy.directSaving
                            : copy.actions.addWorkItem}
                        </button>
                      </form>
                    )}
                    {createdTask?.projectId === selectedProject.id && (
                      <div className="project-question-action">
                        <span>{createdTask.title}</span>
                        <button
                          type="button"
                          className="text-button focus-visible-control"
                          onClick={() => {
                            setSelectedTaskId(createdTask.id);
                            focusWorkspaceActionTarget(
                              projectTaskListRef.current?.querySelector<HTMLButtonElement>(
                                `[data-quick-task="${CSS.escape(createdTask.id)}"] [data-quick-task-select]`,
                              ),
                            );
                          }}
                        >
                          {actionCopy.openTask}
                        </button>
                      </div>
                    )}
                    {preparedTask && !loading && !editingTaskId && (
                      <>
                        <WorkspaceNextAction
                          kind="project"
                          icon={ListTodo}
                          reason={
                            nextActionCopy.projectReasons[preparedTask.reason]
                          }
                          detail={
                            preparedTask.task.workflowState === "waiting" &&
                            preparedTask.task.waitingReason
                              ? `${preparedTask.task.title} · ${preparedTask.task.waitingReason}`
                              : preparedTask.task.title
                          }
                          action={nextActionCopy.openTask}
                          disabled={saving}
                          onOpen={() => {
                            const id = preparedTask.task.id;
                            setSelectedTaskId(id);
                            focusWorkspaceActionTarget(
                              projectTaskListRef.current?.querySelector<HTMLButtonElement>(
                                `[data-quick-task="${CSS.escape(id)}"] [data-quick-task-select]`,
                              ),
                            );
                          }}
                        />
                        {selectedTaskId === preparedTask.task.id &&
                          onPrepareTaskQuestion && (
                            <div className="project-question-action">
                              <button
                                type="button"
                                className="secondary-button focus-visible-control"
                                disabled={saving || preparingQuestion}
                                onClick={() => {
                                  setPreparingQuestion(true);
                                  setQuestionError(undefined);
                                  void onPrepareTaskQuestion(
                                    selectedProject.title,
                                    preparedTask.task,
                                  )
                                    .then((prepared) => {
                                      if (!prepared)
                                        setQuestionError(
                                          actionCopy.projectQuestionProblem,
                                        );
                                    })
                                    .catch(() =>
                                      setQuestionError(
                                        actionCopy.projectQuestionProblem,
                                      ),
                                    )
                                    .finally(() => setPreparingQuestion(false));
                                }}
                              >
                                {preparingQuestion
                                  ? actionCopy.preparingProjectQuestion
                                  : actionCopy.prepareProjectQuestion}
                              </button>
                              {questionError && (
                                <p role="alert">{questionError}</p>
                              )}
                            </div>
                          )}
                      </>
                    )}
                    {openTaskRows.length ? (
                      <ul
                        className="project-task-list"
                        ref={projectTaskListRef}
                      >
                        {openTaskRows.map(({ task, depth, childCount }) => (
                          <li
                            key={task.id}
                            data-task-depth={depth}
                            data-quick-task={task.id}
                            data-quick-completable={!saving && childCount === 0}
                            ref={
                              highlightedTaskId === task.id
                                ? highlightedTaskRef
                                : undefined
                            }
                            data-highlighted={highlightedTaskId === task.id}
                            tabIndex={
                              highlightedTaskId === task.id ? -1 : undefined
                            }
                          >
                            <TaskSelectionControl
                              title={task.title}
                              className="project-task-list__complete focus-visible-control"
                              disabled={saving || childCount > 0}
                              busy={false}
                              hint={
                                childCount > 0
                                  ? copy.projects.completeChildrenFirst
                                  : undefined
                              }
                              onComplete={() => onCompleteTask(task)}
                            />
                            <button
                              className="project-task-list__content focus-visible-control"
                              type="button"
                              data-quick-task-select
                              aria-expanded={selectedTaskId === task.id}
                              onClick={() =>
                                setSelectedTaskId((current) =>
                                  current === task.id ? undefined : task.id,
                                )
                              }
                            >
                              <span className="project-task-list__details">
                                <strong>{task.title} </strong>
                                <span>
                                  {taskMeta(task)}
                                  {childCount > 0 &&
                                    ` · ${copy.projects.subtaskCount(childCount)}`}
                                </span>
                              </span>
                              <span
                                className="project-task-list__assignee"
                                data-assigned={Boolean(task.assigneeName)}
                                data-assignee={task.assigneeName ?? ""}
                              >
                                {copy.projects.taskAssignee(
                                  task.assigneeName ?? undefined,
                                )}
                              </span>
                            </button>
                            <button
                              className="project-task-list__edit focus-visible-control"
                              type="button"
                              data-quick-task-edit
                              aria-expanded={editingTaskId === task.id}
                              aria-label={
                                editingTaskId === task.id
                                  ? copy.actions.cancel
                                  : copy.projects.editWorkItem(task.title)
                              }
                              onClick={() => {
                                if (editingTaskId === task.id) {
                                  setEditingTaskId(undefined);
                                  return;
                                }
                                setSelectedTaskId(task.id);
                                setEditingTaskId(task.id);
                              }}
                            >
                              {editingTaskId === task.id ? (
                                <X aria-hidden="true" />
                              ) : (
                                <Pencil aria-hidden="true" />
                              )}
                            </button>
                            {selectedTaskId === task.id &&
                              editingTaskId !== task.id && (
                                <TaskDetail
                                  task={task}
                                  linkedInflow={projectInflowItems.find(
                                    (item) => item.promotedTaskId === task.id,
                                  )}
                                  parentTask={tasks.find(
                                    (item) => item.id === task.parentTaskId,
                                  )}
                                />
                              )}
                            {editingTaskId === task.id && (
                              <TaskEditForm
                                task={task}
                                parentCandidates={rootOpenTasks.filter(
                                  (item) => item.id !== task.id,
                                )}
                                saving={saving}
                                onCancel={() => setEditingTaskId(undefined)}
                                onSave={async (input) => {
                                  await onUpdateTask(task, input);
                                  setEditingTaskId(undefined);
                                }}
                                onDelete={() => onDeleteTask(task)}
                              />
                            )}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="project-detail__empty">
                        {copy.projects.workItemsEmpty}
                      </p>
                    )}
                    {selectedProject.status === "completed" && (
                      <p className="project-detail__empty">
                        {copy.projects.completedProjectNotice}
                      </p>
                    )}
                  </div>
                )}
                {activeProjectTab === "weekly" && (
                  <div
                    className="project-detail__tasks"
                    role="tabpanel"
                    aria-label={copy.projects.detailTabs.weekly}
                  >
                    <ProjectWeeklyReportPanel
                      key={selectedProject.id}
                      evidenceContext={
                        weeklyReport
                          ? `${selectedProject.id}:${weeklyReport.periodStart}:${weeklyReport.periodEnd}`
                          : selectedProject.id
                      }
                      onLoadEvidence={
                        onLoadReportEvidence && weeklyReport
                          ? (metric, after) =>
                              onLoadReportEvidence(
                                selectedProject.id,
                                metric,
                                weeklyReport.periodStart,
                                weeklyReport.periodEnd,
                                after,
                              )
                          : undefined
                      }
                      onOpenEvidenceTask={(task) => {
                        if (tasks.some((current) => current.id === task.id)) {
                          setSelectedTaskId(task.id);
                          setActiveProjectTab(
                            task.status === "completed" ? "activity" : "tasks",
                          );
                        } else onOpenGoalTask(task.id, selectedProject.id);
                      }}
                      project={selectedProject}
                      report={selectedWeeklyReport}
                      history={selectedWeeklyHistory}
                      reports={reports}
                      reportsLoading={reportsLoading}
                      reportsSaving={reportsSaving}
                      reportsError={reportsError}
                      error={weeklyReportError}
                      onOpenTasks={() => setActiveProjectTab("tasks")}
                      onOpenInflow={() => setActiveProjectTab("inflow")}
                      onCreateReport={() =>
                        selectedWorkspaceId
                          ? onCreateWeeklyReport(
                              selectedWorkspaceId,
                              selectedProject.id,
                            )
                          : Promise.resolve()
                      }
                      onUpdateReport={onUpdateReport}
                      onFinalizeReport={onFinalizeReport}
                    />
                  </div>
                )}
                {activeProjectTab === "activity" && (
                  <div
                    className="project-detail__tasks"
                    role="tabpanel"
                    aria-label={copy.projects.detailTabs.activity}
                  >
                    <ProjectCompletedHistory
                      key={`${selectedProject.id}:${highlightedTaskCompleted ? (highlightedTaskId ?? "") : ""}`}
                      projectId={selectedProject.id}
                      count={selectedProject.completedTaskCount}
                      revision={completedHistoryRevision}
                      anchorId={
                        highlightedTaskCompleted ? highlightedTaskId : undefined
                      }
                      onLoad={onLoadCompletedTasks}
                      renderRows={(completedTasks, refresh) => (
                        <ul className="project-task-list project-task-list--completed">
                          {completedTasks.map((task) => (
                            <li
                              key={task.id}
                              id={`project-completed-task-${task.id}`}
                              data-task-status="completed"
                            >
                              <button
                                className="project-task-list__complete focus-visible-control"
                                type="button"
                                disabled={saving}
                                aria-label={copy.projects.reopenTask(
                                  task.title,
                                )}
                                onClick={() =>
                                  void onUpdateTask(task, {
                                    title: task.title,
                                    notes: task.notes ?? undefined,
                                    assigneeName:
                                      task.assigneeName ?? undefined,
                                    status: "open",
                                    priority: task.priority,
                                    dueAt: task.dueAt ?? undefined,
                                  })
                                    .then(refresh)
                                    .catch(() => undefined)
                                }
                              >
                                <RotateCcw aria-hidden="true" />
                              </button>
                              <button
                                className="project-task-list__content focus-visible-control"
                                type="button"
                                aria-expanded={selectedTaskId === task.id}
                                onClick={() =>
                                  setSelectedTaskId((current) =>
                                    current === task.id ? undefined : task.id,
                                  )
                                }
                              >
                                <span className="project-task-list__details">
                                  <strong>{task.title} </strong>
                                  <span>
                                    {task.completedAt ? (
                                      <time dateTime={task.completedAt}>
                                        {new Intl.DateTimeFormat("ko-KR", {
                                          dateStyle: "medium",
                                          timeZone: "Asia/Seoul",
                                        }).format(
                                          new Date(task.completedAt),
                                        )}{" "}
                                        완료
                                      </time>
                                    ) : (
                                      copy.projects.completedTaskMeta(
                                        taskMeta(task),
                                      )
                                    )}
                                  </span>
                                </span>
                                <span
                                  className="project-task-list__assignee"
                                  data-assigned={Boolean(task.assigneeName)}
                                  data-assignee={task.assigneeName ?? ""}
                                >
                                  {copy.projects.taskAssignee(
                                    task.assigneeName ?? undefined,
                                  )}
                                </span>
                              </button>
                              <button
                                className="project-task-list__edit focus-visible-control"
                                type="button"
                                aria-label={copy.projects.editWorkItem(
                                  task.title,
                                )}
                                onClick={() => {
                                  setSelectedTaskId(task.id);
                                  setEditingTaskId(task.id);
                                }}
                              >
                                <Pencil aria-hidden="true" />
                              </button>
                              {selectedTaskId === task.id &&
                                editingTaskId !== task.id && (
                                  <TaskDetail
                                    task={task}
                                    linkedInflow={projectInflowItems.find(
                                      (item) => item.promotedTaskId === task.id,
                                    )}
                                  />
                                )}
                              {editingTaskId === task.id && (
                                <TaskEditForm
                                  task={task}
                                  parentCandidates={[
                                    ...rootOpenTasks,
                                    ...completedTasks.filter(
                                      (item) =>
                                        !item.parentTaskId &&
                                        item.id !== task.id,
                                    ),
                                  ]}
                                  saving={saving}
                                  onCancel={() => setEditingTaskId(undefined)}
                                  onSave={async (input) => {
                                    await onUpdateTask(task, input);
                                    setEditingTaskId(undefined);
                                    refresh();
                                  }}
                                  onDelete={async () => {
                                    await onDeleteTask(task);
                                    refresh();
                                  }}
                                />
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    />
                  </div>
                )}
                {activeProjectTab === "inflow" && (
                  <div
                    role="tabpanel"
                    aria-label={copy.projects.detailTabs.inflow}
                  >
                    <ProjectInflowPanel
                      key={selectedProject.id}
                      view="inbox"
                      onManageConnections={() => {
                        setActiveProjectTab("integrations");
                        focusWorkspaceActionTarget(
                          projectTabsRef.current?.querySelector(
                            '[data-project-tab="integrations"]',
                          ),
                        );
                      }}
                      {...projectChatProps}
                    />
                  </div>
                )}
                {activeProjectTab === "integrations" && (
                  <div
                    className="project-connections"
                    role="tabpanel"
                    aria-label={copy.projects.detailTabs.integrations}
                  >
                    <ProjectInflowPanel
                      key={selectedProject.id}
                      view="connections"
                      {...projectChatProps}
                    />
                    <details className="project-goals-drawer projects-secondary-tools">
                      <summary className="focus-visible-control">
                        <strong>{copy.projects.projectOtherConnections}</strong>
                        <ChevronRight aria-hidden="true" />
                      </summary>
                      <div className="projects-secondary-tools__body">
                        {chatRouting && (
                          <ProjectChatRoutingPanel
                            key={selectedProject.id}
                            baseUrl={chatRouting.baseUrl}
                            authenticate={chatRouting.authenticate}
                            projectId={selectedProject.id}
                            sources={googleChatSources}
                            webhooks={webhooks}
                          />
                        )}
                        <section
                          className="project-connections__group"
                          aria-labelledby="project-connections-input-title"
                        >
                          <header className="project-connections__heading">
                            <h3 id="project-connections-input-title">
                              {copy.projects.connectionsInputTitle}
                            </h3>
                            <p>{copy.projects.connectionsInputDescription}</p>
                          </header>
                          <ProjectItsmConnectionPanel
                            key={selectedProject.id}
                            snapshot={itsmConnection}
                            loading={itsmLoading}
                            saving={saving}
                            problemMessage={itsmError}
                            onReload={onReloadItsmConnection}
                            onConnect={onConnectItsm}
                            onConfirm={onConfirmItsm}
                            onDisconnect={onDisconnectItsm}
                          />
                        </section>
                        <section
                          className="project-connections__group"
                          aria-labelledby="project-connections-output-title"
                        >
                          <header className="project-connections__heading">
                            <h3 id="project-connections-output-title">
                              {copy.projects.connectionsOutputTitle}
                            </h3>
                            <p>{copy.projects.connectionsOutputDescription}</p>
                          </header>
                          <ProjectWebhookPanel
                            projectId={selectedProject.id}
                            webhooks={webhooks}
                            deliveries={webhookDeliveries}
                            loading={webhookLoading}
                            saving={saving}
                            onCreate={onCreateWebhook}
                            onUpdate={onUpdateWebhook}
                            onTest={onTestWebhook}
                            onDelete={onDeleteWebhook}
                            onOpenDeliveryHistory={onOpenDeliveryHistory}
                          />
                        </section>
                      </div>
                    </details>
                  </div>
                )}
              </>
            ) : (
              <div className="project-detail__panel project-detail__selection">
                <div className="empty-surface">
                  <div>
                    <strong>{copy.projects.selectTitle}</strong>
                    <p>{copy.projects.selectDescription}</p>
                  </div>
                </div>
              </div>
            )}
          </section>
        )}
      </div>
      {!selectedProject && (
        <div className="projects-secondary-tools__body">
          {(weeklyReport || weeklyReportError) && projects.length > 0 && (
            <WeeklyWorkspaceOverview
              key={selectedWorkspaceId}
              report={weeklyReport}
              error={weeklyReportError}
              onSelectProject={selectProjectFromControl}
            />
          )}
          <details className="project-goals-drawer">
            <summary className="focus-visible-control">
              <span>
                <strong>{copy.projects.goalsSummary}</strong>
                <small>
                  {copy.projects.goalsSummaryDescription(scopedGoalCount)}
                </small>
              </span>
              <ChevronRight aria-hidden="true" />
            </summary>
            <GoalsPanel
              goals={goals}
              projects={projects}
              workspaceId={selectedWorkspaceId}
              saving={saving}
              onCreate={onCreateGoal}
              onUpdate={onUpdateGoal}
              onOpenTask={onOpenGoalTask}
              onOpenProject={onSelectProject}
            />
          </details>
        </div>
      )}
    </section>
  );
}

export function projectConnectionCount(
  webhooks: ProjectWebhook[],
  itsmConnection: ProjectItsmConnectionSnapshot | undefined,
): number {
  return webhooks.length + (itsmConnection?.item?.enabled === true ? 1 : 0);
}

function ProjectDetailTabButton({
  id,
  active,
  label,
  mobileLabel,
  count,
  onSelect,
}: {
  id: ProjectDetailTab;
  active: boolean;
  label: string;
  mobileLabel: string;
  count: number;
  onSelect(tab: ProjectDetailTab): void;
}) {
  return (
    <button
      className="project-detail-tabs__button focus-visible-control"
      data-active={active}
      data-project-tab={id}
      type="button"
      role="tab"
      aria-label={count > 0 ? `${label} ${count}` : label}
      aria-selected={active}
      tabIndex={active ? 0 : -1}
      onClick={(event) => {
        onSelect(id);
        event.currentTarget.scrollIntoView({
          behavior: preferredScrollBehavior(),
          block: "nearest",
          inline: "center",
        });
      }}
      onKeyDown={(event) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
          return;
        }
        event.preventDefault();
        const currentIndex = PROJECT_DETAIL_TABS.indexOf(id);
        const nextIndex =
          event.key === "Home"
            ? 0
            : event.key === "End"
              ? PROJECT_DETAIL_TABS.length - 1
              : (currentIndex +
                  (event.key === "ArrowRight" ? 1 : -1) +
                  PROJECT_DETAIL_TABS.length) %
                PROJECT_DETAIL_TABS.length;
        const nextTab = PROJECT_DETAIL_TABS[nextIndex];
        onSelect(nextTab);
        const buttons =
          event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
            '[role="tab"]',
          );
        buttons?.[nextIndex]?.focus();
        buttons?.[nextIndex]?.scrollIntoView({
          behavior: preferredScrollBehavior(),
          block: "nearest",
          inline: "center",
        });
      }}
    >
      <span className="project-detail-tabs__label">{label}</span>
      <span className="project-detail-tabs__mobile-label">{mobileLabel}</span>
      {count > 0 && <small>{count}</small>}
    </button>
  );
}

export function taskHierarchyRows(
  tasks: Task[],
): Array<{ task: Task; depth: 0 | 1; childCount: number }> {
  const taskIds = new Set(tasks.map((task) => task.id));
  const roots = tasks.filter(
    (task) => !task.parentTaskId || !taskIds.has(task.parentTaskId),
  );
  const childrenByParent = new Map<string, Task[]>();
  for (const task of tasks) {
    if (!task.parentTaskId || !taskIds.has(task.parentTaskId)) continue;
    const children = childrenByParent.get(task.parentTaskId) ?? [];
    children.push(task);
    childrenByParent.set(task.parentTaskId, children);
  }
  return roots.flatMap((task) => {
    const children = childrenByParent.get(task.id) ?? [];
    return [
      { task, depth: 0 as const, childCount: children.length },
      ...children.map((child) => ({
        task: child,
        depth: 1 as const,
        childCount: 0,
      })),
    ];
  });
}

function focusActiveProjectTab(tabs: HTMLElement | null, options?: FocusOptions) {
  const tab = tabs?.querySelector<HTMLButtonElement>(
    '[role="tab"][aria-selected="true"]',
  );
  tab?.focus(options);
  return Boolean(tab && document.activeElement === tab);
}

function WeeklyWorkspaceOverview({
  report,
  error,
  onSelectProject,
}: {
  report: WeeklyReport | undefined;
  error: string | undefined;
  onSelectProject(projectId: string, keyboard: boolean): void;
}) {
  if (!report) {
    return error ? (
      <p className="inline-alert" role="status">
        {error}
      </p>
    ) : null;
  }
  return (
    <details className="project-weekly-overview project-weekly-overview--disclosure">
      <summary className="focus-visible-control">
        <span className="project-weekly-overview__summary">
          <strong>{copy.projects.weeklyReportTitle}</strong>
          <small>
            {copy.projects.weeklyReportSummary(
              report.createdTaskCount,
              report.completedTaskCount,
              report.backlogDelta,
            )}
          </small>
        </span>
        <span className="project-weekly-overview__period">
          {formatWeeklyPeriod(report.periodStart, report.periodEnd)}
        </span>
        <ChevronRight aria-hidden="true" />
      </summary>
      <div className="project-weekly-overview__body">
        <dl className="project-weekly-metrics">
          <WeeklyMetric
            label={copy.projects.operationMetrics.inflow}
            value={`${report.createdTaskCount}`}
          />
          <WeeklyMetric
            label={copy.projects.operationMetrics.completed}
            value={`${report.completedTaskCount}`}
          />
          <WeeklyMetric
            label={copy.projects.operationMetrics.backlog}
            value={copy.projects.backlogDelta(report.backlogDelta)}
            attention={report.backlogDelta > 0}
          />
          <WeeklyMetric
            label={copy.projects.operationMetrics.overdue}
            value={`${report.overdueTaskCount}`}
            attention={report.overdueTaskCount > 0}
          />
          <WeeklyMetric
            label={copy.projects.operationMetrics.stale}
            value={`${report.staleTaskCount}`}
            attention={report.staleTaskCount > 0}
          />
          <WeeklyMetric
            label={copy.projects.operationMetrics.unassigned}
            value={`${report.unassignedTaskCount}`}
            attention={report.unassignedTaskCount > 0}
          />
          <WeeklyMetric
            label={copy.projects.operationMetrics.chatAttention}
            value={`${report.actionableChatInflowCount ?? 0}`}
            attention={(report.actionableChatInflowCount ?? 0) > 0}
          />
          <WeeklyMetric
            label={copy.projects.operationMetrics.gmailAttention}
            value={`${report.actionableGmailInflowCount ?? 0}`}
            attention={(report.actionableGmailInflowCount ?? 0) > 0}
          />
        </dl>
        <div className="project-weekly-overview__projects">
          {report.projects.map((project) => (
            <button
              className="focus-visible-control"
              type="button"
              key={project.projectId}
              data-health={project.health}
              onClick={(event) =>
                onSelectProject(project.projectId, event.detail === 0)
              }
            >
              <span>
                <strong>{project.title}</strong>
                <small>
                  {copy.projects.weeklyProjectSummary(
                    project.completedTaskCount,
                    project.backlogDelta,
                  )}
                </small>
              </span>
              <span>{copy.projects.projectHealth[project.health]}</span>
              <ChevronRight aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>
    </details>
  );
}

function ProjectWeeklyReportPanel({
  evidenceContext,
  onLoadEvidence,
  onOpenEvidenceTask,
  project,
  report,
  history,
  reports,
  reportsLoading,
  reportsSaving,
  reportsError,
  error,
  onOpenTasks,
  onOpenInflow,
  onCreateReport,
  onUpdateReport,
  onFinalizeReport,
}: {
  evidenceContext: string;
  onLoadEvidence?(
    metric: ReportEvidenceMetric,
    after?: string,
  ): Promise<ReportEvidencePage>;
  onOpenEvidenceTask(task: Task): void;
  project: Project;
  report: WeeklyProjectReport | undefined;
  history: Array<{
    snapshot: WeeklyReportSnapshot;
    project: WeeklyProjectReport;
  }>;
  reports: Report[];
  reportsLoading: boolean;
  reportsSaving: boolean;
  reportsError: string | undefined;
  error: string | undefined;
  onOpenTasks(): void;
  onOpenInflow(): void;
  onCreateReport(): Promise<void>;
  onUpdateReport(
    report: Report,
    content: ProjectWeeklyReportContent,
  ): Promise<void>;
  onFinalizeReport(report: Report): Promise<void>;
}) {
  const latestReport = reports[0];
  const latestContent = latestReport?.content;
  const [evidenceMetric, setEvidenceMetric] = useState<ReportEvidenceMetric>();
  const openMetric = (metric: ReportEvidenceMetric) =>
    onLoadEvidence ? () => setEvidenceMetric(metric) : undefined;
  const [summaryDraft, setSummaryDraft] = useState(
    latestContent?.summary ?? "",
  );
  useEffect(() => {
    setSummaryDraft(latestContent?.summary ?? "");
  }, [latestReport?.id, latestReport?.version, latestContent?.summary]);

  if (!project.reportingEnabled) {
    return (
      <EmptySurface
        title={copy.projects.weeklyReportDisabledTitle}
        description={copy.projects.weeklyReportDisabledDescription}
      />
    );
  }
  if (!report) {
    return (
      <EmptySurface
        title={
          error
            ? copy.projects.weeklyReportLoadProblem
            : copy.projects.weeklyReportEmptyTitle
        }
        description={
          error
            ? copy.projects.weeklyReportLoadAction
            : copy.projects.weeklyReportEmptyDescription
        }
      />
    );
  }
  const focusItems = weeklyFocusItems(report);

  async function saveSummary(): Promise<void> {
    if (!latestReport || latestReport.status !== "draft" || !latestContent) {
      return;
    }
    await onUpdateReport(latestReport, {
      ...latestContent,
      summary: summaryDraft.trim(),
    });
  }

  return (
    <section className="project-weekly-report">
      <header>
        <div>
          <p>{copy.projects.weeklyReportEyebrow}</p>
          <h3>{copy.projects.weeklyReportProjectTitle(project.title)}</h3>
          <span>
            {copy.projects.weeklyProjectSummary(
              report.completedTaskCount,
              report.backlogDelta,
            )}
          </span>
        </div>
        <strong data-health={report.health}>
          {copy.projects.projectHealth[report.health]}
        </strong>
      </header>
      <dl className="project-weekly-metrics">
        <WeeklyMetric
          label={copy.projects.operationMetrics.inflow}
          value={`${report.createdTaskCount}`}
          onOpen={openMetric("created")}
        />
        <WeeklyMetric
          label={copy.projects.operationMetrics.completed}
          value={`${report.completedTaskCount}`}
          onOpen={openMetric("completed")}
        />
        <WeeklyMetric
          label={copy.projects.operationMetrics.backlog}
          value={copy.projects.backlogDelta(report.backlogDelta)}
          onOpen={openMetric("backlog")}
          attention={report.backlogDelta > 0}
        />
        <WeeklyMetric
          label={copy.projects.operationMetrics.overdue}
          value={`${report.overdueTaskCount}`}
          onOpen={openMetric("overdue")}
          attention={report.overdueTaskCount > 0}
        />
        <WeeklyMetric
          label={copy.projects.operationMetrics.stale}
          value={`${report.staleTaskCount}`}
          onOpen={openMetric("stale")}
          attention={report.staleTaskCount > 0}
        />
        <WeeklyMetric
          label={copy.projects.operationMetrics.unassigned}
          value={`${report.unassignedTaskCount}`}
          onOpen={openMetric("unassigned")}
          attention={report.unassignedTaskCount > 0}
        />
        <WeeklyMetric
          label={copy.projects.operationMetrics.cycleTime}
          value={copy.projects.cycleTime(report.averageCycleTimeHours)}
          onOpen={openMetric("completed")}
        />
        <WeeklyMetric
          label={copy.projects.operationMetrics.onTime}
          value={copy.projects.onTimeCompletion(
            report.onTimeCompletionPercent ?? undefined,
          )}
          attention={(report.onTimeCompletionPercent ?? 100) < 80}
          onOpen={openMetric("on_time")}
        />
      </dl>
      {onLoadEvidence && (
        <div className="report-evidence-controls">
          <button
            type="button"
            className="secondary-button focus-visible-control"
            onClick={() => setEvidenceMetric("waiting")}
          >
            응답 대기 · 사유 보기
          </button>
          <button
            type="button"
            className="secondary-button focus-visible-control"
            onClick={onOpenInflow}
          >
            현재 확인할 업무 대화 보기
          </button>
          <details>
            <summary>집계 기준 보기</summary>
            <p>
              신규·완료: 이번 주 월요일 0시부터 리포트 생성 시각까지. 남은 일:
              현재 미완료 일감. 기한 지남: 생성 시각보다 마감이 이른 미완료
              일감. 오래 변경되지 않은 일: 프로젝트의 정체 기준일을 넘긴 미완료
              일감. 평균 처리 시간: 이번 주 완료 일감의 등록부터 완료까지. 기한
              내 완료율: 마감일이 있는 이번 주 완료 일감 중 기한 안에 완료한
              비율.
            </p>
          </details>
        </div>
      )}
      {evidenceMetric && onLoadEvidence && (
        <ReportEvidencePanel
          key={evidenceContext}
          metric={evidenceMetric}
          onLoad={onLoadEvidence}
          onOpen={onOpenEvidenceTask}
          onClose={() => setEvidenceMetric(undefined)}
        />
      )}
      <div className="project-weekly-report__focus">
        <div>
          <strong>{copy.projects.weeklyFocusTitle}</strong>
          <span>{copy.projects.weeklyFocusDescription}</span>
        </div>
        <ul>
          {focusItems.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <button
          className="secondary-button focus-visible-control"
          type="button"
          onClick={onOpenTasks}
        >
          <ListTodo aria-hidden="true" />
          {copy.projects.weeklyOpenTasks}
        </button>
      </div>
      <section
        className="project-weekly-report__history"
        aria-labelledby="project-weekly-history-title"
      >
        <header>
          <div>
            <strong id="project-weekly-history-title">
              {copy.projects.weeklyHistoryTitle}
            </strong>
            <span>{copy.projects.weeklyHistoryDescription}</span>
          </div>
          <History aria-hidden="true" />
        </header>
        {history.length > 0 ? (
          <ul>
            {history.slice(0, 6).map(({ snapshot, project: item }) => (
              <li key={snapshot.id}>
                <time dateTime={snapshot.report.periodStart}>
                  {formatWeeklyPeriod(
                    snapshot.report.periodStart,
                    snapshot.report.periodEnd,
                  )}
                </time>
                <strong>
                  {copy.projects.weeklyProjectSummary(
                    item.completedTaskCount,
                    item.backlogDelta,
                  )}
                </strong>
                <span>
                  {copy.projects.weeklyHistoryAttention(
                    item.overdueTaskCount,
                    item.staleTaskCount,
                    item.unassignedTaskCount,
                  )}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p>{copy.projects.weeklyHistoryEmpty}</p>
        )}
      </section>
      <section
        className="project-report-document"
        aria-labelledby="project-report-document-title"
      >
        <header>
          <div>
            <strong id="project-report-document-title">
              {copy.projects.reportDocumentTitle}
            </strong>
            <span>{copy.projects.reportDocumentDescription}</span>
          </div>
          <button
            className="secondary-button focus-visible-control"
            type="button"
            disabled={reportsSaving || reportsLoading}
            onClick={() => void onCreateReport()}
          >
            <BarChart3 aria-hidden="true" />
            {latestReport
              ? copy.projects.reportRefresh
              : copy.projects.reportCreate}
          </button>
        </header>
        {reportsError && (
          <p className="inline-alert" role="alert">
            {reportsError}
          </p>
        )}
        {reportsLoading ? (
          <p className="project-detail__empty">{copy.projects.reportLoading}</p>
        ) : latestReport && latestContent ? (
          <div className="project-report-document__body">
            <div className="project-report-document__meta">
              <span data-status={latestReport.status}>
                {copy.projects.reportStatus[latestReport.status]}
              </span>
              <time dateTime={latestReport.updatedAt}>
                {new Date(latestReport.updatedAt).toLocaleString("ko-KR", {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
              </time>
            </div>
            <label className="project-report-document__summary">
              <span>{copy.projects.reportSummaryLabel}</span>
              <textarea
                id={`weekly-report-summary-${latestReport.id}`}
                value={summaryDraft}
                onChange={(event) => setSummaryDraft(event.target.value)}
                readOnly={latestReport.status !== "draft"}
                rows={3}
              />
            </label>
            <div className="project-report-document__metrics">
              {latestContent.metrics.map((metric) => (
                <span key={metric.key}>
                  <small>{metric.label}</small>
                  <strong>{metric.value ?? "-"}</strong>
                </span>
              ))}
            </div>
            <div className="project-report-document__focus">
              <strong>{copy.projects.reportFocusLabel}</strong>
              <ul>
                {latestContent.focus.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
            {latestReport.status === "draft" && (
              <div className="project-report-document__actions">
                <button
                  className="secondary-button focus-visible-control"
                  type="button"
                  disabled={reportsSaving || !summaryDraft.trim()}
                  onClick={() => void saveSummary()}
                >
                  {reportsSaving
                    ? copy.actions.saving
                    : copy.projects.reportSaveDraft}
                </button>
                <button
                  className="primary-button focus-visible-control"
                  type="button"
                  disabled={reportsSaving}
                  onClick={() => void onFinalizeReport(latestReport)}
                >
                  {copy.projects.reportFinalize}
                </button>
              </div>
            )}
          </div>
        ) : (
          <EmptySurface
            title={copy.projects.reportEmptyTitle}
            description={copy.projects.reportEmptyDescription}
          />
        )}
        {reports.length > 1 && (
          <details className="project-report-document__history">
            <summary className="focus-visible-control">
              {copy.projects.reportHistoryLabel}
            </summary>
            <ul>
              {reports.slice(1).map((item) => (
                <li key={item.id}>
                  <span>{item.title}</span>
                  <small>{copy.projects.reportStatus[item.status]}</small>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
    </section>
  );
}

function WeeklyMetric({
  onOpen,
  label,
  value,
  attention = false,
}: {
  onOpen?(): void;
  label: string;
  value: string;
  attention?: boolean;
}) {
  return (
    <div data-attention={attention}>
      <dt>{label}</dt>
      <dd>
        {onOpen ? (
          <button
            type="button"
            className="focus-visible-control"
            aria-label={`${label} 관련 일감 보기`}
            onClick={onOpen}
          >
            {value}
            <ChevronRight aria-hidden="true" />
          </button>
        ) : (
          value
        )}
      </dd>
    </div>
  );
}

function CompletionProjectProgress({ project }: { project: Project }) {
  return (
    <section
      className="project-progress"
      aria-labelledby="project-progress-title"
      data-health={project.health}
    >
      <div className="project-progress__heading">
        <div>
          <span id="project-progress-title">{copy.projects.progressTitle}</span>
          <strong>{copy.projects.projectHealth[project.health]}</strong>
        </div>
        <strong>
          {copy.projects.progressPercent(project.progressPercent)}
        </strong>
      </div>
      <div
        className="project-progress__track"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={project.progressPercent}
      >
        <span
          style={{
            width: `${Math.round(Math.max(0, Math.min(100, project.progressPercent)))}%`,
          }}
        />
      </div>
      <div className="project-progress__facts">
        <span>
          {copy.projects.progressSummary(
            project.completedTaskCount,
            project.totalTaskCount,
          )}
        </span>
        {project.overdueTaskCount > 0 && (
          <span data-attention="true">
            {copy.projects.overdueTaskCount(project.overdueTaskCount)}
          </span>
        )}
        {project.unassignedTaskCount > 0 && (
          <span>
            {copy.projects.unassignedTaskCount(project.unassignedTaskCount)}
          </span>
        )}
      </div>
    </section>
  );
}

function OperationProjectHealth({ project }: { project: Project }) {
  const metrics = [
    {
      label: copy.projects.operationMetrics.open,
      value: `${project.openTaskCount}`,
      attention: false,
    },
    {
      label: copy.projects.operationMetrics.inflow,
      value: `${project.weeklyCreatedTaskCount}`,
      attention: false,
    },
    {
      label: copy.projects.operationMetrics.completed,
      value: `${project.weeklyCompletedTaskCount}`,
      attention: false,
    },
    {
      label: copy.projects.operationMetrics.backlog,
      value: copy.projects.backlogDelta(project.backlogDelta),
      attention: project.backlogDelta > 0,
    },
    {
      label: copy.projects.operationMetrics.overdue,
      value: `${project.overdueTaskCount}`,
      attention: project.overdueTaskCount > 0,
    },
    {
      label: copy.projects.operationMetrics.stale,
      value: `${project.staleTaskCount}`,
      attention: project.staleTaskCount > 0,
    },
    {
      label: copy.projects.operationMetrics.cycleTime,
      value: copy.projects.cycleTime(project.averageCycleTimeHours),
      attention: false,
    },
    {
      label: copy.projects.operationMetrics.onTime,
      value: copy.projects.onTimeCompletion(
        project.onTimeCompletionPercent ?? undefined,
      ),
      attention: (project.onTimeCompletionPercent ?? 100) < 80,
    },
  ];
  return (
    <section
      className="project-operation-health"
      aria-labelledby="project-operation-health-title"
      data-health={project.health}
    >
      <header>
        <div>
          <span id="project-operation-health-title">
            {copy.projects.operationHealthTitle}
          </span>
          <strong>{copy.projects.projectHealth[project.health]}</strong>
        </div>
        <small>{copy.projects.operationPeriod}</small>
      </header>
      <dl>
        {metrics.map((metric) => (
          <div key={metric.label} data-attention={metric.attention}>
            <dt>{metric.label}</dt>
            <dd>{metric.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function ProjectEditForm({
  project,
  saving,
  onSave,
  onDelete,
}: {
  project: Project;
  saving: boolean;
  onSave(input: {
    title: string;
    objective?: string;
    status: Project["status"];
    managementMode: Project["managementMode"];
    reportingEnabled: boolean;
    staleThresholdDays: number;
    riskLevel: number;
    nextAction?: string;
    dueAt?: string;
  }): Promise<void>;
  onDelete(): Promise<void>;
}) {
  const [title, setTitle] = useState(project.title);
  const [objective, setObjective] = useState(project.objective ?? "");
  const [status, setStatus] = useState<Project["status"]>(project.status);
  const [managementMode, setManagementMode] = useState<
    Project["managementMode"]
  >(project.managementMode);
  const [reportingEnabled, setReportingEnabled] = useState(
    project.reportingEnabled,
  );
  const [staleThresholdDays, setStaleThresholdDays] = useState(
    String(project.staleThresholdDays),
  );
  const [riskLevel, setRiskLevel] = useState(String(project.riskLevel));
  const [nextAction, setNextAction] = useState(project.nextAction ?? "");
  const [dueDate, setDueDate] = useState(isoToDateInput(project.dueAt));
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string>();
  const deleteTriggerRef = useRef<HTMLButtonElement>(null);
  const deleteSafeActionRef = useRef<HTMLButtonElement>(null);
  const restoreDeleteTriggerRef = useRef(false);
  const busy = saving || deleting;

  useEffect(() => {
    const target = confirmingDelete
      ? deleteSafeActionRef.current
      : restoreDeleteTriggerRef.current
        ? deleteTriggerRef.current
        : undefined;
    if (!target) return;
    const frame = window.requestAnimationFrame(() => {
      target.focus();
      if (!confirmingDelete) restoreDeleteTriggerRef.current = false;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [confirmingDelete]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!title.trim()) {
      setError(copy.projects.titleRequired);
      return;
    }
    setError(undefined);
    await onSave({
      title: title.trim(),
      objective: objective.trim() || undefined,
      status,
      managementMode,
      reportingEnabled,
      staleThresholdDays: Number(staleThresholdDays),
      riskLevel: Number(riskLevel),
      nextAction: nextAction.trim() || undefined,
      dueAt:
        managementMode === "completion" ? dateInputToIso(dueDate) : undefined,
    });
  }

  async function removeProject() {
    if (saving || deleting) return;
    setDeleting(true);
    setError(undefined);
    try {
      await onDelete();
    } catch {
      setError(copy.projects.projectDeleteNotice);
      restoreDeleteTriggerRef.current = true;
      setConfirmingDelete(false);
      setDeleting(false);
    }
  }

  return (
    <form
      className="project-edit-form"
      aria-labelledby="project-edit-title"
      aria-busy={busy}
      onSubmit={(event) => void submit(event)}
    >
      <div className="project-edit-form__heading">
        <div>
          <h3 id="project-edit-title">{copy.projects.editTitle}</h3>
          <p>{copy.projects.editDescription}</p>
        </div>
      </div>
      {error && (
        <p className="inline-alert" role="alert">
          {error}
        </p>
      )}
      <label htmlFor="project-edit-name">
        <span>{copy.projects.projectNameLabel}</span>
        <input
          id="project-edit-name"
          value={title}
          maxLength={200}
          disabled={busy}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <label htmlFor="project-edit-objective">
        <span>{copy.projects.objectiveLabel}</span>
        <textarea
          id="project-edit-objective"
          value={objective}
          maxLength={10_000}
          rows={3}
          disabled={busy}
          onChange={(event) => setObjective(event.target.value)}
        />
      </label>
      <label htmlFor="project-edit-next-action">
        <span>{copy.projects.nextActionLabel}</span>
        <input
          id="project-edit-next-action"
          value={nextAction}
          maxLength={500}
          disabled={busy}
          onChange={(event) => setNextAction(event.target.value)}
        />
      </label>
      <div className="project-management-fields">
        <label htmlFor="project-edit-management-mode">
          {copy.projects.managementModeLabel}
        </label>
        <label className="project-reporting-toggle">
          <input
            type="checkbox"
            aria-label={copy.projects.weeklyReportingLabel}
            checked={reportingEnabled}
            disabled={busy}
            onChange={(event) => setReportingEnabled(event.target.checked)}
          />
          <span>{copy.projects.weeklyReportingLabel}</span>
          <small>{copy.projects.weeklyReportingDescription}</small>
        </label>
        <select
          id="project-edit-management-mode"
          value={managementMode}
          disabled={busy}
          onChange={(event) => {
            const nextMode = event.target.value as Project["managementMode"];
            setManagementMode(nextMode);
            if (nextMode === "operation") setDueDate("");
          }}
        >
          <option value="completion">
            {copy.projects.managementModes.completion}
          </option>
          <option value="operation">
            {copy.projects.managementModes.operation}
          </option>
        </select>
        {managementMode === "operation" && (
          <label htmlFor="project-edit-stale-threshold">
            <span>{copy.projects.staleThresholdLabel}</span>
            <select
              id="project-edit-stale-threshold"
              value={staleThresholdDays}
              disabled={busy}
              onChange={(event) => setStaleThresholdDays(event.target.value)}
            >
              {[3, 5, 7, 14, 30].map((days) => (
                <option value={days} key={days}>
                  {copy.projects.staleThresholdOption(days)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="project-edit-form__fields">
        <label htmlFor="project-edit-status">
          <span>{copy.projects.statusLabel}</span>
          <select
            id="project-edit-status"
            value={status}
            disabled={busy}
            onChange={(event) =>
              setStatus(event.target.value as Project["status"])
            }
          >
            <option value="active">{copy.projects.statuses.active}</option>
            <option value="paused">{copy.projects.statuses.paused}</option>
            <option value="completed">
              {copy.projects.statuses.completed}
            </option>
          </select>
        </label>
        <label htmlFor="project-edit-risk">
          <span>{copy.projects.riskLabel}</span>
          <select
            id="project-edit-risk"
            value={riskLevel}
            disabled={busy}
            onChange={(event) => setRiskLevel(event.target.value)}
          >
            {copy.projects.riskLevels.map((label, level) => (
              <option key={label} value={level}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {managementMode === "completion" && (
          <label htmlFor="project-edit-due-date">
            <span>{copy.projects.dueDateLabel}</span>
            <input
              id="project-edit-due-date"
              type="date"
              value={dueDate}
              disabled={busy}
              onInput={(event) => setDueDate(event.currentTarget.value)}
            />
          </label>
        )}
      </div>
      {confirmingDelete ? (
        <section
          className="project-edit-form__delete-confirmation"
          role="group"
          aria-label={copy.projects.deleteProjectTitle}
        >
          <div>
            <strong>{copy.projects.deleteProjectTitle}</strong>
            <p>{copy.projects.deleteProjectDescription}</p>
          </div>
          <div>
            <button
              ref={deleteSafeActionRef}
              className="secondary-button focus-visible-control"
              type="button"
              disabled={busy}
              onClick={() => {
                restoreDeleteTriggerRef.current = true;
                setConfirmingDelete(false);
              }}
            >
              {copy.projects.keepProject}
            </button>
            <button
              className="destructive-button focus-visible-control"
              type="button"
              disabled={busy}
              onClick={() => void removeProject()}
            >
              {deleting ? (
                <span className="button-spinner" aria-hidden="true" />
              ) : (
                <Trash2 aria-hidden="true" />
              )}
              {deleting ? copy.actions.deleting : copy.projects.deleteProject}
            </button>
          </div>
        </section>
      ) : (
        <div className="project-edit-form__actions">
          <button
            ref={deleteTriggerRef}
            className="secondary-button focus-visible-control"
            type="button"
            disabled={busy}
            onClick={() => setConfirmingDelete(true)}
          >
            {copy.projects.deleteAction}
          </button>
          <button
            className="primary-button focus-visible-control"
            type="submit"
            disabled={busy}
          >
            {saving ? copy.actions.saving : copy.projects.saveChanges}
          </button>
        </div>
      )}
    </form>
  );
}

function TaskDetail({
  task,
  parentTask,
  linkedInflow,
}: {
  task: Task;
  parentTask?: Task;
  linkedInflow?: ProjectInflowItem;
}) {
  return (
    <section
      className="project-task-detail"
      aria-label={copy.projects.workItemDetail(task.title)}
    >
      <div>
        <span>{copy.projects.workItemNotesLabel}</span>
        <p>
          <LinkifiedText
            text={task.notes || copy.projects.workItemNotesEmpty}
          />
        </p>
      </div>
      {task.completionNote && (
        <div>
          <span>완료 답글</span>
          <p>
            <LinkifiedText text={task.completionNote} />
          </p>
        </div>
      )}
      <dl>
        {parentTask && (
          <div>
            <dt>{copy.projects.parentTaskLabel}</dt>
            <dd>{parentTask.title}</dd>
          </div>
        )}
        <div>
          <dt>{copy.projects.workItemAssigneeLabel}</dt>
          <dd>{task.assigneeName || copy.projects.workItemAssigneeEmpty}</dd>
        </div>
        <div>
          <dt>진행 상태</dt>
          <dd>
            {task.status === "completed"
              ? "완료"
              : task.status === "cancelled"
                ? "취소"
                : task.workflowState === "waiting"
                  ? "대기 중"
                  : task.workflowState === "in_progress"
                    ? "진행 중"
                    : "진행 전"}
          </dd>
        </div>
        {task.status === "open" && task.workflowState === "waiting" && (
          <div>
            <dt>대기 사유</dt>
            <dd>{task.waitingReason || "수정에서 대기 사유를 적어 주세요."}</dd>
          </div>
        )}
        <div>
          <dt>{copy.projects.workItemPriorityLabel}</dt>
          <dd>
            {copy.projects.taskPriorities[task.priority] ??
              copy.projects.taskPriorities[1]}
          </dd>
        </div>
        <div>
          <dt>{copy.projects.dueDateLabel}</dt>
          <dd>
            {task.dueAt
              ? new Date(task.dueAt).toLocaleString("ko-KR")
              : copy.projects.workItemDueEmpty}
          </dd>
        </div>
      </dl>
      <TaskTicketPrompt task={task} linkedItem={linkedInflow} />
    </section>
  );
}

function TaskEditForm({
  task,
  parentCandidates,
  saving,
  onCancel,
  onSave,
  onDelete,
}: {
  task: Task;
  parentCandidates: Task[];
  saving: boolean;
  onCancel(): void;
  onSave(input: {
    title: string;
    notes?: string;
    assigneeName?: string;
    workKind?: TaskWorkKind;
    status: Task["status"];
    workflowState?: Task["workflowState"];
    waitingReason?: string | null;
    priority: number;
    dueAt?: string;
    parentTaskId?: string | null;
  }): Promise<void>;
  onDelete(): Promise<void>;
}) {
  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes ?? "");
  const [assigneeName, setAssigneeName] = useState(task.assigneeName ?? "");
  const [priority, setPriority] = useState(String(task.priority));
  const [workflowState, setWorkflowState] = useState<
    NonNullable<Task["workflowState"]>
  >(task.workflowState ?? "not_started");
  const [waitingReason, setWaitingReason] = useState(task.waitingReason ?? "");
  const [dueDate, setDueDate] = useState(isoToSeoulLocalDateTime(task.dueAt));
  const [parentTaskId, setParentTaskId] = useState(task.parentTaskId ?? "");
  const [confirmingRemoval, setConfirmingRemoval] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string>();
  const removeTriggerRef = useRef<HTMLButtonElement>(null);
  const editTitleRef = useRef<HTMLInputElement>(null);
  const removeSafeActionRef = useRef<HTMLButtonElement>(null);
  const restoreRemoveTriggerRef = useRef(false);
  const busy = saving || deleting;

  useEffect(() => {
    const opener = document.activeElement;
    const titleField = editTitleRef.current;
    titleField?.focus();
    return () => {
      if (
        opener instanceof HTMLElement &&
        opener.isConnected &&
        (!document.activeElement ||
          document.activeElement === document.body ||
          document.activeElement === titleField)
      )
        opener.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const target = confirmingRemoval
      ? removeSafeActionRef.current
      : restoreRemoveTriggerRef.current
        ? removeTriggerRef.current
        : undefined;
    if (!target) return;
    const frame = window.requestAnimationFrame(() => {
      target.focus();
      if (!confirmingRemoval) restoreRemoveTriggerRef.current = false;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [confirmingRemoval]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!title.trim()) {
      setError(copy.projects.workItemTitleRequired);
      return;
    }
    if (
      task.status === "open" &&
      workflowState === "waiting" &&
      !waitingReason.trim()
    ) {
      setError("대기 사유를 적은 뒤 다시 저장해 주세요.");
      return;
    }
    const deadline = resolveOptionalSeoulDateTime(dueDate);
    if (!deadline.valid) {
      setError(deadlinePickerCopy.invalid);
      return;
    }
    setError(undefined);
    try {
      await onSave({
        title: title.trim(),
        notes: notes.trim() || undefined,
        assigneeName: assigneeName.trim() || undefined,
        status: task.status,
        ...(task.status === "open"
          ? {
              workflowState,
              waitingReason:
                workflowState === "waiting" ? waitingReason.trim() : null,
            }
          : {}),
        priority: Number(priority),
        dueAt: deadline.value,
        parentTaskId: parentTaskId || null,
      });
    } catch {
      setError(copy.projects.taskUpdateNotice);
    }
  }

  async function removeTask() {
    if (busy) return;
    setDeleting(true);
    setError(undefined);
    try {
      await onDelete();
    } catch {
      setError(copy.projects.taskRemoveNotice);
      restoreRemoveTriggerRef.current = true;
      setConfirmingRemoval(false);
      setDeleting(false);
    }
  }

  return (
    <form
      className="project-task-edit-form"
      aria-label={copy.projects.editWorkItem(task.title)}
      aria-busy={busy}
      onSubmit={(event) => void save(event)}
      onKeyDown={(event) => {
        if (
          event.key !== "Escape" ||
          event.defaultPrevented ||
          busy ||
          event.nativeEvent.isComposing
        )
          return;
        event.preventDefault();
        if (confirmingRemoval) {
          restoreRemoveTriggerRef.current = true;
          setConfirmingRemoval(false);
        } else onCancel();
      }}
    >
      {error && (
        <p className="inline-alert" role="alert">
          {error}
        </p>
      )}
      <label htmlFor={`task-title-${task.id}`}>
        <span>{copy.projects.workItemTitleLabel}</span>
        <input
          ref={editTitleRef}
          id={`task-title-${task.id}`}
          value={title}
          maxLength={200}
          disabled={busy}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <label htmlFor={`task-notes-${task.id}`}>
        <span>{copy.projects.workItemNotesLabel}</span>
        <textarea
          id={`task-notes-${task.id}`}
          value={notes}
          maxLength={10_000}
          rows={3}
          disabled={busy}
          placeholder={copy.projects.workItemNotesHint}
          onChange={(event) => setNotes(event.target.value)}
        />
      </label>
      <div className="project-task-edit-form__fields">
        {task.status === "open" && (
          <label htmlFor={`task-workflow-${task.id}`}>
            <span>진행 상태</span>
            <select
              id={`task-workflow-${task.id}`}
              value={workflowState}
              disabled={busy}
              onChange={(event) =>
                setWorkflowState(
                  event.target.value as NonNullable<Task["workflowState"]>,
                )
              }
            >
              <option value="not_started">진행 전</option>
              <option value="in_progress">진행 중</option>
              <option value="waiting">대기 중</option>
            </select>
          </label>
        )}
        {task.status === "open" && workflowState === "waiting" && (
          <label htmlFor={`task-waiting-${task.id}`}>
            <span>대기 사유</span>
            <textarea
              id={`task-waiting-${task.id}`}
              value={waitingReason}
              required
              maxLength={1000}
              rows={2}
              disabled={busy}
              onChange={(event) => setWaitingReason(event.target.value)}
            />
          </label>
        )}
        <label htmlFor={`task-parent-${task.id}`}>
          <span>{copy.projects.parentTaskLabel}</span>
          <select
            id={`task-parent-${task.id}`}
            value={parentTaskId}
            disabled={busy}
            onChange={(event) => setParentTaskId(event.target.value)}
          >
            <option value="">{copy.projects.parentTaskNone}</option>
            {parentTaskId &&
              !parentCandidates.some(
                (candidate) => candidate.id === parentTaskId,
              ) && <option value={parentTaskId}>현재 상위 일감 유지</option>}
            {parentCandidates.map((candidate) => (
              <option value={candidate.id} key={candidate.id}>
                {candidate.title}
              </option>
            ))}
          </select>
        </label>
        <label htmlFor={`task-assignee-${task.id}`}>
          <span>{copy.projects.workItemAssigneeLabel}</span>
          <input
            id={`task-assignee-${task.id}`}
            value={assigneeName}
            maxLength={80}
            disabled={busy}
            placeholder={copy.projects.workItemAssigneeHint}
            onChange={(event) => setAssigneeName(event.target.value)}
          />
        </label>
        <label htmlFor={`task-priority-${task.id}`}>
          <span>{copy.projects.workItemPriorityLabel}</span>
          <select
            id={`task-priority-${task.id}`}
            value={priority}
            disabled={busy}
            onChange={(event) => setPriority(event.target.value)}
          >
            {copy.projects.taskPriorities.map((label, level) => (
              <option value={level} key={label}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <DeadlinePicker
          id={`task-due-${task.id}`}
          label={copy.projects.dueDateLabel}
          value={dueDate}
          disabled={busy}
          showPresets
          onChange={setDueDate}
        />
      </div>
      {confirmingRemoval ? (
        <div
          className="project-task-edit-form__removal"
          role="group"
          aria-label={copy.projects.removeWorkItemConfirm}
        >
          <p>{copy.projects.removeWorkItemConfirm}</p>
          <div>
            <button
              ref={removeSafeActionRef}
              className="secondary-button focus-visible-control"
              type="button"
              disabled={busy}
              onClick={() => {
                restoreRemoveTriggerRef.current = true;
                setConfirmingRemoval(false);
              }}
            >
              {copy.projects.keepWorkItem}
            </button>
            <button
              className="destructive-button focus-visible-control"
              type="button"
              disabled={busy}
              onClick={() => void removeTask()}
            >
              {deleting ? (
                <span className="button-spinner" aria-hidden="true" />
              ) : (
                <Trash2 aria-hidden="true" />
              )}
              {deleting
                ? copy.projects.removingWorkItem
                : copy.projects.removeWorkItem}
            </button>
          </div>
        </div>
      ) : (
        <div className="project-task-edit-form__actions">
          <button
            ref={removeTriggerRef}
            className="secondary-button focus-visible-control"
            type="button"
            disabled={busy}
            onClick={() => setConfirmingRemoval(true)}
          >
            {copy.actions.deleteContentCompact}
          </button>
          <button
            className="primary-button focus-visible-control"
            type="submit"
            disabled={busy}
          >
            {saving ? copy.actions.saving : copy.actions.save}
          </button>
        </div>
      )}
    </form>
  );
}

function WorkspaceTabsSkeleton({ visible }: { visible: boolean }) {
  return (
    <SkeletonGroup
      className="workspace-tabs-skeleton"
      label={copy.home.loadingShort}
      visible={visible}
    >
      <SkeletonBlock />
      <SkeletonBlock />
    </SkeletonGroup>
  );
}

function ProjectListSkeleton({
  rows,
  visible,
}: {
  rows: number;
  visible: boolean;
}) {
  return (
    <SkeletonGroup
      className="project-list-skeleton"
      label={copy.home.loadingShort}
      visible={visible}
    >
      {Array.from({ length: rows }, (_, index) => (
        <span className="project-list-skeleton__row" key={index}>
          <span className="skeleton-copy-stack">
            <SkeletonBlock className="skeleton--title" />
            <SkeletonBlock className="skeleton--caption" />
          </span>
          <SkeletonBlock className="skeleton--project-meta" />
          <SkeletonBlock className="skeleton--chevron" />
        </span>
      ))}
    </SkeletonGroup>
  );
}

function ProjectDetailSkeleton({ visible }: { visible: boolean }) {
  return (
    <SkeletonGroup
      className="project-detail-skeleton"
      label={copy.home.loadingShort}
      visible={visible}
    >
      <span className="project-detail-skeleton__heading">
        <SkeletonBlock className="skeleton--label" />
        <SkeletonBlock className="skeleton--heading" />
        <SkeletonBlock className="skeleton--description" />
      </span>
      <span className="project-detail-skeleton__next-action">
        <SkeletonBlock className="skeleton--label" />
        <SkeletonBlock className="skeleton--title" />
      </span>
      <span className="project-detail-skeleton__tasks">
        <span className="project-detail-skeleton__section-heading">
          <SkeletonBlock className="skeleton--section-icon" />
          <SkeletonBlock className="skeleton--section-title" />
          <SkeletonBlock className="skeleton--count" />
        </span>
        {Array.from({ length: 3 }, (_, index) => (
          <span className="project-task-skeleton__row" key={index}>
            <SkeletonBlock className="skeleton--task-control" />
            <SkeletonBlock className="skeleton--task-title" />
          </span>
        ))}
        <span className="project-task-form-skeleton">
          <SkeletonBlock className="skeleton--field" />
          <SkeletonBlock className="skeleton--button" />
        </span>
      </span>
    </SkeletonGroup>
  );
}

function preferredScrollBehavior(): ScrollBehavior {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ? "auto"
    : "smooth";
}

function riskLabel(level: number): string {
  return copy.projects.riskLevels[level] || copy.projects.riskLevels[0];
}

function statusLabel(status: Project["status"]): string {
  return copy.projects.statuses[status];
}

function taskMeta(task: Task): string {
  const priority =
    copy.projects.taskPriorities[task.priority] ??
    copy.projects.taskPriorities[0];
  if (!task.dueAt) return priority;
  const date = new Date(task.dueAt);
  if (Number.isNaN(date.getTime())) return priority;
  return `${priority} · ${new Intl.DateTimeFormat("ko-KR", {
    month: "short",
    day: "numeric",
  }).format(date)}까지`;
}

function dateInputToIso(value: string): string | undefined {
  if (!value) return undefined;
  const due = new Date(`${value}T23:59:59`);
  return Number.isNaN(due.getTime()) ? undefined : due.toISOString();
}

function isoToDateInput(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatDueDate(value: string | null): string {
  if (!value) return copy.projects.noDueDate;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return copy.projects.noDueDate;
  return new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium" }).format(date);
}

function formatWeeklyPeriod(startValue: string, endValue: string): string {
  const start = new Date(startValue);
  const end = new Date(endValue);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return copy.projects.operationPeriod;
  }
  const formatter = new Intl.DateTimeFormat("ko-KR", {
    month: "short",
    day: "numeric",
  });
  return `${formatter.format(start)}–${formatter.format(end)}`;
}

function weeklyFocusItems(report: WeeklyProjectReport): string[] {
  const items: string[] = [];
  if (report.overdueTaskCount > 0) {
    items.push(copy.projects.weeklyFocusOverdue(report.overdueTaskCount));
  }
  if (report.staleTaskCount > 0) {
    items.push(copy.projects.weeklyFocusStale(report.staleTaskCount));
  }
  if (report.unassignedTaskCount > 0) {
    items.push(copy.projects.weeklyFocusUnassigned(report.unassignedTaskCount));
  }
  if (report.backlogDelta > 0) {
    items.push(copy.projects.weeklyFocusBacklog(report.backlogDelta));
  }
  if (items.length === 0) items.push(copy.projects.weeklyFocusClear);
  return items;
}
