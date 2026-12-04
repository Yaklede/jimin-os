import {
  projectInflowPromotionReadiness,
  type ProjectInflowItem,
} from "./api/googleChat";
import { homeInflowByReceivedDate } from "./home-inflow-dates";

export function selectHomeUrgentBug(inflow: ProjectInflowItem[]) {
  return homeInflowByReceivedDate(inflow).find(
    (item) =>
      item.status === "pending" &&
      !item.reviewed &&
      !item.promotedTaskId &&
      item.suggestedTaskTitle.trim() &&
      item.urgentBugEvidence?.productionImpact?.quote.trim() &&
      item.urgentBugEvidence?.immediateFix?.quote.trim() &&
      projectInflowPromotionReadiness(item).canPromote,
  );
}
