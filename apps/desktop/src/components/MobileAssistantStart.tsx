import {
  ArrowUpRight,
  CalendarClock,
  CheckCheck,
  Inbox,
  ListTodo,
  MessagesSquare,
} from "lucide-react";
import { useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { mobileAssistantHomeCopy as c } from "../copy/mobileAssistantHome";
import { homeChatEntryCopy } from "../copy/homeChatEntry";
import { MobileAssistantHeaderHost, MobileAssistantMenuHost } from "./mobileAssistantHeader";
import { RepresentativeImage } from "./RepresentativeImage";

export type AssistantShortcut = "new" | "today" | "completion" | "scheduled";
export type AssistantNudge = {
  id: string;
  title: string;
  kind: "urgent" | "owner";
};

export function MobileAssistantHeader({
  onHistory,
  mode,
}: {
  onHistory(): void;
  mode: ReactNode;
}) {
  const host = useContext(MobileAssistantHeaderHost);
  const menu = useContext(MobileAssistantMenuHost);
  const toolbar = (
    <div className="mobile-assistant-header">
      <button
        type="button"
        id="home-chat-history"
        className="mobile-assistant-header__history focus-visible-control"
        aria-label={homeChatEntryCopy.history}
        title={homeChatEntryCopy.history}
        onClick={onHistory}
      >
        {/* A labelled control: a bare three-line icon reads as the app menu, but this opens past conversations. */}
        <MessagesSquare aria-hidden="true" />
        <span aria-hidden="true">{homeChatEntryCopy.historyShort}</span>
      </button>
      <span className="mobile-assistant-header__name">{c.name}</span>
      {/* The mode switch lives in the ⋯ menu when the shell offers one; the toolbar stays a name. */}
      {!menu && mode}
    </div>
  );
  return <>
    {host ? createPortal(toolbar, host) : toolbar}
    {menu && createPortal(mode, menu)}
  </>;
}

export function MobileAssistantGreeting({
  nudge,
  onReview,
}: {
  nudge?: AssistantNudge;
  onReview(id: string): void;
}) {
  return (
    <div className="mobile-assistant-greeting">
      <span className="mobile-assistant-greeting__portrait" aria-hidden="true">
        <RepresentativeImage />
      </span>
      <h1 id="home-overview-title" tabIndex={-1}>
        {c.greeting}
      </h1>
      {nudge && (
        <button
          type="button"
          id="mobile-assistant-nudge"
          className="mobile-assistant-nudge focus-visible-control"
          onClick={() => onReview(nudge.id)}
        >
          <span>{c[nudge.kind]}</span>
          <strong>{nudge.title}</strong>
          <ArrowUpRight aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export function MobileAssistantShortcuts({
  counts,
  selected,
  hasScheduled,
  onOpen,
}: {
  selected?: string;
  hasScheduled?: boolean;
  counts: Partial<Record<AssistantShortcut, number | string>>;
  onOpen(key: AssistantShortcut): void;
}) {
  return (["new", "today", "completion", "scheduled"] as const)
    .filter((key) => key !== "scheduled" || hasScheduled)
    .map((key) => {
      const Icon = {
        new: Inbox,
        today: ListTodo,
        completion: CheckCheck,
        scheduled: CalendarClock,
      }[key];
      const count = counts[key];
      return (
        <button
          key={key}
          id={`mobile-assistant-${key}`}
          type="button"
          className="mobile-assistant-shortcut focus-visible-control"
          aria-label={`${c[key]}${count != null ? ` ${count}건` : ""} ${c.action[key]}`}
          aria-pressed={selected === key}
          aria-controls="mobile-assistant-report"
          onClick={() => onOpen(key)}
        >
          <span
            className="mobile-assistant-shortcut__symbol"
            aria-hidden="true"
          >
            <Icon />
            {count != null && (
              <span className="mobile-assistant-shortcut__count">{count}</span>
            )}
          </span>
          <span>{c[key]}</span>
        </button>
      );
    });
}
