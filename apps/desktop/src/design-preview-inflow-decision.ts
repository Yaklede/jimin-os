import type { ProjectInflowItem } from "./api/googleChat";
import type { Task } from "./api/planning";

// Decisions affect only the synthetic data owned by this preview session.
export function applyDesignPreviewInflowDecision(
  item: ProjectInflowItem,
  tasks: Task[],
  input: unknown,
): Response {
  const invalid = () =>
    Response.json({ error: "preview_invalid_decision" }, { status: 400 });
  if (!input || typeof input !== "object") return invalid();
  const values = input as Record<string, unknown>;
  if (values.expectedVersion !== item.version) {
    return Response.json(
      { error: "preview_decision_conflict" },
      { status: 409 },
    );
  }
  if (values.decision === "retry_completion" && item.status === "promoted") {
    item.completionStatus = "sent";
    item.completionReactionCompleted = true;
    item.completionReplyCompleted = true;
    item.completionErrorCode = null;
    item.version += 1;
    return Response.json(item);
  }
  if (
    values.decision === "retry_dismissal_reply" &&
    item.status === "dismissed" &&
    item.dismissalReplyStatus === "failed"
  ) {
    item.dismissalReplyStatus = "sent";
    item.version += 1;
    return Response.json(item);
  }
  if (item.status !== "pending") return invalid();
  if (values.decision === "mark_seen" || values.decision === "dismiss") {
    if (values.decision === "mark_seen") item.reviewed = true;
    else {
      item.status = "dismissed";
      item.dismissalReason =
        typeof values.reason === "string" ? values.reason : null;
    }
    item.version += 1;
    return Response.json(item);
  }
  if (values.decision !== "promote") return invalid();
  if (
    values.conversationId !== item.conversationId ||
    values.representativeItemId !== item.representativeItemId ||
    values.expectedSourceRevision !== item.sourceRevision ||
    values.expectedAnalyzedRevision !== item.analyzedRevision
  ) {
    return Response.json(
      { error: "preview_analysis_changed" },
      { status: 409 },
    );
  }
  if (
    (values.workKind !== undefined &&
      !["general", "verification", "development"].includes(
        String(values.workKind),
      )) ||
    typeof values.title !== "string" ||
    !values.title.trim() ||
    typeof values.notes !== "string" ||
    typeof values.priority !== "number" ||
    ![0, 1, 2, 3].includes(values.priority) ||
    (values.assigneeName !== undefined &&
      (typeof values.assigneeName !== "string" ||
        !item.assigneeOptions.includes(values.assigneeName))) ||
    (values.withoutDeadline !== true &&
      (values.withoutDeadline !== false ||
        typeof values.dueAt !== "string" ||
        !Number.isFinite(Date.parse(values.dueAt))))
  )
    return invalid();

  const task: Task = {
    id: `preview-inflow-task-${item.id}`,
    projectId: item.projectId,
    title: values.title.trim(),
    notes: values.notes.trim(),
    assigneeName:
      typeof values.assigneeName === "string" ? values.assigneeName : null,
    status: "open",
    workKind: (values.workKind as Task["workKind"]) ?? "general",
    completionNote: null,
    priority: Number(values.priority),
    dueAt: values.withoutDeadline === true ? null : String(values.dueAt),
    createdAt: new Date().toISOString(),
    completedAt: null,
    version: 1,
  };
  tasks.push(task);
  item.status = "promoted";
  item.promotedTaskId = task.id;
  item.version += 1;
  // The preview never claims to have sent notifications or changed Chat messages.
  item.completionStatus = "not_requested";
  return Response.json({ ...item, registeredTask: task });
}
