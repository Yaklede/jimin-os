import {
  AlertTriangle,
  BellOff,
  CalendarClock,
  ChevronRight,
  Eye,
  Unplug,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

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
  /** One line of pills; the reason for each sits in its accessible name and hover hint. */
  compact?: boolean;
};

/**
 * What must never slip, above everything else on the home: writes that did not reach
 * Redmine or Chat, tasks past their deadline, and connections that stopped syncing.
 * Renders nothing when all three are clear, so a calm day stays calm. It can be folded for
 * today and opened again; a new item, or a higher count, unfolds it on its own.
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
  const counts = {
    delivery: deliveryFailures,
    connection: connectionIssues.length,
    overdue: overdueTasks.length,
  };
  const [hiddenAt, setHiddenAt] = useState(readHidden);
  // Hiding lasts for today only, and only for what was there when it was hidden: anything new shows again.
  const hidden =
    hiddenAt !== undefined &&
    hiddenAt.day === localDay() &&
    counts.delivery <= hiddenAt.delivery &&
    counts.connection <= hiddenAt.connection &&
    counts.overdue <= hiddenAt.overdue;
  const moveFocus = useRef<"hidden" | "shown" | undefined>(undefined);
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = undefined;
    section.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, [hidden]);
  const hide = () => {
    const value = { day: localDay(), ...counts };
    writeHidden(value);
    moveFocus.current = "hidden";
    setHiddenAt(value);
  };
  const show = () => {
    writeHidden(undefined);
    moveFocus.current = "shown";
    setHiddenAt(undefined);
  };

  const rows: ReactNode[] = [];
  if (deliveryFailures > 0)
    rows.push(
      <Row
        key="delivery"
        tone="danger"
        icon={<AlertTriangle />}
        onOpen={onOpenDelivery}
        title={
          compact
            ? c.short.delivery(deliveryFailures)
            : deliveryAttentionCopy.count(deliveryFailures)
        }
        detail={c.deliveryDetail}
      />,
    );
  if (connectionIssues.length > 0)
    rows.push(
      <Row
        key="connection"
        tone="danger"
        icon={<Unplug />}
        onOpen={onOpenSettings}
        title={
          compact
            ? c.short.connection(connectionIssues.length)
            : c.connection(connectionIssues)
        }
        detail={c.connectionDetail}
      />,
    );
  if (overdueTasks.length > 0)
    rows.push(
      <Row
        key="overdue"
        tone="warning"
        icon={<CalendarClock />}
        onOpen={onOpenOverdue}
        title={
          compact
            ? c.short.overdue(overdueTasks.length)
            : c.overdue(overdueTasks.length)
        }
        detail={c.overdueDetail(overdueTasks[0].title, overdueTasks.length - 1)}
      />,
    );
  if (!rows.length) return null;
  if (hidden)
    return (
      <section
        ref={section}
        className="home-attention"
        data-compact={compact || undefined}
        data-hidden="true"
        aria-label={c.label}
      >
        <button
          type="button"
          className="home-attention__reopen focus-visible-control"
          onClick={show}
        >
          <Eye aria-hidden="true" />
          {c.showHidden(rows.length)}
        </button>
      </section>
    );
  return (
    <section
      ref={section}
      className="home-attention"
      data-compact={compact || undefined}
      aria-label={c.label}
    >
      <ul>{rows}</ul>
      <button
        type="button"
        className="home-attention__hide focus-visible-control"
        onClick={hide}
      >
        <BellOff aria-hidden="true" />
        {c.hideToday}
      </button>
    </section>
  );
}

type HiddenAttention = {
  day: string;
  delivery: number;
  connection: number;
  overdue: number;
};
const HIDDEN_KEY = "home-attention-hidden";

function localDay(): string {
  const now = new Date();
  return `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
}

function readHidden(): HiddenAttention | undefined {
  try {
    const value = JSON.parse(
      globalThis.localStorage?.getItem(HIDDEN_KEY) ?? "null",
    ) as HiddenAttention | null;
    return value && value.day === localDay() ? value : undefined;
  } catch {
    return undefined;
  }
}

function writeHidden(value: HiddenAttention | undefined) {
  try {
    if (value)
      globalThis.localStorage?.setItem(HIDDEN_KEY, JSON.stringify(value));
    else globalThis.localStorage?.removeItem(HIDDEN_KEY);
  } catch {
    // Storage can be unavailable (private mode); hiding then lasts until the page reloads.
  }
}

function Row({
  tone,
  icon,
  title,
  detail,
  onOpen,
}: {
  tone: "danger" | "warning";
  icon: ReactNode;
  title: string;
  detail: string;
  onOpen(): void;
}) {
  return (
    <li>
      <button
        type="button"
        className="home-attention__row focus-visible-control"
        data-tone={tone}
        title={detail}
        onClick={onOpen}
      >
        <span className="home-attention__icon" aria-hidden="true">
          {icon}
        </span>
        <span className="home-attention__copy">
          <strong>{title}</strong> <small>{detail}</small>
        </span>
        <ChevronRight className="home-attention__chevron" aria-hidden="true" />
      </button>
    </li>
  );
}
