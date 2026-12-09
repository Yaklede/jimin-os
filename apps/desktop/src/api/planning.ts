import { requestJson } from "./request";
import { createUuidV7, isUuidV7 } from "../uuid";

export const PLANNING_TIME_ZONE = "Asia/Seoul";

export type SessionTokens = Record<"accessToken" | "refreshToken", string>;

export interface IssuedDeviceSession {
  tokens: SessionTokens;
  syncCursor: string;
}

type ClientPlatform = "macos" | "ios" | "android";

export interface ScheduleEntry {
  id: string;
  projectId?: string | null;
  taskId?: string | null;
  title: string;
  notes: string | null;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  status: "confirmed" | "cancelled";
  source: "manual" | "google_calendar";
  editable: boolean;
  version: number;
}

export type TaskWorkKind = "general" | "verification" | "development";

export interface Task {
  workflowState?: "not_started" | "in_progress" | "waiting";
  waitingReason?: string | null;
  id: string;
  projectId: string | null;
  parentTaskId?: string | null;
  title: string;
  notes: string | null;
  assigneeName?: string | null;
  status: "open" | "completed" | "cancelled";
  priority: number;
  dueAt: string | null;
  createdAt?: string;
  completedAt: string | null;
  workKind?: TaskWorkKind;
  completionNote?: string | null;
  version: number;
}

export interface PlanningSnapshot {
  schedule: ScheduleEntry[];
  tasks: Task[];
  completedTasks: Task[];
}

export interface DeadlineFollowup {
  taskId: string;
  version: number;
  assignmentId: string;
  roomName: string;
  completionHint?: string | null;
}

export interface DeadlineFollowupActions {
  list(): Promise<DeadlineFollowup[]>;
  approve(item: DeadlineFollowup, message: string): Promise<void>;
}

export async function fetchDeadlineFollowups(baseUrl: string, access: string) {
  const response = await request<{ items: DeadlineFollowup[] }>(
    baseUrl,
    access,
    "/v1/tasks/deadline-followups",
    "GET",
  );
  if (
    !Array.isArray(response.items) ||
    !response.items.every(
      (item) =>
        isRecord(item) &&
        typeof item.taskId === "string" &&
        typeof item.assignmentId === "string" &&
        Number.isSafeInteger(item.version) &&
        typeof item.roomName === "string" &&
        (item.completionHint == null ||
          typeof item.completionHint === "string"),
    )
  ) {
    throw new PlanningRequestError("unavailable");
  }
  return response.items;
}

export async function approveDeadlineFollowup(
  baseUrl: string,
  access: string,
  item: DeadlineFollowup,
  message: string,
) {
  await request(
    baseUrl,
    access,
    `/v1/tasks/${encodeURIComponent(item.taskId)}/deadline-followup`,
    "POST",
    {
      expectedVersion: item.version,
      assignmentId: item.assignmentId,
      message,
    },
  );
}

interface DeviceSessionResponse extends SessionTokens {
  user: unknown;
  device: unknown;
  syncCursor: string;
}

interface ListResponse<T> {
  items: T[];
  nextCursor: string | null;
}

export class PlanningRequestError extends Error {
  readonly code: "unauthorized" | "invalid" | "conflict" | "unavailable";

  constructor(code: PlanningRequestError["code"]) {
    super(code);
    this.name = "PlanningRequestError";
    this.code = code;
  }
}

export async function bootstrapTrustedNetworkSession(
  baseUrl: string,
  deviceName: string,
  installationId: string,
): Promise<IssuedDeviceSession> {
  if (!isUuidV7(installationId) || !deviceName.trim()) {
    throw new PlanningRequestError("invalid");
  }
  const { response, body } = await requestJson(
    `${normalizeBaseUrl(baseUrl)}/v1/access/session`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        installationId,
        platform: clientPlatformForUserAgent(navigator.userAgent),
        name: deviceName,
        appVersion: "0.1.0-dev",
        osVersion: navigator.platform,
      }),
    },
  );
  if (!response.ok) {
    throw errorFromStatus(response.status);
  }
  if (!isDeviceSessionResponse(body)) {
    throw new PlanningRequestError("unavailable");
  }
  return issuedDeviceSession(body);
}

export function clientPlatformForUserAgent(userAgent: string): ClientPlatform {
  const normalized = userAgent.toLowerCase();
  if (normalized.includes("android")) return "android";
  if (/iphone|ipad|ipod/.test(normalized)) return "ios";
  return "macos";
}

export async function refreshDeviceSession(
  baseUrl: string,
  refresh: string,
): Promise<IssuedDeviceSession> {
  const { response, body } = await requestJson(
    `${normalizeBaseUrl(baseUrl)}/v1/auth/refresh`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ ["refreshToken"]: refresh }),
    },
  );
  if (!response.ok) {
    throw errorFromStatus(response.status);
  }
  if (!isDeviceSessionResponse(body)) {
    throw new PlanningRequestError("unavailable");
  }
  return issuedDeviceSession(body);
}

function issuedDeviceSession(body: DeviceSessionResponse): IssuedDeviceSession {
  return {
    tokens: {
      ["accessToken"]: body.accessToken,
      ["refreshToken"]: body.refreshToken,
    },
    syncCursor: body.syncCursor,
  };
}

export async function fetchPlanning(
  baseUrl: string,
  access: string,
  from: Date,
  to: Date,
  signal?: AbortSignal,
): Promise<PlanningSnapshot> {
  const headers = {
    Accept: "application/json",
    Authorization: `Bearer ${access}`,
  };
  const base = normalizeBaseUrl(baseUrl);
  const scheduleUrl = new URL(
    `${base}/v1/schedule-entries`,
    window.location.origin,
  );
  scheduleUrl.searchParams.set("from", from.toISOString());
  scheduleUrl.searchParams.set("to", to.toISOString());
  const completedTaskUrl = new URL(`${base}/v1/tasks`, window.location.origin);
  completedTaskUrl.searchParams.set("status", "completed");
  const [schedule, tasks, completedTasks] = await Promise.all([
    requestJson(scheduleUrl.toString(), { headers, signal }),
    requestJson(`${base}/v1/tasks`, { headers, signal }),
    requestJson(completedTaskUrl.toString(), { headers, signal }),
  ]);
  const { response: scheduleResponse, body: scheduleBody } = schedule;
  const { response: taskResponse, body: taskBody } = tasks;
  const { response: completedTaskResponse, body: completedTaskBody } =
    completedTasks;
  if (!scheduleResponse.ok) throw errorFromStatus(scheduleResponse.status);
  if (!taskResponse.ok) throw errorFromStatus(taskResponse.status);
  if (!completedTaskResponse.ok) {
    throw errorFromStatus(completedTaskResponse.status);
  }
  if (
    !isListResponse<ScheduleEntry>(scheduleBody) ||
    !isListResponse<Task>(taskBody) ||
    !isListResponse<Task>(completedTaskBody)
  ) {
    throw new PlanningRequestError("unavailable");
  }
  return {
    schedule: scheduleBody.items,
    tasks: taskBody.items,
    completedTasks: completedTaskBody.items,
  };
}

/** The server returns every open task for this user (no page limit). */
export async function fetchOpenTasks(
  baseUrl: string,
  access: string,
): Promise<Task[]> {
  const { response, body } = await requestJson(
    `${normalizeBaseUrl(baseUrl)}/v1/tasks?status=open`,
    {
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${access}`,
      },
    },
  );
  if (!response.ok) throw errorFromStatus(response.status);
  if (!isListResponse<Task>(body) || body.nextCursor != null) {
    // Never present a truncated response as the complete list.
    throw new PlanningRequestError("unavailable");
  }
  return body.items;
}

export async function createTask(
  baseUrl: string,
  access: string,
  input: {
    title: string;
    workKind?: TaskWorkKind;
    notes?: string;
    assigneeName?: string;
    priority: number;
    dueAt?: string;
    projectId?: string;
    parentTaskId?: string;
  },
): Promise<Task> {
  return request<Task>(baseUrl, access, "/v1/tasks", "POST", {
    projectId: input.projectId || null,
    parentTaskId: input.parentTaskId || null,
    title: input.title,
    notes: input.notes || null,
    assigneeName: input.assigneeName || null,
    priority: input.priority,
    dueAt: input.dueAt || null,
    ...(input.workKind ? { workKind: input.workKind } : {}),
  });
}

export async function fetchTask(
  baseUrl: string,
  access: string,
  taskId: string,
): Promise<Task> {
  return request<Task>(
    baseUrl,
    access,
    `/v1/tasks/${encodeURIComponent(taskId)}`,
    "GET",
  );
}

export async function completeTask(
  baseUrl: string,
  access: string,
  task: Task,
  completionNote?: string,
): Promise<Task> {
  return request<Task>(
    baseUrl,
    access,
    `/v1/tasks/${task.id}/complete`,
    "POST",
    {
      expectedVersion: task.version,
      ...(completionNote?.trim()
        ? { completionNote: completionNote.trim() }
        : {}),
    },
  );
}

export async function updateTask(
  baseUrl: string,
  access: string,
  task: Task,
  input: {
    title: string;
    workKind?: TaskWorkKind;
    workflowState?: Task["workflowState"];
    waitingReason?: string | null;
    notes?: string;
    assigneeName?: string;
    status: Task["status"];
    priority: number;
    dueAt?: string;
    parentTaskId?: string | null;
  },
): Promise<Task> {
  return request<Task>(baseUrl, access, `/v1/tasks/${task.id}`, "PUT", {
    projectId: task.projectId,
    parentTaskId:
      input.parentTaskId === undefined
        ? (task.parentTaskId ?? null)
        : input.parentTaskId,
    title: input.title,
    notes: input.notes || null,
    assigneeName: input.assigneeName || null,
    status: input.status,
    priority: input.priority,
    dueAt: input.dueAt || null,
    expectedVersion: task.version,
    ...(input.workKind ? { workKind: input.workKind } : {}),
    ...(input.workflowState
      ? {
          workflowState: input.workflowState,
          waitingReason: input.waitingReason ?? null,
        }
      : {}),
  });
}

export async function deleteTask(
  baseUrl: string,
  access: string,
  task: Task,
): Promise<void> {
  const response = await fetch(
    `${normalizeBaseUrl(baseUrl)}/v1/tasks/${encodeURIComponent(task.id)}`,
    {
      method: "DELETE",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${access}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ expectedVersion: task.version }),
    },
  );
  if (!response.ok) throw errorFromStatus(response.status);
}

export async function createScheduleEntry(
  baseUrl: string,
  access: string,
  input: {
    clientMutationId?: string;
    title: string;
    startsAt: string;
    endsAt: string;
    notes?: string;
    projectId?: string | null;
    taskId?: string | null;
  },
): Promise<ScheduleEntry> {
  const clientMutationId = input.clientMutationId ?? createUuidV7();
  if (
    !isUuidV7(clientMutationId) ||
    (input.projectId != null && !isUuidV7(input.projectId)) ||
    (input.taskId != null && !isUuidV7(input.taskId))
  ) {
    throw new PlanningRequestError("invalid");
  }
  return request<ScheduleEntry>(
    baseUrl,
    access,
    "/v1/schedule-entries",
    "POST",
    {
      clientMutationId,
      projectId: input.projectId ?? null,
      taskId: input.taskId ?? null,
      title: input.title,
      notes: input.notes || null,
      startsAt: new Date(input.startsAt).toISOString(),
      endsAt: new Date(input.endsAt).toISOString(),
      timeZone: PLANNING_TIME_ZONE,
    },
  );
}

export async function updateScheduleEntry(
  baseUrl: string,
  access: string,
  entry: ScheduleEntry,
  input: {
    title: string;
    startsAt: string;
    endsAt: string;
    notes?: string;
    linkage?: {
      projectId: string | null;
      taskId: string | null;
    };
  },
): Promise<ScheduleEntry> {
  if (
    input.linkage !== undefined &&
    ((input.linkage.projectId != null && !isUuidV7(input.linkage.projectId)) ||
      (input.linkage.taskId != null && !isUuidV7(input.linkage.taskId)))
  ) {
    throw new PlanningRequestError("invalid");
  }
  return request<ScheduleEntry>(
    baseUrl,
    access,
    `/v1/schedule-entries/${entry.id}`,
    "PUT",
    {
      title: input.title,
      notes: input.notes || null,
      startsAt: new Date(input.startsAt).toISOString(),
      endsAt: new Date(input.endsAt).toISOString(),
      timeZone: PLANNING_TIME_ZONE,
      expectedVersion: entry.version,
      ...(input.linkage === undefined ? {} : { linkage: input.linkage }),
    },
  );
}

export async function deleteScheduleEntry(
  baseUrl: string,
  access: string,
  entry: ScheduleEntry,
): Promise<void> {
  const response = await fetch(
    `${normalizeBaseUrl(baseUrl)}/v1/schedule-entries/${entry.id}`,
    {
      method: "DELETE",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${access}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ expectedVersion: entry.version }),
    },
  );
  if (!response.ok) throw errorFromStatus(response.status);
}

async function request<T>(
  baseUrl: string,
  access: string,
  path: string,
  method: "GET" | "POST" | "PUT",
  body?: unknown,
): Promise<T> {
  const response = await fetch(`${normalizeBaseUrl(baseUrl)}${path}`, {
    method,
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${access}`,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = await readJson(response);
  if (!response.ok || !isRecord(payload))
    throw errorFromStatus(response.status);
  return payload as T;
}

function normalizeBaseUrl(value: string): string {
  return value.replace(/\/$/, "");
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

function isDeviceSessionResponse(
  value: unknown,
): value is DeviceSessionResponse {
  return (
    isRecord(value) &&
    typeof value.accessToken === "string" &&
    typeof value.refreshToken === "string" &&
    typeof value.syncCursor === "string" &&
    /^(0|[1-9]\d*)$/.test(value.syncCursor)
  );
}

function isListResponse<T>(value: unknown): value is ListResponse<T> {
  return isRecord(value) && Array.isArray(value.items);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
