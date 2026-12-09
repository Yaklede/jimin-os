import {
  PlanningRequestError,
  type ScheduleEntry,
  type Task,
} from "./planning";
import {
  normalizeProjectInflowItem,
  type ProjectInflowItem,
} from "./googleChat";
import {
  fetchWeeklyReport,
  fetchWorkspaces,
  type WeeklyReport,
} from "./projects";
import { requestJson, withinDeadline } from "./request";

export interface Recommendation {
  id: string;
  workspaceId: string | null;
  projectId: string | null;
  goalId: string | null;
  signalId: string | null;
  title: string;
  rationale: string;
  expectedEffect: string;
  riskSummary: string | null;
  confidence: number;
  urgency: number;
  impact: number;
  riskLevel: number;
  effortMinutes: number | null;
  suggestedActionKind:
    | "review"
    | "create_task"
    | "update_task"
    | "create_schedule"
    | "update_project"
    | "run_webhook"
    | "request_analysis"
    | null;
  suggestedEntityId: string | null;
  status:
    | "pending"
    | "approved"
    | "rejected"
    | "deferred"
    | "analysis_requested"
    | "executing"
    | "executed"
    | "failed"
    | "expired";
  validUntil: string | null;
  revisitAt: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface HomeSnapshot {
  unavailableSections?: string[];
  deliveryRecovery?: import("./deliveryRecovery").DeliveryRecovery[];
  schedule: ScheduleEntry[];
  tasks: Task[];
  dueTasks: Task[];
  inflow: ProjectInflowItem[];
  recentInflow: ProjectInflowItem[];
  recommendations: Recommendation[];
  weeklyReports: WeeklyReport[];
}

export function requireDecisionInflow(
  snapshot: HomeSnapshot | undefined,
): ProjectInflowItem[] {
  if (!snapshot) {
    throw new Error("home snapshot unavailable");
  }
  return snapshot.inflow;
}

export async function fetchHomeSnapshot(
  baseUrl: string,
  access: string,
  from: Date,
  to: Date,
  signal?: AbortSignal,
): Promise<HomeSnapshot> {
  const url = new URL(`${normalizeBaseUrl(baseUrl)}/v1/home`, browserOrigin());
  url.searchParams.set("from", from.toISOString());
  url.searchParams.set("to", to.toISOString());

  const { response, body } = await requestJson(
    url.toString(),
    {
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${access}`,
      },
    },
    { signal },
  );
  if (!response.ok || !isHomeSnapshot(body)) {
    throw errorFromStatus(response.status);
  }
  const unavailableSections = Array.isArray(body.unavailableSections)
    ? body.unavailableSections.filter(
        (section): section is string => typeof section === "string",
      )
    : [];
  const weeklyReports = Array.isArray(body.weeklyReports)
    ? body.weeklyReports
    : await withinDeadline(
        (fallbackSignal) =>
          fetchWeeklyReportsFromCompatibleServer(
            baseUrl,
            access,
            fallbackSignal,
          ),
        { signal, timeoutMs: 2_000 },
      ).catch(() => {
        unavailableSections.push("weeklyReports");
        return [];
      });
  return {
    unavailableSections,
    deliveryRecovery: Array.isArray(body.deliveryRecovery)
      ? body.deliveryRecovery
      : [],
    schedule: body.schedule,
    tasks: body.tasks,
    dueTasks: Array.isArray(body.dueTasks) ? body.dueTasks : [],
    inflow: Array.isArray(body.inflow)
      ? body.inflow.map(normalizeProjectInflowItem)
      : [],
    recentInflow: Array.isArray(body.recentInflow)
      ? body.recentInflow.map(normalizeProjectInflowItem)
      : [],
    recommendations: Array.isArray(body.recommendations)
      ? body.recommendations
      : [],
    weeklyReports,
  };
}

async function fetchWeeklyReportsFromCompatibleServer(
  baseUrl: string,
  access: string,
  signal?: AbortSignal,
): Promise<WeeklyReport[]> {
  try {
    const workspaces = await fetchWorkspaces(baseUrl, access, signal);
    const reports = await Promise.all(
      workspaces.map((workspace) =>
        fetchWeeklyReport(
          baseUrl,
          access,
          workspace.id,
          undefined,
          signal,
        ).catch(() => undefined),
      ),
    );
    return reports.filter(
      (report): report is WeeklyReport => report !== undefined,
    );
  } catch {
    return [];
  }
}

function normalizeBaseUrl(value: string): string {
  return value.replace(/\/$/, "");
}

function browserOrigin(): string {
  return typeof window === "undefined"
    ? "https://jimin-os.local"
    : window.location.origin;
}

function errorFromStatus(status: number): PlanningRequestError {
  if (status === 401) return new PlanningRequestError("unauthorized");
  if (status === 409) return new PlanningRequestError("conflict");
  if (status >= 400 && status < 500) return new PlanningRequestError("invalid");
  return new PlanningRequestError("unavailable");
}

function isHomeSnapshot(value: unknown): value is HomeSnapshot {
  return (
    isRecord(value) &&
    Array.isArray(value.schedule) &&
    Array.isArray(value.tasks)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
