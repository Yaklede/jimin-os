import { PlanningRequestError, type Task } from "./planning";
import type { ProjectInflowItem } from "./googleChat";

export type SourceDeliveryState =
  "not_requested" | "pending" | "done" | "failed";

export type AssignmentDelivery = {
  id: string;
  kind: "webhook" | "itsm";
  status:
    "queued" | "sending" | "retry_wait" | "delivered" | "succeeded" | "failed";
};

export type AssignmentReceiptData = {
  registration: "pending" | "promoted" | "dismissed";
  version: number;
  taskId: string | null;
  taskTitle: string | null;
  registeredTask?: Task;
  reaction: SourceDeliveryState;
  reply: SourceDeliveryState;
  deliveries: AssignmentDelivery[];
};

const sourceStates = ["not_requested", "pending", "done", "failed"] as const;
const states = [
  "queued",
  "sending",
  "retry_wait",
  "delivered",
  "succeeded",
  "failed",
] as const;

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function oneOf<T extends string>(
  value: unknown,
  choices: readonly T[],
): value is T {
  return (
    typeof value === "string" && choices.some((choice) => choice === value)
  );
}

function isAssignmentReceipt(value: unknown): value is AssignmentReceiptData {
  return (
    record(value) &&
    oneOf(value.registration, ["pending", "promoted", "dismissed"]) &&
    typeof value.version === "number" &&
    Number.isSafeInteger(value.version) &&
    value.version > 0 &&
    (value.taskId === null || typeof value.taskId === "string") &&
    (value.taskTitle === null || typeof value.taskTitle === "string") &&
    oneOf(value.reaction, sourceStates) &&
    oneOf(value.reply, sourceStates) &&
    Array.isArray(value.deliveries) &&
    value.deliveries.every(
      (entry: unknown) =>
        record(entry) &&
        typeof entry.id === "string" &&
        oneOf(entry.kind, ["webhook", "itsm"]) &&
        oneOf(entry.status, states),
    )
  );
}

export async function fetchAssignmentReceipt(
  base: string,
  access: string,
  item: Pick<ProjectInflowItem, "projectId" | "id">,
  signal?: AbortSignal,
): Promise<AssignmentReceiptData> {
  const response = await fetch(
    `${base.replace(/\/$/, "")}/v1/projects/${encodeURIComponent(item.projectId)}/inflow/${encodeURIComponent(item.id)}/receipt`,
    { headers: { Authorization: `Bearer ${access}` }, signal },
  );
  if (!response.ok)
    throw new PlanningRequestError(
      response.status === 401 ? "unauthorized" : "unavailable",
    );
  const data: unknown = await response.json();
  if (!isAssignmentReceipt(data)) throw new PlanningRequestError("unavailable");
  return data;
}

export function assignmentStillPending(
  receipt: AssignmentReceiptData,
): boolean {
  return (
    receipt.registration === "pending" ||
    receipt.reaction === "pending" ||
    receipt.reply === "pending" ||
    receipt.deliveries.some(
      (x) =>
        x.status === "queued" ||
        x.status === "sending" ||
        x.status === "retry_wait",
    )
  );
}
