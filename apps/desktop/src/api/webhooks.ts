import { PlanningRequestError } from "./planning";
import { requestJson as boundedJson } from "./request";

export type ProjectWebhookEvent =
  | "project.updated"
  | "project.deleted"
  | "task.created"
  | "task.updated"
  | "task.completed"
  | "task.restored"
  | "task.deleted";

export type ProjectWebhookProvider = "google_chat" | "discord";
export type ManagedWebhookProvider = ProjectWebhookProvider;

export interface WebhookMentionDirectory {
  users: Record<string, string>;
}

export const EMPTY_WEBHOOK_MENTION_DIRECTORY: WebhookMentionDirectory = {
  users: {},
};

export interface ProjectWebhook {
  id: string;
  projectId: string;
  provider: ProjectWebhookProvider;
  destinationLabel: string;
  mentionDirectory: WebhookMentionDirectory;
  events: ProjectWebhookEvent[];
  enabled: boolean;
  version: number;
}

export interface WebhookDelivery {
  id: string;
  webhookId: string;
  eventType: string;
  status:
    "queued" | "sending" | "retry_wait" | "delivered" | "failed" | "skipped";
  attemptCount: number;
  responseCode: number | null;
  errorCode: string | null;
  createdAt: string;
  deliveredAt: string | null;
}

export type WebhookDestinationMode = "keep" | "replace";

type ListResponse<T> = { items: T[]; nextCursor: string | null };

export async function fetchProjectWebhooks(
  baseUrl: string,
  access: string,
  projectId: string,
  signal?: AbortSignal,
): Promise<ProjectWebhook[]> {
  const webhooks = await requestList<ProjectWebhook>(
    baseUrl,
    access,
    `/v1/projects/${encodeURIComponent(projectId)}/webhooks`,
    signal,
  );
  return webhooks.map(normalizeProjectWebhook);
}

export async function fetchWebhookDeliveries(
  baseUrl: string,
  access: string,
  projectId: string,
  signal?: AbortSignal,
): Promise<WebhookDelivery[]> {
  return requestList<WebhookDelivery>(
    baseUrl,
    access,
    `/v1/projects/${encodeURIComponent(projectId)}/webhook-deliveries`,
    signal,
  );
}

export async function createProjectWebhook(
  baseUrl: string,
  access: string,
  projectId: string,
  input: {
    provider: ManagedWebhookProvider;
    url: string;
    events: ProjectWebhookEvent[];
    mentionDirectory: WebhookMentionDirectory;
  },
): Promise<ProjectWebhook> {
  const webhook = await requestJson<ProjectWebhook>(
    baseUrl,
    access,
    `/v1/projects/${encodeURIComponent(projectId)}/webhooks`,
    "POST",
    {
      provider: input.provider,
      url: input.url,
      events: input.events,
      mentionDirectory: input.mentionDirectory,
    },
  );
  return normalizeProjectWebhook(webhook);
}

export async function updateProjectWebhook(
  baseUrl: string,
  access: string,
  webhook: ProjectWebhook,
  input: {
    provider: ManagedWebhookProvider;
    destinationMode: WebhookDestinationMode;
    url?: string;
    events: ProjectWebhookEvent[];
    enabled: boolean;
    mentionDirectory: WebhookMentionDirectory;
  },
): Promise<ProjectWebhook> {
  const updated = await requestJson<ProjectWebhook>(
    baseUrl,
    access,
    `/v1/projects/${encodeURIComponent(webhook.projectId)}/webhooks/${encodeURIComponent(webhook.id)}`,
    "PUT",
    {
      provider: input.provider,
      destinationMode: input.destinationMode,
      url: input.destinationMode === "replace" ? input.url || null : null,
      events: input.events,
      enabled: input.enabled,
      mentionDirectory: input.mentionDirectory,
      expectedVersion: webhook.version,
    },
  );
  return normalizeProjectWebhook(updated);
}

export function parseWebhookMentionDirectory(
  value: string,
): WebhookMentionDirectory | undefined {
  const source = value.trim();
  if (!source) return EMPTY_WEBHOOK_MENTION_DIRECTORY;
  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch {
    return undefined;
  }
  if (
    !isRecord(parsed) ||
    Object.keys(parsed).some((key) => key !== "users") ||
    !isRecord(parsed.users) ||
    Object.keys(parsed.users).length > 200 ||
    new TextEncoder().encode(source).length > 32_768
  ) {
    return undefined;
  }
  const users: Record<string, string> = {};
  for (const [name, userId] of Object.entries(parsed.users)) {
    if (
      typeof userId !== "string" ||
      name.trim() !== name ||
      name.length === 0 ||
      Array.from(name).length > 80 ||
      /[@<>{}\u0000-\u001F\u007F]/u.test(name) ||
      !/^users\/[0-9]{1,40}$/u.test(userId)
    ) {
      return undefined;
    }
    users[name] = userId;
  }
  return { users };
}

export function formatWebhookMentionDirectory(
  directory: WebhookMentionDirectory,
): string {
  return JSON.stringify(directory, null, 2);
}

export async function deleteProjectWebhook(
  baseUrl: string,
  access: string,
  webhook: ProjectWebhook,
): Promise<void> {
  await requestEmpty(
    baseUrl,
    access,
    `/v1/projects/${encodeURIComponent(webhook.projectId)}/webhooks/${encodeURIComponent(webhook.id)}`,
    "DELETE",
    { expectedVersion: webhook.version },
  );
}

export async function testProjectWebhook(
  baseUrl: string,
  access: string,
  webhook: ProjectWebhook,
): Promise<void> {
  await requestEmpty(
    baseUrl,
    access,
    `/v1/projects/${encodeURIComponent(webhook.projectId)}/webhooks/${encodeURIComponent(webhook.id)}/test`,
    "POST",
  );
}

export async function retryWebhookDelivery(
  baseUrl: string,
  access: string,
  projectId: string,
  deliveryId: string,
): Promise<void> {
  await requestEmpty(
    baseUrl,
    access,
    `/v1/projects/${encodeURIComponent(projectId)}/webhook-deliveries/${encodeURIComponent(deliveryId)}/retry`,
    "POST",
  );
}

async function requestList<T>(
  baseUrl: string,
  access: string,
  path: string,
  signal?: AbortSignal,
): Promise<T[]> {
  const { response, body: payload } = await boundedJson(
    `${normalizeBaseUrl(baseUrl)}${path}`,
    {
      headers: headers(access),
      signal,
    },
  );
  if (!response.ok || !isListResponse<T>(payload)) {
    throw errorFromStatus(response.status);
  }
  return payload.items;
}

async function requestJson<T>(
  baseUrl: string,
  access: string,
  path: string,
  method: "POST" | "PUT",
  body?: unknown,
): Promise<T> {
  const response = await fetch(`${normalizeBaseUrl(baseUrl)}${path}`, {
    method,
    headers: headers(access, true),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = await readJson(response);
  if (!response.ok || !isRecord(payload)) {
    throw errorFromStatus(response.status);
  }
  return payload as T;
}

async function requestEmpty(
  baseUrl: string,
  access: string,
  path: string,
  method: "POST" | "DELETE",
  body?: unknown,
): Promise<void> {
  const response = await fetch(`${normalizeBaseUrl(baseUrl)}${path}`, {
    method,
    headers: headers(access, body !== undefined),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) throw errorFromStatus(response.status);
}

function headers(access: string, json = false): Record<string, string> {
  return {
    Accept: "application/json",
    Authorization: `Bearer ${access}`,
    ...(json ? { "Content-Type": "application/json" } : {}),
  };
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

function isListResponse<T>(value: unknown): value is ListResponse<T> {
  return isRecord(value) && Array.isArray(value.items);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function normalizeProjectWebhook(webhook: ProjectWebhook): ProjectWebhook {
  return {
    ...webhook,
    mentionDirectory:
      webhook.mentionDirectory && isRecord(webhook.mentionDirectory.users)
        ? webhook.mentionDirectory
        : { users: {} },
  };
}
