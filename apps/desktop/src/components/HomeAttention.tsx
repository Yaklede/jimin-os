import {
  AlertTriangle,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  Unplug,
  X,
} from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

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
  /** One button that says how many kinds need a look; the pills open beneath it on demand. */
  folded?: boolean;
};

/**
 * What must never slip, above everything else on the home: writes that did not reach
 * Redmine or Chat, tasks past their deadline, and connections that stopped syncing.
 * Renders nothing when all three are clear, so a calm day stays calm. Each kind can be muted
 * on its own; it comes back only when its count grows, and the full lists stay in their places.
 */
export function HomeAttention({
  deliveryFailures,
  overdueTasks,
  connectionIssues,
  onOpenDelivery,
  onOpenOverdue,
  onOpenSettings,
  compact = false,
  folded = false,
}: HomeAttentionProps) {
  const counts: Counts = {
    delivery: deliveryFailures,
    connection: connectionIssues.length,
    overdue: overdueTasks.length,
  };
  const [muted, setMuted] = useState(readMuted);
  // A muted kind stays off until its count grows past what was muted. When the count falls,
  // the mark falls with it, so a later new failure always shows again.
  useEffect(() => {
    const lowered = lowerMuted(muted, counts);
    if (lowered !== muted) {
      writeMuted(lowered);
      setMuted(lowered);
    }
  });
  const section = useRef<HTMLElement>(null);
  const fold = useRef<HTMLButtonElement>(null);
  const popoverId = useId();
  const shown = (kind: Kind) => counts[kind] > (muted[kind] ?? 0);
  const order = (["delivery", "connection", "overdue"] as const).filter(shown);
  const mute = (kind: Kind) => {
    const index = order.indexOf(kind);
    const next = { ...muted, [kind]: counts[kind] };
    writeMuted(next);
    setMuted(next);
    // Keep focus in the row of pills: the next pill, else the previous one, else the page moves on.
    requestAnimationFrame(() => {
      const rows =
        section.current?.querySelectorAll<HTMLButtonElement>(
          ".home-attention__row",
        ) ?? [];
      rows[Math.min(index, rows.length - 1)]?.focus();
    });
  };

  const rows: ReactNode[] = [];
  if (shown("delivery"))
    rows.push(
      <Row
        key="delivery"
        tone="danger"
        icon={<AlertTriangle />}
        onOpen={onOpenDelivery}
        onMute={() => mute("delivery")}
        title={
          compact
            ? c.short.delivery(deliveryFailures)
            : deliveryAttentionCopy.count(deliveryFailures)
        }
        detail={c.deliveryDetail}
      />,
    );
  if (shown("connection"))
    rows.push(
      <Row
        key="connection"
        tone="danger"
        icon={<Unplug />}
        onOpen={onOpenSettings}
        onMute={() => mute("connection")}
        title={
          compact
            ? c.short.connection(connectionIssues.length)
            : c.connection(connectionIssues)
        }
        detail={c.connectionDetail}
      />,
    );
  if (shown("overdue"))
    rows.push(
      <Row
        key="overdue"
        tone="warning"
        icon={<CalendarClock />}
        onOpen={onOpenOverdue}
        onMute={() => mute("overdue")}
        title={
          compact
            ? c.short.overdue(overdueTasks.length)
            : c.overdue(overdueTasks.length)
        }
        detail={c.overdueDetail(overdueTasks[0].title, overdueTasks.length - 1)}
      />,
    );
  if (!rows.length) return null;
  if (folded) {
    const tone =
      shown("delivery") || shown("connection") ? "danger" : "warning";
    const titles = order.map((kind) =>
      kind === "delivery"
        ? c.short.delivery(deliveryFailures)
        : kind === "connection"
          ? c.short.connection(connectionIssues.length)
          : c.short.overdue(overdueTasks.length),
    );
    return (
      <section
        ref={section}
        className="home-attention"
        data-folded
        aria-label={c.label}
      >
        <button
          ref={fold}
          type="button"
          className="home-attention__fold focus-visible-control"
          data-tone={tone}
          aria-label={`${c.folded(rows.length)}: ${titles.join(", ")}`}
          aria-haspopup="true"
          popoverTarget={popoverId}
        >
          <AlertTriangle aria-hidden="true" />
          {c.foldedLabel}
          <b>{rows.length}</b>
          <ChevronDown aria-hidden="true" />
        </button>
        <div
          id={popoverId}
          popover="auto"
          className="home-attention__popover"
          onToggle={(event) => {
            // Opens beneath its button, left edges aligned, inside the window.
            if (event.newState !== "open" || !fold.current) return;
            const anchor = fold.current.getBoundingClientRect();
            const panel = event.currentTarget;
            panel.style.top = `${anchor.bottom + 8}px`;
            panel.style.left = `${Math.max(
              8,
              Math.min(anchor.left, innerWidth - panel.offsetWidth - 8),
            )}px`;
          }}
        >
          <ul>{rows}</ul>
        </div>
      </section>
    );
  }
  return (
    <section
      ref={section}
      className="home-attention"
      data-compact={compact || undefined}
      aria-label={c.label}
    >
      <ul>{rows}</ul>
    </section>
  );
}

type Kind = "delivery" | "connection" | "overdue";
type Counts = Record<Kind, number>;
const MUTED_KEY = "home-attention-muted";

/** The counts each kind was muted at; a kind shows again only once it has more than that. */
export function lowerMuted(muted: Partial<Counts>, counts: Counts) {
  let next = muted;
  for (const kind of Object.keys(counts) as Kind[]) {
    const mark = muted[kind];
    if (mark !== undefined && counts[kind] < mark)
      next = { ...next, [kind]: counts[kind] };
  }
  return next;
}

function readMuted(): Partial<Counts> {
  try {
    const value = JSON.parse(
      globalThis.localStorage?.getItem(MUTED_KEY) ?? "null",
    ) as Partial<Counts> | null;
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

function writeMuted(value: Partial<Counts>) {
  try {
    globalThis.localStorage?.setItem(MUTED_KEY, JSON.stringify(value));
  } catch {
    // Storage can be unavailable (private mode); muting then lasts until the page reloads.
  }
}

function Row({
  tone,
  icon,
  title,
  detail,
  onOpen,
  onMute,
}: {
  tone: "danger" | "warning";
  icon: ReactNode;
  title: string;
  detail: string;
  onOpen(): void;
  onMute(): void;
}) {
  return (
    <li className="home-attention__item" data-tone={tone}>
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
      <button
        type="button"
        className="home-attention__mute focus-visible-control"
        aria-label={c.mute(title)}
        title={c.muteHint}
        onClick={onMute}
      >
        <X aria-hidden="true" />
      </button>
    </li>
  );
}
