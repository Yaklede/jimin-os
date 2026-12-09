import { requestJson } from "./request";
import { PlanningRequestError, type Task } from "./planning";

export interface Workspace {
  id: string;
  scope: "personal" | "company";
  name: string;
  version: number;
}

export interface Project {
  id: string;
  workspaceId: string;
  title: string;
  objective: string | null;
  status: "active" | "paused" | "completed";
  managementMode: "completion" | "operation";
  reportingEnabled: boolean;
  staleThresholdDays: number;
  riskLevel: number;
  nextAction: string | null;
  dueAt: string | null;
  openTaskCount: number;
  totalTaskCount: number;
  completedTaskCount: number;
  overdueTaskCount: number;
  unassignedTaskCount: number;
  progressPercent: number;
  weeklyCreatedTaskCount: number;
  weeklyCompletedTaskCount: number;
  backlogDelta: number;
  staleTaskCount: number;
  averageCycleTimeHours: number;
  onTimeCompletionPercent: number | null;
  health:
    | "on_track"
    | "at_risk"
    | "needs_attention"
    | "needs_plan"
    | "ready_to_complete"
    | "paused"
    | "completed";
  version: number;
}

export interface WeeklyProjectReport {
  projectId: string;
  title: string;
  managementMode: Project["managementMode"];
  createdTaskCount: number;
  completedTaskCount: number;
  backlogStartCount: number;
  backlogEndCount: number;
  backlogDelta: number;
  overdueTaskCount: number;
  staleTaskCount: number;
  unassignedTaskCount: number;
  averageCycleTimeHours: number;
  onTimeCompletionPercent: number | null;
  health: "on_track" | "at_risk" | "needs_attention";
}

export interface WeeklyReport {
  workspaceId: string;
  periodStart: string;
  periodEnd: string;
  createdTaskCount: number;
  completedTaskCount: number;
  backlogStartCount: number;
  backlogEndCount: number;
  backlogDelta: number;
  overdueTaskCount: number;
  staleTaskCount: number;
  unassignedTaskCount: number;
  actionableChatInflowCount?: number;
  actionableGmailInflowCount?: number;
  projects: WeeklyProjectReport[];
}

export interface WeeklyReportSnapshot {
  id: string;
  generatedAt: string;
  report: WeeklyReport;
}

type ListResponse<T> = { items: T[]; nextCursor: string | null };

export type ReportEvidenceMetric =
  | "created"
  | "completed"
  | "backlog"
  | "overdue"
  | "stale"
  | "unassigned"
  | "waiting"
  | "on_time";
export type ReportEvidencePage = { items: Task[]; nextCursor: string | null };
export async function fetchReportEvidence(
  baseUrl: string,
  access: string,
  projectId: string,
  metric: ReportEvidenceMetric,
  periodStart: string,
  periodEnd: string,
  after?: string,
): Promise<ReportEvidencePage> {
  const url = new URL(
    `${normalizeBaseUrl(baseUrl)}/v1/projects/${encodeURIComponent(projectId)}/weekly-evidence`,
    browserOrigin(),
  );
  for (const [key, value] of Object.entries({
    metric,
    periodStart,
    periodEnd,
    ...(after ? { after } : {}),
  }))
    url.searchParams.set(key, value);
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${access}`, Accept: "application/json" },
  });
  if (!response.ok)
    throw new PlanningRequestError(
      response.status === 401
        ? "unauthorized"
        : response.status === 400
          ? "invalid"
          : "unavailable",
    );
  const body: unknown = await response.json();
  if (
    !body ||
    typeof body !== "object" ||
    !Array.isArray((body as ReportEvidencePage).items)
  )
    throw new PlanningRequestError("unavailable");
  return body as ReportEvidencePage;
}

export async function fetchWorkspaces(
  baseUrl: string,
  access: string,
  signal?: AbortSignal,
): Promise<Workspace[]> {
  return requestList<Workspace>(baseUrl, access, "/v1/workspaces", signal);
}

export async function fetchProjects(
  baseUrl: string,
  access: string,
  workspaceId: string,
  signal?: AbortSignal,
): Promise<Project[]> {
  const url = new URL(
    `${normalizeBaseUrl(baseUrl)}/v1/projects`,
    browserOrigin(),
  );
  url.searchParams.set("workspaceId", workspaceId);
  return requestListFromUrl<Project>(url, access, signal);
}

export async function fetchWeeklyReport(
  baseUrl: string,
  access: string,
  workspaceId: string,
  projectId?: string,
  signal?: AbortSignal,
): Promise<WeeklyReport> {
  const url = new URL(
    `${normalizeBaseUrl(baseUrl)}/v1/reports/weekly`,
    browserOrigin(),
  );
  url.searchParams.set("workspaceId", workspaceId);
  if (projectId) url.searchParams.set("projectId", projectId);
  const { response, body } = await requestJson(url, {
    headers: { Authorization: `Bearer ${access}` },
    signal,
  });
  if (!response.ok || !isRecord(body)) throw errorFromStatus(response.status);
  return body as unknown as WeeklyReport;
}

export async function fetchWeeklyReportHistory(
  baseUrl: string,
  access: string,
  workspaceId: string,
  limit = 8,
  signal?: AbortSignal,
): Promise<WeeklyReportSnapshot[]> {
  const url = new URL(
    `${normalizeBaseUrl(baseUrl)}/v1/reports/weekly/history`,
    browserOrigin(),
  );
  url.searchParams.set("workspaceId", workspaceId);
  url.searchParams.set("limit", `${limit}`);
  const { response, body } = await requestJson(url, {
    headers: { Authorization: `Bearer ${access}` },
    signal,
  });
  if (!response.ok || !isRecord(body) || !Array.isArray(body.items)) {
    throw errorFromStatus(response.status);
  }
  return body.items as WeeklyReportSnapshot[];
}

export async function fetchProjectTasks(
  baseUrl: string,
  access: string,
  projectId: string,
  signal?: AbortSignal,
): Promise<Task[]> {
  const url = new URL(`${normalizeBaseUrl(baseUrl)}/v1/tasks`, browserOrigin());
  url.searchParams.set("projectId", projectId);
  url.searchParams.set("status", "open");
  return requestListFromUrl<Task>(url, access, signal);
}

export const PROJECT_COMPLETED_PAGE_SIZE = 30;

export type ProjectCompletedQuery = {
  page: number;
  query?: string;
  assignee?: string;
  completedFrom?: string;
  completedTo?: string;
  anchorTaskId?: string;
};

export type ProjectCompletedPage = {
  items: Task[];
  page: number;
  pageSize: number;
  totalCount: number;
  filteredCount: number;
  assignees: string[];
};

export async function fetchProjectCompletedTasks(
  baseUrl: string,
  access: string,
  projectId: string,
  query: ProjectCompletedQuery,
  signal?: AbortSignal,
): Promise<ProjectCompletedPage> {
  const url = new URL(
    `${normalizeBaseUrl(baseUrl)}/v1/projects/${encodeURIComponent(projectId)}/completed-tasks`,
    browserOrigin(),
  );
  for (const [key, value] of Object.entries(query))
    if (value !== undefined && value !== "")
      url.searchParams.set(key, String(value));
  const { response, body } = await requestJson(url, {
    headers: { Authorization: `Bearer ${access}` },
    signal,
  });
  if (
    !response.ok ||
    !isRecord(body) ||
    !Array.isArray(body.items) ||
    !Array.isArray(body.assignees) ||
    typeof body.page !== "number" ||
    typeof body.pageSize !== "number" ||
    typeof body.totalCount !== "number" ||
    typeof body.filteredCount !== "number"
  )
    throw errorFromStatus(response.status);
  return body as ProjectCompletedPage;
}

export async function createProject(
  baseUrl: string,
  access: string,
  input: {
    workspaceId: string;
    title: string;
    objective?: string;
    managementMode: Project["managementMode"];
    reportingEnabled: boolean;
    staleThresholdDays: number;
    riskLevel: number;
    nextAction?: string;
    dueAt?: string;
  },
): Promise<Project> {
  return request<Project>(
    baseUrl,
    access,
    "/v1/projects",
    {
      workspaceId: input.workspaceId,
      title: input.title,
      objective: input.objective || null,
      managementMode: input.managementMode,
      reportingEnabled: input.reportingEnabled,
      staleThresholdDays: input.staleThresholdDays,
      riskLevel: input.riskLevel,
      nextAction: input.nextAction || null,
      dueAt: input.managementMode === "completion" ? input.dueAt || null : null,
    },
    "POST",
  );
}

export async function updateProject(
  baseUrl: string,
  access: string,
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
): Promise<Project> {
  return request<Project>(
    baseUrl,
    access,
    `/v1/projects/${encodeURIComponent(project.id)}`,
    {
      title: input.title,
      objective: input.objective || null,
      status: input.status,
      managementMode: input.managementMode,
      reportingEnabled: input.reportingEnabled,
      staleThresholdDays: input.staleThresholdDays,
      riskLevel: input.riskLevel,
      nextAction: input.nextAction || null,
      dueAt: input.managementMode === "completion" ? input.dueAt || null : null,
      expectedVersion: project.version,
    },
    "PUT",
  );
}

export async function deleteProject(
  baseUrl: string,
  access: string,
  project: Project,
): Promise<void> {
  const { response } = await requestJson(
    `${normalizeBaseUrl(baseUrl)}/v1/projects/${encodeURIComponent(project.id)}`,
    {
      method: "DELETE",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${access}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ expectedVersion: project.version }),
    },
  );
  if (!response.ok) throw errorFromStatus(response.status);
}

async function requestList<T>(
  baseUrl: string,
  access: string,
  path: string,
  signal?: AbortSignal,
): Promise<T[]> {
  const url = new URL(`${normalizeBaseUrl(baseUrl)}${path}`, browserOrigin());
  return requestListFromUrl<T>(url, access, signal);
}

async function requestListFromUrl<T>(
  url: URL,
  access: string,
  signal?: AbortSignal,
): Promise<T[]> {
  const { response, body } = await requestJson(url.toString(), {
    headers: { Accept: "application/json", Authorization: `Bearer ${access}` },
    signal,
  });
  if (!response.ok || !isListResponse<T>(body)) {
    throw errorFromStatus(response.status);
  }
  return body.items;
}

async function request<T>(
  baseUrl: string,
  access: string,
  path: string,
  body: unknown,
  method: "POST" | "PUT",
): Promise<T> {
  const response = await fetch(`${normalizeBaseUrl(baseUrl)}${path}`, {
    method,
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${access}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const payload = await readJson(response);
  if (!response.ok || !isRecord(payload)) {
    throw errorFromStatus(response.status);
  }
  return payload as T;
}

function normalizeBaseUrl(value: string): string {
  return value.replace(/\/$/, "");
}

function browserOrigin(): string {
  return typeof window === "undefined"
    ? "https://jimin-os.local"
    : window.location.origin;
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function errorFromStatus(status: number): PlanningRequestError {
  if (status === 401) return new PlanningRequestError("unauthorized");
  if (status === 409) return new PlanningRequestError("conflict");
  if (status >= 400 && status < 500) return new PlanningRequestError("invalid");
  return new PlanningRequestError("unavailable");
}

function isListResponse<T>(value: unknown): value is ListResponse<T> {
  return isRecord(value) && Array.isArray(value.items);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
