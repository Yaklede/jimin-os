import {
  projectInflowPromotionReadiness,
  type ProjectInflowItem,
} from "./api/googleChat";
import { itsmSyncCandidates } from "./itsmSync";

type SourcedField = "assignee" | "priority" | "deadline";
export type DecisionField =
  SourcedField | "title" | "ticket" | "replies" | "basis";
type DecisionInputs = {
  title: string;
  assignee: string;
  unassignedByChoice: boolean;
  priorityChosen: boolean;
  deadlineChosen: boolean;
  ticketChosen: boolean;
  newerReplies: boolean;
  manuallySet: Partial<Record<SourcedField, boolean>>;
};
export function isAssignmentPriority(value: unknown) {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 3
  );
}

/** Classification of an actual actionable proposal, never a proxy for analysis completion. */
export function homeAssignmentDecision(
  item: ProjectInflowItem,
  override: Partial<DecisionInputs> = {},
) {
  if (
    item.status !== "pending" ||
    item.reviewed ||
    item.promotedTaskId ||
    !projectInflowPromotionReadiness(item).canPromote
  )
    return;
  const proposal = {
    title: item.suggestedTaskTitle ?? "",
    assignee: item.suggestedAssigneeName ?? "",
    unassignedByChoice: false,
    priorityChosen: isAssignmentPriority(item.suggestedPriority),
    deadlineChosen: Boolean(
      item.suggestedDueAt && Number.isFinite(Date.parse(item.suggestedDueAt)),
    ),
    ticketChosen: itsmSyncCandidates(item.referenceDocuments ?? []).length <= 1,
    newerReplies: false,
    manuallySet: {},
    ...override,
  };
  const missing: DecisionField[] = [];
  if (!proposal.title.trim()) missing.push("title");
  if (
    (!proposal.assignee ||
      !item.assigneeOptions?.includes(proposal.assignee)) &&
    !(!proposal.assignee && proposal.unassignedByChoice)
  )
    missing.push("assignee");
  if (!proposal.priorityChosen) missing.push("priority");
  if (!proposal.deadlineChosen) missing.push("deadline");
  if (!proposal.ticketChosen) missing.push("ticket");
  if (proposal.newerReplies) missing.push("replies");
  const unverified = (["assignee", "priority", "deadline"] as const).filter(
    (field) =>
      !proposal.manuallySet[field] &&
      !(field === "assignee" && proposal.unassignedByChoice) &&
      !item.assignmentEvidence?.[field]?.quote?.trim(),
  );
  if (!missing.length && unverified.length) missing.push("basis");
  return {
    kind: missing.length ? ("judgment" as const) : ("ready" as const),
    missing,
    unverified,
    assignee: proposal.assignee,
  };
}
