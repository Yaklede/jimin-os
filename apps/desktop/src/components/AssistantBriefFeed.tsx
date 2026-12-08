import { isApprovalUndone } from "../approvalHold";
import { CheckCheck, ChevronDown, ChevronRight, ChevronUp } from "lucide-react";
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import type { ProjectInflowItem } from "../api/googleChat";
import {
  quotedDeadlineDay,
  type AssistantBrief,
  type AssistantCard,
} from "../assistantBrief";
import { assistantBriefCopy as c } from "../copy/assistantBrief";
import { requestStudioCopy as studio } from "../copy/requestStudio";
import { mobileAssistantHomeCopy as mobileText } from "../copy/mobileAssistantHome";
import { formatHomeInflowAge } from "../home-inflow-dates";
import { editableShortcutTarget } from "../keyboardShortcuts";
import { ActivityOrb, AssistantWorking } from "./AssistantActivity";
import {
  clearSavedInflowDraft,
  quickPromotionInput,
  type PromoteInflowInput,
} from "./ProjectInflowPanel";
import { RepresentativeImage } from "./RepresentativeImage";
import "./assistantBriefFeed.css";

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
  /** The result of the last approval, as one line where its card was. */
  resultLine?: { itemId: string; node: ReactNode };
  /** How many must-not-slip items the attention pills hold: the folded phone briefing names only the total. */
  attentionCount?: number;
};

// The phone briefing reads in full once a day; after that it opens folded to one line, so the
// cards and the shortcut chips are in reach without scrolling past it.
const foldKey = "jimin-os.assistant-brief-seen";
function briefSeenToday(day: string) {
  try {
    return window.localStorage.getItem(foldKey) === day;
  } catch {
    return false;
  }
}
function markBriefSeen(day: string) {
  try {
    window.localStorage.setItem(foldKey, day);
  } catch {
    // Private mode: the briefing simply opens in full again next time.
  }
}

// The list of things to handle can be put away on the phone; the choice stays until changed, and
// the home then offers its destinations as large buttons instead.
const listKey = "jimin-os.assistant-list-hidden";
function listHiddenSaved() {
  try {
    return window.localStorage.getItem(listKey) === "1";
  } catch {
    return false;
  }
}
function saveListHidden(hidden: boolean) {
  try {
    if (hidden) window.localStorage.setItem(listKey, "1");
    else window.localStorage.removeItem(listKey);
  } catch {
    // Private mode: the list simply opens again next time.
  }
}

const motionQuery = "(prefers-reduced-motion: reduce)";
function watchMotion(listener: () => void) {
  const media = window.matchMedia(motionQuery);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}
const reducedMotion = () => window.matchMedia(motionQuery).matches;

export function AssistantBriefFeed({
  mode,
  brief,
  loading,
  completionCount,
  now,
  openItemId,
  onPromote,
  onOpen,
  onOpenAll,
  onOpenCompletion,
  footer,
  attention,
  heldItemId,
  resultLine,
  attentionCount = 0,
}: AssistantBriefFeedProps) {
  const phone = mode === "phone";
  const today = now.toDateString();
  const [folded, setFolded] = useState(() => phone && briefSeenToday(today));
  const foldedNow = phone && folded;
  const [listHidden, setListHidden] = useState(
    () => phone && listHiddenSaved(),
  );
  function toggleList() {
    setListHidden((hidden) => {
      saveListHidden(!hidden);
      return !hidden;
    });
  }
  useEffect(() => {
    if (phone && brief && !loading) markBriefSeen(today);
  }, [phone, brief, loading, today]);
  const reduced = useSyncExternalStore(watchMotion, reducedMotion, () => true);
  const [assignedAny, setAssignedAny] = useState(false);
  // Where each approved card stood, so its result line takes that place once the card is gone.
  const approvedSlot = useRef<Record<string, number>>({});
  const ready = Boolean(brief) && !loading;
  const completion = Number.parseInt(completionCount ?? "", 10) || 0;
  // Failures, overdue tasks and broken connections are not repeated here: the pills right under
  // the briefing already say them, each with its reason in the accessible name.
  const segments = brief
    ? c.summary(brief.counts, brief.newCount, completion)
    : [];
  // The briefing arrives whole, with a short fade: no simulated typing, and a screen
  // reader hears it once instead of in pieces.
  const cardsVisible = ready;
  const cards = brief?.cards ?? [];
  // The result line replaces its card, or takes the card's old place once the card is gone.
  const lineSlot =
    resultLine && !cards.some((card) => card.item.id === resultLine.itemId)
      ? Math.min(approvedSlot.current[resultLine.itemId] ?? 0, cards.length)
      : -1;
  const lineNode = resultLine && (
    <div key="result-line" className="assistant-result-line">
      {resultLine.node}
    </div>
  );
  const feedRef = useRef<HTMLDivElement>(null);

  // With a card focused (clicked, or Tab into one), ↑/↓ move to the previous/next card. Elsewhere the
  // arrows keep scrolling the page.
  function moveCard(event: KeyboardEvent<HTMLDivElement>) {
    if (
      mode !== "desk" ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey
    )
      return;
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    if (
      editableShortcutTarget(event.target) ||
      !(event.target instanceof Element)
    )
      return;
    const card = event.target.closest<HTMLElement>(".assistant-card");
    if (!card || event.target.closest("[role=group], [aria-expanded=true]"))
      return;
    const list = [
      ...(feedRef.current?.querySelectorAll<HTMLElement>(".assistant-card") ??
        []),
    ];
    const next =
      list[list.indexOf(card) + (event.key === "ArrowDown" ? 1 : -1)];
    event.preventDefault();
    if (!next) return;
    next.focus();
    next.scrollIntoView({
      block: "nearest",
      behavior: reduced ? "auto" : "smooth",
    });
  }

  // With the list put away, an urgent bug still stays on the phone home.
  const pinnedOnly = phone && listHidden;
  const stackCards = pinnedOnly
    ? cards.filter((card) => card.kind === "urgent")
    : cards;
  return (
    <div
      ref={feedRef}
      className="assistant-feed"
      data-mode={mode}
      data-list={
        phone && ready
          ? listHidden
            ? "hidden"
            : cards.length || completion
              ? "shown"
              : "empty"
          : undefined
      }
      aria-label={c.label}
      role="region"
      onKeyDown={moveCard}
    >
      {foldedNow ? (
        <section className="assistant-feed__brief" data-folded="">
          <h1
            id="home-overview-title"
            tabIndex={-1}
            className="assistant-feed__fold-title"
          >
            <button
              type="button"
              className="assistant-feed__fold focus-visible-control"
              aria-expanded={false}
              onClick={() => setFolded(false)}
            >
              <span className="assistant-feed__portrait" data-thinking={!ready}>
                <RepresentativeImage />
              </span>
              <span className="assistant-feed__fold-text">
                <strong>{c.fold.title}</strong>
                {ready ? (
                  <span>
                    {c.fold.todo(cards.length + (completion > 0 ? 1 : 0))}
                  </span>
                ) : (
                  <span>{mobileText.reading}</span>
                )}
                {attentionCount > 0 && (
                  <span className="assistant-feed__fold-alert">
                    {c.fold.attention(attentionCount)}
                  </span>
                )}
              </span>
              <span className="sr-only">{c.fold.open}</span>
              <ChevronDown aria-hidden="true" />
            </button>
          </h1>
        </section>
      ) : (
        <section
          className="assistant-feed__brief"
          aria-live="polite"
          aria-busy={!ready}
        >
          <span className="assistant-feed__portrait" data-thinking={!ready}>
            <RepresentativeImage />
            {!ready && !reduced && (
              <span className="assistant-feed__orb">
                <ActivityOrb state="working" />
              </span>
            )}
          </span>
          <div className="assistant-feed__brief-body">
            <p className="assistant-feed__who">
              <span>
                {c.who} ·{" "}
                {c.briefAt(
                  now.toLocaleTimeString("ko-KR", {
                    hour: "numeric",
                    minute: "2-digit",
                  }),
                )}
              </span>
              {phone && ready && (
                <button
                  type="button"
                  className="assistant-feed__unfold focus-visible-control"
                  aria-expanded={true}
                  onClick={() => setFolded(true)}
                >
                  {c.fold.close}
                  <ChevronUp aria-hidden="true" />
                </button>
              )}
            </p>
            {!ready ? (
              <AssistantWorking label={mobileText.reading} />
            ) : (
              <BriefText phone={mode === "phone"}>
                <span>{c.greeting(now.getHours())} </span>
                {renderSegments(segments, Infinity)}
              </BriefText>
            )}
          </div>
        </section>
      )}

      {ready && !foldedNow && attention}

      {cardsVisible && (
        <>
          {phone && (cards.length > 0 || completion > 0 || listHidden) && (
            <h2 className="assistant-feed__section">
              <button
                type="button"
                className="assistant-feed__section-toggle focus-visible-control"
                aria-expanded={!listHidden}
                aria-controls="assistant-feed-list"
                onClick={toggleList}
              >
                <span>
                  {c.section}{" "}
                  <span className="assistant-feed__section-count">
                    {c.sectionCount(cards.length + (completion > 0 ? 1 : 0))}
                  </span>
                </span>
                <span className="assistant-feed__section-verb">
                  {listHidden ? c.list.show : c.list.hide}
                  {listHidden ? (
                    <ChevronDown aria-hidden="true" />
                  ) : (
                    <ChevronUp aria-hidden="true" />
                  )}
                </span>
              </button>
            </h2>
          )}
          {!phone && (cards.length > 0 || completion > 0) && (
            <h2 className="assistant-feed__section">{c.section}</h2>
          )}
          {(!pinnedOnly || stackCards.length > 0) && (
            <>
              <div
                className="assistant-stack"
                id="assistant-feed-list"
                data-pinned={pinnedOnly || undefined}
              >
                {stackCards.flatMap((card, index) => [
                  ...(!pinnedOnly && index === lineSlot ? [lineNode] : []),
                  resultLine?.itemId === card.item.id ? (
                    <div key={card.item.id} className="assistant-result-line">
                      {resultLine.node}
                    </div>
                  ) : (
                    <AssistantActionCard
                      key={card.item.id}
                      phone={phone}
                      card={card}
                      index={index}
                      now={now}
                      open={openItemId === card.item.id}
                      panelOpen={Boolean(openItemId)}
                      held={heldItemId === card.item.id}
                      onOpen={() => onOpen(card.item)}
                      onPromote={async (input) => {
                        approvedSlot.current[card.item.id] = index;
                        await onPromote(card.item, input);
                        clearSavedInflowDraft(card.item);
                        setAssignedAny(true);
                      }}
                    />
                  ),
                ])}
                {!pinnedOnly && lineSlot === cards.length && lineNode}
                {completion > 0 && phone && !pinnedOnly && (
                  <article
                    className="assistant-card"
                    data-layout="row"
                    data-kind="completion"
                    tabIndex={-1}
                    style={{ "--card-index": cards.length } as CSSProperties}
                  >
                    <button
                      type="button"
                      className="assistant-row__open focus-visible-control"
                      onClick={onOpenCompletion}
                    >
                      <span className="assistant-card__title">
                        {c.completionTitle(
                          completionCount ?? String(completion),
                        )}
                      </span>
                      <span className="assistant-row__meta">
                        <span className="assistant-row__kind">
                          <span
                            className="assistant-card__dot"
                            aria-hidden="true"
                          />
                          {c.chips.completion}
                        </span>
                      </span>
                      <ChevronRight aria-hidden="true" />
                    </button>
                  </article>
                )}
                {completion > 0 && !phone && (
                  <article
                    className="assistant-card"
                    tabIndex={-1}
                    data-kind="completion"
                    style={{ "--card-index": cards.length } as CSSProperties}
                    onKeyDown={(event) => {
                      if (
                        event.target !== event.currentTarget ||
                        event.key !== "Enter" ||
                        event.nativeEvent.isComposing
                      )
                        return;
                      event.preventDefault();
                      onOpenCompletion();
                    }}
                  >
                    <p className="assistant-card__kicker">
                      <span
                        className="assistant-card__dot"
                        aria-hidden="true"
                      />
                      {c.chips.completion}
                    </p>
                    <h3 className="assistant-card__title">
                      {c.completionTitle(completionCount ?? String(completion))}
                    </h3>
                    <p className="assistant-card__say">{c.completionSay}</p>
                    <div className="assistant-card__actions">
                      <button
                        type="button"
                        className={`${cards.length ? "secondary-button" : "primary-button"} focus-visible-control`}
                        onClick={onOpenCompletion}
                      >
                        <CheckCheck aria-hidden="true" />
                        {c.completionOpen}
                      </button>
                    </div>
                  </article>
                )}
              </div>
              {!cards.length && !completion && assignedAny && (
                <p className="assistant-feed__quiet">{c.allDone}</p>
              )}
              {!pinnedOnly && (
                <p className="assistant-feed__quiet">
                  {brief && brief.quietCount > 0 && (
                    <span>{c.quiet(brief.quietCount)}</span>
                  )}
                  <button
                    type="button"
                    className="assistant-feed__link focus-visible-control"
                    onClick={onOpenAll}
                  >
                    {c.openAll}
                    <ChevronRight aria-hidden="true" />
                  </button>
                </p>
              )}
            </>
          )}
          {footer}
        </>
      )}
    </div>
  );
}

function BriefText({
  phone,
  children,
}: {
  phone: boolean;
  children: ReactNode;
}) {
  // On the phone the briefing is the page heading; on the desk the header keeps it.
  return phone ? (
    <h1 id="home-overview-title" tabIndex={-1} className="assistant-feed__text">
      {children}
    </h1>
  ) : (
    <p className="assistant-feed__text">{children}</p>
  );
}

function renderSegments(
  segments: { text: string; strong?: boolean }[],
  shown: number,
) {
  let left = shown;
  return segments.map((segment, i) => {
    if (left <= 0) return null;
    const text = segment.text.slice(0, left);
    left -= segment.text.length;
    return segment.strong ? (
      <strong key={i}>{text}</strong>
    ) : (
      <span key={i}>{text}</span>
    );
  });
}

function dueLabel(iso: string | null | undefined, now: Date) {
  if (!iso) return undefined;
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return undefined;
  // One pattern with the plan screen: a near day by name, then "오후 3:00".
  const time = date.toLocaleTimeString("ko-KR", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  const sameDay = date.toDateString() === now.toDateString();
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  if (sameDay) return `오늘 ${time}`;
  if (date.toDateString() === tomorrow.toDateString()) return `내일 ${time}`;
  return `${date.getMonth() + 1}월 ${date.getDate()}일 ${time}`;
}

function AssistantActionCard({
  phone,
  card,
  index,
  now,
  open,
  panelOpen,
  held,
  onOpen,
  onPromote,
}: {
  phone: boolean;
  card: AssistantCard;
  index: number;
  now: Date;
  open: boolean;
  /** Any request panel is open beside the list; it then holds the page's primary action. */
  panelOpen: boolean;
  held: boolean;
  onOpen(): void;
  onPromote(input: PromoteInflowInput): Promise<void>;
}) {
  const { item, decision, kind } = card;
  const [picked, setPicked] = useState<string>();
  const [working, setWorking] = useState(false);
  const [failed, setFailed] = useState(false);
  const input = quickPromotionInput(
    item,
    picked ? { assigneeName: picked } : {},
  );
  const needsOwner =
    !input &&
    (kind === "owner" ||
      (kind === "urgent" && decision?.missing.includes("assignee"))) &&
    !picked;
  const options = (item.assigneeOptions ?? []).slice(0, 4);
  const evidence = item.assignmentEvidence;
  const assignee = picked ?? (decision?.assignee || undefined);
  const age = formatHomeInflowAge(Date.parse(item.receivedAt), now.getTime());
  const quote =
    kind === "urgent"
      ? item.urgentBugEvidence?.productionImpact.quote
      : (evidence?.assignee?.quote ??
        evidence?.deadline?.quote ??
        evidence?.priority?.quote);
  const due = dueLabel(item.suggestedDueAt, now);
  // One filled primary on the desk: the top card's, and not while its panel already offers the same action.
  const lead = index === 0 && !panelOpen;
  // A quoted deadline without a time is left open on purpose; say so instead of "not found".
  const dateOnly = !due && Boolean(evidence?.deadline?.quote?.trim());
  const quotedDay = dateOnly
    ? quotedDeadlineDay(evidence!.deadline!.quote)
    : undefined;
  const missing = decision?.missing
    .filter((field) => field !== "basis" && !(dateOnly && field === "deadline"))
    .map((field) => studio.fields[field])
    .join("·");
  const say =
    kind === "urgent"
      ? c.say.urgent(Boolean(input))
      : kind === "ready"
        ? c.say.ready
        : kind === "owner"
          ? c.say.owner
          : dateOnly
            ? missing
              ? c.say.judgmentDateOnly(missing)
              : c.say.dateOnly
            : c.say.judgment(missing || studio.fields.basis);
  const notify = Boolean(
    input?.assigneeName &&
    item.notifiableAssigneeNames?.includes(input.assigneeName),
  );
  const itsmId =
    input?.itsmIssueUrl && !input.skipItsmSync
      ? input.itsmIssueUrl.split("/issues/").pop()
      : undefined;
  const writes = input
    ? c.writes([
        notify && input.assigneeName
          ? c.writeNotify(input.assigneeName)
          : c.writeNoNotify,
        c.writeReply,
        ...(itsmId ? [c.writeItsm(itsmId)] : []),
      ])
    : undefined;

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

  const title =
    item.suggestedTaskTitle || item.analysisSummary || item.sourceName;
  const picker = (needsOwner || picked) && options.length > 0 && (
    <div className="assistant-card__pick" role="group" aria-label={c.pick}>
      {options.map((name) => (
        <button
          key={name}
          type="button"
          className="focus-visible-control"
          aria-pressed={picked === name}
          disabled={working}
          onClick={() =>
            setPicked((previous) => (previous === name ? undefined : name))
          }
        >
          <span aria-hidden="true">{name.slice(0, 1)}</span>
          {name}
        </button>
      ))}
    </div>
  );
  const status = working ? (
    <AssistantWorking
      label={
        held
          ? c.holding(input?.assigneeName)
          : c.working(input?.assigneeName, notify)
      }
    />
  ) : null;
  const error = failed && (
    <p className="assistant-card__error" role="alert">
      {c.failed}
    </p>
  );

  // Phone: a list row. The whole row opens the request; only an approval that is ready sits beside it.
  if (phone)
    return (
      <article
        className="assistant-card"
        data-layout="row"
        tabIndex={-1}
        data-kind={kind}
        data-open={open || undefined}
        data-working={working || undefined}
        aria-labelledby={`assistant-card-${item.id}`}
        style={{ "--card-index": index } as CSSProperties}
      >
        <button
          type="button"
          className="assistant-row__open focus-visible-control"
          aria-expanded={open}
          onClick={onOpen}
        >
          <span
            id={`assistant-card-${item.id}`}
            className="assistant-card__title"
          >
            {title}
          </span>
          <span className="assistant-row__meta">
            <span className="assistant-row__kind">
              <span className="assistant-card__dot" aria-hidden="true" />
              {c.kind[kind]}
            </span>
            <span data-missing={!due || undefined}>
              {due ? (
                <>
                  <span className="sr-only">{c.field.deadline} </span>
                  {due}
                </>
              ) : dateOnly ? (
                <>
                  <span className="sr-only">{c.field.deadline} </span>
                  {c.dateOnly(quotedDay)}
                </>
              ) : (
                c.missing.deadline
              )}
            </span>
            <span data-missing={!assignee || undefined}>
              {assignee ? (
                <>
                  <span className="sr-only">{c.field.assignee} </span>
                  {assignee}
                </>
              ) : (
                c.missing.assignee
              )}
            </span>
            <span>
              <span className="sr-only">{c.field.priority} </span>
              {c.priority(item.suggestedPriority)}
            </span>
          </span>
          <span className="sr-only">{c.evidence}</span>
          {!input && <ChevronRight aria-hidden="true" />}
        </button>
        {input && !working && (
          <button
            type="button"
            className="primary-button assistant-row__approve focus-visible-control"
            aria-label={picked ? c.assignTo(picked) : c.approve}
            onClick={() => void approve()}
          >
            {picked ? c.assignShort(picked) : c.approveShort}
          </button>
        )}
        {picker}
        {status}
        {error}
      </article>
    );

  return (
    <article
      className="assistant-card"
      tabIndex={-1}
      data-kind={kind}
      data-open={open || undefined}
      data-working={working || undefined}
      onKeyDown={(event: KeyboardEvent<HTMLElement>) => {
        // Enter on the card itself does what its main button does: approve a ready plan, or open it to decide.
        if (
          event.target !== event.currentTarget ||
          event.key !== "Enter" ||
          event.nativeEvent.isComposing ||
          working
        )
          return;
        event.preventDefault();
        if (input) void approve();
        else onOpen();
      }}
      aria-labelledby={`assistant-card-${item.id}`}
      style={{ "--card-index": index } as CSSProperties}
    >
      <p className="assistant-card__kicker">
        <span className="assistant-card__dot" aria-hidden="true" />
        <span>{c.kind[kind]}</span>
        <span className="assistant-card__meta">
          {c.sender(item.senderName, age)}
        </span>
      </p>
      <h3 id={`assistant-card-${item.id}`} className="assistant-card__title">
        {item.suggestedTaskTitle || item.analysisSummary || item.sourceName}
      </h3>
      <p className="assistant-card__say">{say}</p>
      <dl className="assistant-card__fields">
        <div>
          <dt>{c.field.assignee}</dt>
          <dd data-missing={!assignee || undefined}>{assignee ?? c.choose}</dd>
        </div>
        <div>
          <dt>
            {c.field.priority}
            {!evidence?.priority?.quote && kind !== "urgent" && <AiTag />}
          </dt>
          <dd>{c.priority(item.suggestedPriority)}</dd>
        </div>
        <div>
          <dt>
            {c.field.deadline}
            {!evidence?.deadline?.quote && <AiTag />}
          </dt>
          <dd data-missing={!due || undefined}>
            {due ?? (dateOnly ? c.dateOnly(quotedDay) : c.choose)}
          </dd>
        </div>
      </dl>
      {quote && (
        <blockquote className="assistant-card__quote">“{quote}”</blockquote>
      )}
      {(needsOwner || picked) && options.length > 0 && (
        <div className="assistant-card__pick" role="group" aria-label={c.pick}>
          {options.map((name) => (
            <button
              key={name}
              type="button"
              className="focus-visible-control"
              aria-pressed={picked === name}
              disabled={working}
              onClick={() =>
                setPicked((previous) => (previous === name ? undefined : name))
              }
            >
              <span aria-hidden="true">{name.slice(0, 1)}</span>
              {name}
            </button>
          ))}
        </div>
      )}
      {writes && !working && <p className="assistant-card__writes">{writes}</p>}
      {working ? (
        <AssistantWorking
          label={
            held
              ? c.holding(input?.assigneeName)
              : c.working(input?.assigneeName, notify)
          }
        />
      ) : (
        <div className="assistant-card__actions">
          <button
            type="button"
            className="text-button focus-visible-control"
            aria-expanded={open}
            onClick={onOpen}
          >
            {c.evidence}
            <ChevronRight aria-hidden="true" />
          </button>
          {input ? (
            <button
              type="button"
              className={`${lead ? "primary-button" : "secondary-button"} focus-visible-control`}
              onClick={() => void approve()}
            >
              {picked ? c.assignTo(picked) : c.approve}
            </button>
          ) : needsOwner ? (
            <button
              type="button"
              className={`${lead ? "primary-button" : "secondary-button"} focus-visible-control`}
              disabled
            >
              {c.chooseFirst}
            </button>
          ) : (
            <button
              type="button"
              className="secondary-button focus-visible-control"
              onClick={onOpen}
            >
              {c.review}
            </button>
          )}
        </div>
      )}
      {failed && (
        <p className="assistant-card__error" role="alert">
          {c.failed}
        </p>
      )}
    </article>
  );
}

function AiTag() {
  // The meaning lives in text, not a hover title, so a screen reader hears why the value is a guess.
  return (
    <span className="assistant-card__ai" title={c.aiHint}>
      {" "}
      <span aria-hidden="true">{c.ai}</span>
      <span className="sr-only">{c.aiHint}</span>
    </span>
  );
}
