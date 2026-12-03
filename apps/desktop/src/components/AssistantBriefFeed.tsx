import { isApprovalUndone } from "../approvalHold";
import { Check, ChevronRight, CheckCheck } from "lucide-react";
import { type CSSProperties, type KeyboardEvent, type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";

import type { ProjectInflowItem } from "../api/googleChat";
import type { AssistantBrief, AssistantCard } from "../assistantBrief";
import { assistantBriefCopy as c } from "../copy/assistantBrief";
import { requestStudioCopy as studio } from "../copy/requestStudio";
import { mobileAssistantHomeCopy as mobileText } from "../copy/mobileAssistantHome";
import { formatHomeInflowAge } from "../home-inflow-dates";
import { editableShortcutTarget } from "../keyboardShortcuts";
import { ActivityOrb, AssistantLoadingMeter } from "./AssistantActivity";
import { clearSavedInflowDraft, quickPromotionInput, type PromoteInflowInput } from "./ProjectInflowPanel";
import { RepresentativeImage } from "./RepresentativeImage";
import "./assistantBriefFeed.css";

type Receipt = { id: string; title: string; assignee?: string; due?: string };

export type AssistantBriefFeedProps = {
  mode: "desk" | "phone";
  brief: AssistantBrief | undefined;
  loading: boolean;
  completionCount?: string;
  now: Date;
  openItemId?: string;
  onPromote(item: ProjectInflowItem, input: PromoteInflowInput): Promise<void>;
  onOpen(item: ProjectInflowItem): void;
  onOpenAll(): void;
  onOpenCompletion(): void;
  footer?: ReactNode;
  /** What must not slip: shown right under the briefing, before any card. */
  attention?: ReactNode;
  /** The request whose approval is waiting a few seconds and can still be taken back. */
  heldItemId?: string;
  attentionCounts?: { failures: number; overdue: number; connections: number };
};

const motionQuery = "(prefers-reduced-motion: reduce)";
function watchMotion(listener: () => void) {
  const media = window.matchMedia(motionQuery);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}
const reducedMotion = () => window.matchMedia(motionQuery).matches;

// The briefing is written out once per app session; later visits show it at once.
let briefStreamed = false;

export function AssistantBriefFeed({
  mode, brief, loading, completionCount, now, openItemId, onPromote, onOpen, onOpenAll, onOpenCompletion, footer,
  attention, attentionCounts, heldItemId,
}: AssistantBriefFeedProps) {
  const reduced = useSyncExternalStore(watchMotion, reducedMotion, () => true);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const ready = Boolean(brief) && !loading;
  const completion = Number.parseInt(completionCount ?? "", 10) || 0;
  const segments = brief ? [
    ...c.summary(brief.counts, brief.newCount, completion),
    ...(attentionCounts ? c.attention(attentionCounts.failures, attentionCounts.overdue, attentionCounts.connections) : []),
  ] : [];
  const fullText = segments.map(s => s.text).join("");
  const [shown, setShown] = useState(() => briefStreamed ? Infinity : 0);
  useEffect(() => {
    if (!ready || shown >= fullText.length) return;
    if (reduced) { briefStreamed = true; setShown(Infinity); return; }
    const timer = window.setInterval(() => setShown(n => {
      const next = n + 2;
      if (next >= fullText.length) { briefStreamed = true; window.clearInterval(timer); return Infinity; }
      return next;
    }), 22);
    return () => window.clearInterval(timer);
  }, [ready, reduced, fullText.length, shown]);
  const streaming = ready && shown < fullText.length;
  const cardsVisible = ready && !streaming;
  const cards = brief?.cards ?? [];
  const feedRef = useRef<HTMLDivElement>(null);

  function moveCard(event: KeyboardEvent<HTMLDivElement>) {
    if (mode !== "desk" || event.altKey || event.metaKey || event.ctrlKey || editableShortcutTarget(event.target)) return;
    const key = event.key.toLowerCase();
    if (key !== "j" && key !== "k") return;
    const list = [...(feedRef.current?.querySelectorAll<HTMLElement>(".assistant-card") ?? [])];
    if (!list.length) return;
    event.preventDefault();
    const current = list.findIndex(card => card.contains(document.activeElement));
    const next = list[Math.max(0, Math.min(list.length - 1, current < 0 ? 0 : current + (key === "j" ? 1 : -1)))];
    next.focus();
    next.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
  }

  return (
    <div ref={feedRef} className="assistant-feed" data-mode={mode} aria-label={c.label} role="region" onKeyDown={moveCard}>
      <section className="assistant-feed__brief" aria-live="polite" aria-busy={!ready || streaming}>
        <span className="assistant-feed__portrait" data-thinking={!ready || streaming}>
          <RepresentativeImage />
          {(!ready || streaming) && !reduced && <span className="assistant-feed__orb"><ActivityOrb state={ready ? "composing" : "working"} /></span>}
        </span>
        <div className="assistant-feed__brief-body">
          <p className="assistant-feed__who">{c.who} · {c.briefAt(now.toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" }))}</p>
          {!ready ? <AssistantLoadingMeter label={mobileText.reading} /> : (
            <BriefText phone={mode === "phone"}>
              <span>{c.greeting(now.getHours())} </span>
              {renderSegments(segments, shown)}
              {streaming && <span className="assistant-feed__caret" aria-hidden="true" />}
            </BriefText>
          )}
        </div>
      </section>

      {ready && attention}

      {cardsVisible && <>
        {receipts.map(receipt => <p key={receipt.id} className="assistant-receipt" role="status">
          <span className="assistant-receipt__check" aria-hidden="true"><Check /></span>
          <span><strong>{c.receipt(receipt.title, receipt.assignee)}</strong>{receipt.due && ` · ${receipt.due}`} · {c.receiptDone}</span>
        </p>)}
        {(cards.length > 0 || completion > 0) && <h2 className="assistant-feed__section">{c.section}</h2>}
        <div className={mode === "phone" ? "assistant-deck" : "assistant-stack"}>
        {cards.map((card, index) => <AssistantActionCard key={card.item.id} card={card} index={index} now={now}
          open={openItemId === card.item.id} held={heldItemId === card.item.id} onOpen={() => onOpen(card.item)}
          onPromote={async (input) => {
            await onPromote(card.item, input);
            clearSavedInflowDraft(card.item);
            setReceipts(list => [...list, { id: card.item.id, title: input.title, assignee: input.assigneeName, due: dueLabel(input.dueAt, now) }]);
          }} />)}
        {completion > 0 && <article className="assistant-card" tabIndex={-1} data-kind="completion" style={{ "--card-index": cards.length } as CSSProperties}>
          <p className="assistant-card__kicker"><span className="assistant-card__dot" aria-hidden="true" />{c.chips.completion}</p>
          <h3 className="assistant-card__title">{c.completionTitle(completionCount ?? String(completion))}</h3>
          <p className="assistant-card__say">{c.completionSay}</p>
          <div className="assistant-card__actions">
            <button type="button" className="primary-button focus-visible-control" onClick={onOpenCompletion}>
              <CheckCheck aria-hidden="true" />{c.completionOpen}
            </button>
          </div>
        </article>}
        </div>
        {!cards.length && !completion && receipts.length > 0 && <p className="assistant-feed__quiet">{c.allDone}</p>}
        <p className="assistant-feed__quiet">
          {brief && brief.quietCount > 0 && <span>{c.quiet(brief.quietCount)}</span>}
          <button type="button" className="assistant-feed__link focus-visible-control" onClick={onOpenAll}>
            {c.openAll}<ChevronRight aria-hidden="true" />
          </button>
        </p>
        {footer}
      </>}
    </div>
  );
}

function BriefText({ phone, children }: { phone: boolean; children: ReactNode }) {
  // On the phone the briefing is the page heading; on the desk the header keeps it.
  return phone
    ? <h1 id="home-overview-title" tabIndex={-1} className="assistant-feed__text">{children}</h1>
    : <p className="assistant-feed__text">{children}</p>;
}

function renderSegments(segments: { text: string; strong?: boolean }[], shown: number) {
  let left = shown;
  return segments.map((segment, i) => {
    if (left <= 0) return null;
    const text = segment.text.slice(0, left);
    left -= segment.text.length;
    return segment.strong ? <strong key={i}>{text}</strong> : <span key={i}>{text}</span>;
  });
}

function dueLabel(iso: string | null | undefined, now: Date) {
  if (!iso) return undefined;
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return undefined;
  // One pattern with the plan screen: a near day by name, then "오후 3:00".
  const time = date.toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit", hour12: true });
  const sameDay = date.toDateString() === now.toDateString();
  const tomorrow = new Date(now); tomorrow.setDate(now.getDate() + 1);
  if (sameDay) return `오늘 ${time}`;
  if (date.toDateString() === tomorrow.toDateString()) return `내일 ${time}`;
  return `${date.getMonth() + 1}월 ${date.getDate()}일 ${time}`;
}

function AssistantActionCard({ card, index, now, open, held, onOpen, onPromote }: {
  card: AssistantCard;
  index: number;
  now: Date;
  open: boolean;
  held: boolean;
  onOpen(): void;
  onPromote(input: PromoteInflowInput): Promise<void>;
}) {
  const { item, decision, kind } = card;
  const [picked, setPicked] = useState<string>();
  const [working, setWorking] = useState(false);
  const [failed, setFailed] = useState(false);
  const input = quickPromotionInput(item, picked ? { assigneeName: picked } : {});
  const needsOwner = !input && (kind === "owner" || (kind === "urgent" && decision?.missing.includes("assignee"))) && !picked;
  const options = (item.assigneeOptions ?? []).slice(0, 4);
  const evidence = item.assignmentEvidence;
  const assignee = picked ?? (decision?.assignee || undefined);
  const age = formatHomeInflowAge(Date.parse(item.receivedAt), now.getTime());
  const quote = kind === "urgent" ? item.urgentBugEvidence?.productionImpact.quote
    : evidence?.assignee?.quote ?? evidence?.deadline?.quote ?? evidence?.priority?.quote;
  const missing = decision?.missing.filter(field => field !== "basis").map(field => studio.fields[field]).join("·");
  const say = kind === "urgent" ? c.say.urgent(Boolean(input)) : kind === "ready" ? c.say.ready
    : kind === "owner" ? c.say.owner : c.say.judgment(missing || studio.fields.basis);
  const due = dueLabel(item.suggestedDueAt, now);
  const notify = Boolean(input?.assigneeName && item.notifiableAssigneeNames?.includes(input.assigneeName));
  const itsmId = input?.itsmIssueUrl && !input.skipItsmSync ? input.itsmIssueUrl.split("/issues/").pop() : undefined;
  const writes = input ? c.writes([
    notify && input.assigneeName ? c.writeNotify(input.assigneeName) : c.writeNoNotify,
    c.writeReply,
    ...(itsmId ? [c.writeItsm(itsmId)] : []),
  ]) : undefined;

  async function approve() {
    if (!input || working) return;
    setWorking(true);
    setFailed(false);
    try {
      await onPromote(input);
    } catch (error) {
      setFailed(!isApprovalUndone(error));
      setWorking(false);
    }
  }

  return (
    <article className="assistant-card" tabIndex={-1} data-kind={kind} data-open={open || undefined} data-working={working || undefined}
      aria-labelledby={`assistant-card-${item.id}`} style={{ "--card-index": index } as CSSProperties}>
      <p className="assistant-card__kicker">
        <span className="assistant-card__dot" aria-hidden="true" />
        <span>{c.kind[kind]}</span>
        <span className="assistant-card__meta">{c.sender(item.senderName, age)}</span>
      </p>
      <h3 id={`assistant-card-${item.id}`} className="assistant-card__title">{item.suggestedTaskTitle || item.analysisSummary || item.sourceName}</h3>
      <p className="assistant-card__say">{say}</p>
      <dl className="assistant-card__fields">
        <div><dt>{c.field.assignee}</dt><dd data-missing={!assignee || undefined}>{assignee ?? c.choose}</dd></div>
        <div><dt>{c.field.priority}{!evidence?.priority?.quote && kind !== "urgent" && <AiTag />}</dt><dd>{c.priority(item.suggestedPriority)}</dd></div>
        <div><dt>{c.field.deadline}{!evidence?.deadline?.quote && <AiTag />}</dt><dd data-missing={!due || undefined}>{due ?? c.choose}</dd></div>
      </dl>
      {quote && <blockquote className="assistant-card__quote">“{quote}”</blockquote>}
      {(needsOwner || picked) && options.length > 0 && <div className="assistant-card__pick" role="group" aria-label={c.pick}>
        {options.map(name => <button key={name} type="button" className="focus-visible-control" aria-pressed={picked === name}
          disabled={working} onClick={() => setPicked(previous => previous === name ? undefined : name)}>
          <span aria-hidden="true">{name.slice(0, 1)}</span>{name}
        </button>)}
      </div>}
      {writes && !working && <p className="assistant-card__writes">{writes}</p>}
      {working ? <AssistantLoadingMeter label={held ? c.holding(input?.assigneeName) : c.working(input?.assigneeName, notify)} /> : <div className="assistant-card__actions">
        <button type="button" className="text-button focus-visible-control" aria-expanded={open} onClick={onOpen}>
          {c.evidence}<ChevronRight aria-hidden="true" />
        </button>
        {input ? <button type="button" className="primary-button focus-visible-control" onClick={() => void approve()}>
          {picked ? c.assignTo(picked) : c.approve}
        </button> : needsOwner ? <button type="button" className="primary-button focus-visible-control" disabled>{c.chooseFirst}</button>
          : <button type="button" className="secondary-button focus-visible-control" onClick={onOpen}>{c.review}</button>}
      </div>}
      {failed && <p className="assistant-card__error" role="alert">{c.failed}</p>}
    </article>
  );
}

function AiTag() {
  return <span className="assistant-card__ai" title={c.aiHint}>{c.ai}</span>;
}
