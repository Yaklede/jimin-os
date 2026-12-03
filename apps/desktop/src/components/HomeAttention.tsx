import { AlertTriangle, CalendarClock, ChevronRight, Unplug } from "lucide-react";
import type { ReactNode } from "react";

import type { Task } from "../api/planning";
import { deliveryAttentionCopy } from "../copy/deliveryAttention";
import { homeAttentionCopy as c } from "../copy/homeAttention";

export type HomeAttentionProps = {
  deliveryFailures: number;
  overdueTasks: readonly Task[];
  connectionIssues: readonly string[];
  onOpenDelivery(): void;
  onOpenOverdue(): void;
  onOpenSettings(): void;
  /** One line of pills under the AI briefing, which already says why each one matters. */
  compact?: boolean;
};

/**
 * What must never slip, above everything else on the home: writes that did not reach
 * Redmine or Chat, tasks past their deadline, and connections that stopped syncing.
 * Renders nothing when all three are clear, so a calm day stays calm.
 */
export function HomeAttention({
  deliveryFailures,
  overdueTasks,
  connectionIssues,
  onOpenDelivery,
  onOpenOverdue,
  onOpenSettings,
  compact = false,
}: HomeAttentionProps) {
  const rows: ReactNode[] = [];
  if (deliveryFailures > 0)
    rows.push(
      <Row key="delivery" tone="danger" icon={<AlertTriangle />} onOpen={onOpenDelivery}
        title={compact ? c.short.delivery(deliveryFailures) : deliveryAttentionCopy.count(deliveryFailures)} detail={c.deliveryDetail} />,
    );
  if (connectionIssues.length > 0)
    rows.push(
      <Row key="connection" tone="danger" icon={<Unplug />} onOpen={onOpenSettings}
        title={compact ? c.short.connection(connectionIssues.length) : c.connection(connectionIssues)} detail={c.connectionDetail} />,
    );
  if (overdueTasks.length > 0)
    rows.push(
      <Row key="overdue" tone="warning" icon={<CalendarClock />} onOpen={onOpenOverdue}
        title={compact ? c.short.overdue(overdueTasks.length) : c.overdue(overdueTasks.length)}
        detail={c.overdueDetail(overdueTasks[0].title, overdueTasks.length - 1)} />,
    );
  if (!rows.length) return null;
  return (
    <section className="home-attention" data-compact={compact || undefined} aria-label={c.label}>
      <ul>{rows}</ul>
    </section>
  );
}

function Row({ tone, icon, title, detail, onOpen }: {
  tone: "danger" | "warning";
  icon: ReactNode;
  title: string;
  detail: string;
  onOpen(): void;
}) {
  return (
    <li>
      <button type="button" className="home-attention__row focus-visible-control" data-tone={tone} onClick={onOpen}>
        <span className="home-attention__icon" aria-hidden="true">{icon}</span>
        <span className="home-attention__copy">
          <strong>{title}</strong>{" "}
          <small>{detail}</small>
        </span>
        <ChevronRight className="home-attention__chevron" aria-hidden="true" />
      </button>
    </li>
  );
}
