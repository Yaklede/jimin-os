import { requestStudioCopy as studio } from "../copy/requestStudio";
import {
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Clock3,
  RefreshCw,
  Undo2,
  X,
} from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
  assignmentStillPending,
  type AssignmentDelivery,
  type SourceDeliveryState,
} from "../api/assignmentReceipt";
import { assignmentReceiptCopy as text } from "../copy/assignmentReceipt";
import type { SubmittedAssignment } from "../useAssignmentReceipt";
import { registerMobileBackHandler } from "../mobileBack";
import { useWorkFeedbackExpiry, WorkFeedbackHeading } from "./WorkFeedback";
import { Spinner } from "./Spinner";
import "./assignmentReceipt.css";

export type AssignmentReceiptActions = {
  refresh(): void;
  hideFeedback(): void;
  close(restoreFocus?: boolean): void;
  openTask(taskId: string): Promise<void>;
  retry(target: "source" | AssignmentDelivery): Promise<void>;
  /** Take back an approval that is still waiting; nothing has been written yet. */
  undo?(): void;
  /** Skip the rest of the wait. */
  sendNow?(): void;
};

function statusView(state: SourceDeliveryState | AssignmentDelivery["status"]) {
  switch (state) {
    case "done":
    case "delivered":
    case "succeeded":
      return { Icon: Check, label: text.done, tone: "done" };
    case "failed":
      return { Icon: CircleAlert, label: text.failed, tone: "failed" };
    case "not_requested":
      return { Icon: Clock3, label: text.notRequested, tone: "quiet" };
    case "retry_wait":
      return { Icon: Clock3, label: text.retryWait, tone: "pending" };
    default:
      return { Icon: Clock3, label: text.pending, tone: "pending" };
  }
}

type AssignmentReceiptProps = {
  receipt: SubmittedAssignment;
  actions: AssignmentReceiptActions;
  waitForReflection?: boolean;
  showExecution?: boolean;
  expandedDetails?: boolean;
  onExpandedDetailsChange?(expanded: boolean): void;
  /** One line in the AI home briefing instead of a floating box: who got it, where it stands, and a fix if one is needed. */
  line?: boolean;
};

export function AssignmentReceipt(props: AssignmentReceiptProps) {
  return props.receipt.phase === "holding" ? (
    <HeldAssignment receipt={props.receipt} actions={props.actions} />
  ) : (
    <SubmittedAssignmentReceipt {...props} />
  );
}

/** The few seconds after an approval: what is about to happen, and a way to take it back. */
function HeldAssignment({
  receipt,
  actions,
}: Pick<AssignmentReceiptProps, "receipt" | "actions">) {
  const undoButton = useRef<HTMLButtonElement>(null);
  const remaining = () =>
    Math.max(
      1,
      Math.ceil(((receipt.holdUntil ?? Date.now()) - Date.now()) / 1000),
    );
  const [seconds, setSeconds] = useState(remaining);
  useEffect(() => {
    const timer = window.setInterval(() => setSeconds(remaining()), 250);
    return () => window.clearInterval(timer);
  });
  useEffect(() => {
    // The approve button was replaced by this notice; keep keyboard focus next to the way back.
    if (!receipt.focusOnConfirmation) return;
    const frame = window.requestAnimationFrame(() => {
      if (document.activeElement === document.body)
        undoButton.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [receipt.focusOnConfirmation]);
  return (
    <section
      className="assignment-receipt assignment-receipt--holding"
      data-state="holding"
      aria-label={
        receipt.intent === "registration"
          ? text.registrationHeading
          : text.heading
      }
    >
      <div className="assignment-receipt__hold">
        <p role="status">
          <strong>{text.holding(receipt.assigneeName)}</strong>
          <span>{text.holdingDetail(seconds)}</span>
        </p>
        <div className="assignment-receipt__hold-actions">
          <button
            ref={undoButton}
            type="button"
            className="secondary-button focus-visible-control"
            onClick={actions.undo}
          >
            <Undo2 aria-hidden="true" />
            {text.undo}
          </button>
          <button
            type="button"
            className="text-button focus-visible-control"
            onClick={actions.sendNow}
          >
            {text.sendNow}
          </button>
        </div>
      </div>
    </section>
  );
}

function SubmittedAssignmentReceipt({
  receipt,
  actions,
  waitForReflection = false,
  showExecution = false,
  expandedDetails,
  onExpandedDetailsChange,
  line = false,
}: {
  receipt: SubmittedAssignment;
  actions: AssignmentReceiptActions;
  line?: boolean;
  waitForReflection?: boolean;
  showExecution?: boolean;
  expandedDetails?: boolean;
  onExpandedDetailsChange?(expanded: boolean): void;
}) {
  const section = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const busy = useRef(false);
  const [localExpanded, setLocalExpanded] = useState(false);
  const expanded = expandedDetails ?? localExpanded;
  const setExpanded = onExpandedDetailsChange ?? setLocalExpanded;
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [running, setRunning] = useState<"retry" | "open">();
  const [error, setError] = useState("");
  const taskId = receipt.data?.taskId ?? receipt.taskId;
  const registering = receipt.intent === "registration";
  const submitting = !taskId && receipt.phase === "submitting";
  const data =
    receipt.data?.registration === "promoted" && receipt.data.taskId === taskId
      ? receipt.data
      : undefined;
  const sourceRetry = data && [data.reaction, data.reply].includes("failed");
  const showRefresh =
    !data ||
    !taskId ||
    receipt.readError ||
    sourceRetry ||
    assignmentStillPending(data) ||
    data.deliveries.some(({ status }) => status === "failed");
  const integrationStates = data
    ? [
        data.reaction,
        data.reply,
        ...data.deliveries.map(({ status }) => status),
      ]
    : [];
  const failed = integrationStates.filter((state) => state === "failed").length;
  const waiting = integrationStates.filter((state) =>
    ["pending", "queued", "sending", "retry_wait"].includes(state),
  ).length;
  const needsAttention = !taskId || Boolean(receipt.readError) || failed > 0;
  const resurfaced = Boolean(taskId && receipt.feedbackHidden);
  const settled = Boolean(taskId && data && !needsAttention && !waiting);
  const webhooks = data?.deliveries.filter(({ kind }) => kind === "webhook");
  const failedChats =
    webhooks?.filter(({ status }) => status === "failed") ?? [];
  const chatStep = !taskId
    ? "waiting"
    : receipt.readError
      ? "unknown"
      : !webhooks
        ? "checking"
        : !webhooks.length
          ? "skipped"
          : failedChats.length
            ? "failed"
            : webhooks.every(
                  ({ status }) =>
                    status === "delivered" || status === "succeeded",
                )
              ? "done"
              : receipt.pollingPaused
                ? "unknown"
                : webhooks.some(({ status }) => status === "retry_wait")
                  ? "retrying"
                  : webhooks.some(({ status }) => status === "sending")
                    ? "sending"
                    : "queued";
  const mode = submitting
    ? "submitting"
    : !taskId || ((resurfaced || waitForReflection) && needsAttention)
      ? "attention"
      : resurfaced
        ? settled
          ? "reflected"
          : "reflecting"
        : showExecution && !settled
          ? "reflecting"
          : "complete";
  const outcome = submitting
    ? registering
      ? text.registering
      : text.assigning
    : !taskId
      ? text.registrationUnconfirmed
      : waitForReflection && needsAttention
        ? text.reflectionUnconfirmed
        : resurfaced
          ? needsAttention
            ? text.reflectionUnconfirmed
            : settled
              ? text.reflected
              : text.reflecting
          : registering
            ? text.registered
            : text.saved;
  const supporting = !taskId
    ? ""
    : failed
      ? waitForReflection
        ? `${registering ? text.registered : text.saved} · ${text.failedCount(failed)}`
        : text.failedCount(failed)
      : resurfaced
        ? ""
        : receipt.readError
          ? text.reflectionUnconfirmed
          : !data || waiting
            ? text.reflecting
            : waitForReflection && settled
              ? text.reflected
              : "";
  const interacting = expanded || hovered || focused || Boolean(running);
  const shouldHide = Boolean(
    taskId &&
    receipt.phase !== "submitting" &&
    !needsAttention &&
    !resurfaced &&
    (!waitForReflection || settled) &&
    !interacting,
  );
  const leaving = useWorkFeedbackExpiry(shouldHide, actions.hideFeedback);
  const clearTrackedFeedback = useEffectEvent(() => actions.close());
  const panelId = `assignment-receipt-details-${receipt.key}`;

  useEffect(() => {
    if (!receipt.focusOnConfirmation || receipt.phase === "submitting") return;
    const frame = window.requestAnimationFrame(() => {
      if (
        document.activeElement === document.body &&
        !document.querySelector("dialog[open]")
      ) {
        toggle.current?.focus({ preventScroll: true });
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [receipt.focusOnConfirmation, receipt.phase, taskId]);

  useEffect(() => {
    if (resurfaced && settled && !interacting) clearTrackedFeedback();
  }, [interacting, resurfaced, settled]);

  function collapse() {
    setExpanded(false);
    toggle.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (!expanded) return;
    return registerMobileBackHandler(() => {
      if (!section.current?.getClientRects().length) return false;
      setExpanded(false);
      toggle.current?.focus({ preventScroll: true });
      return true;
    }, 60);
  }, [expanded]);

  async function run(
    kind: "retry" | "open",
    operation: () => Promise<void>,
    problem: string,
  ) {
    if (busy.current) return;
    if (kind === "retry" && section.current?.contains(document.activeElement))
      toggle.current?.focus({ preventScroll: true });
    busy.current = true;
    setRunning(kind);
    setError("");
    try {
      await operation();
    } catch {
      setError(problem);
    } finally {
      busy.current = false;
      setRunning(undefined);
    }
  }

  if (resurfaced && !needsAttention && !interacting) return null;
  if (line) {
    const l = text.line;
    const failedSource = Boolean(
      data && [data.reaction, data.reply].includes("failed"),
    );
    const failedOther = (data?.deliveries ?? []).filter(
      ({ kind, status }) => kind !== "webhook" && status === "failed",
    );
    const chat = l.chat[chatStep as keyof typeof l.chat];
    const parts = submitting
      ? [l.submitting]
      : !taskId
        ? [l.unconfirmed]
        : [
            l.registered,
            chat,
            failedSource || failedOther.length
              ? l.otherFailed(Number(failedSource) + failedOther.length)
              : "",
          ].filter(Boolean);
    const retryTargets: ("source" | AssignmentDelivery)[] = [
      ...(failedSource ? ["source" as const] : []),
      ...failedChats,
      ...failedOther,
    ];
    const busyNow = submitting || waiting > 0 || chatStep === "checking";
    const Mark =
      needsAttention || chatStep === "unknown"
        ? CircleAlert
        : busyNow
          ? Spinner
          : Check;
    return (
      <section
        className="assignment-line"
        aria-label={text.heading}
        data-state={mode}
        data-leaving={leaving}
        ref={section}
        onFocusCapture={() => setFocused(true)}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget))
            setFocused(false);
        }}
        onPointerMove={(event) => {
          if (event.pointerType === "mouse") setHovered(true);
        }}
        onPointerLeave={() => setHovered(false)}
      >
        <span className="assignment-line__mark" aria-hidden="true">
          <Mark />
        </span>
        <span className="assignment-line__text" aria-live="polite">
          <strong>
            {l.who(
              receipt.data?.taskTitle ?? receipt.title,
              receipt.assigneeName,
            )}
          </strong>
          {parts.map((part) => (
            <span key={part}> · {part}</span>
          ))}
          {error && <span role="alert"> · {error}</span>}
        </span>
        <span className="assignment-line__actions">
          {retryTargets.length > 0 && (
            <button
              type="button"
              className="text-button focus-visible-control"
              disabled={Boolean(running)}
              onClick={() =>
                void run(
                  "retry",
                  async () => {
                    for (const target of retryTargets)
                      await actions.retry(target);
                  },
                  text.retryProblem,
                )
              }
            >
              {l.retry}
            </button>
          )}
          {((!taskId && !submitting) ||
            chatStep === "unknown" ||
            receipt.readError) && (
            <button
              type="button"
              className="text-button focus-visible-control"
              onClick={actions.refresh}
            >
              {l.check}
            </button>
          )}
          {taskId && (
            <button
              type="button"
              className="text-button focus-visible-control"
              disabled={Boolean(running)}
              onClick={() =>
                void run(
                  "open",
                  () => actions.openTask(taskId),
                  text.openTaskProblem,
                )
              }
            >
              {l.openTask}
            </button>
          )}
          {!submitting && (
            <button
              type="button"
              className="icon-button focus-visible-control"
              aria-label={text.close}
              onClick={() =>
                actions.close(
                  Boolean(section.current?.contains(document.activeElement)),
                )
              }
            >
              <X aria-hidden="true" />
            </button>
          )}
        </span>
      </section>
    );
  }
  return (
    <section
      ref={section}
      className="assignment-receipt"
      data-expanded={expanded}
      data-state={mode}
      data-leaving={leaving}
      aria-label={registering ? text.registrationHeading : text.heading}
      onPointerMove={(event) => {
        if (event.pointerType === "mouse") setHovered(true);
      }}
      onPointerLeave={() => setHovered(false)}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          setFocused(false);
      }}
      onKeyDown={(event) => {
        if (expanded && event.key === "Escape" && !event.defaultPrevented) {
          event.preventDefault();
          event.stopPropagation();
          collapse();
        }
      }}
    >
      <header className="assignment-receipt__header">
        <WorkFeedbackHeading
          mode={mode}
          title={outcome}
          supporting={supporting}
          attention={needsAttention}
        />
        {!submitting && (
          <>
            <button
              ref={toggle}
              type="button"
              className="text-button focus-visible-control assignment-receipt__toggle"
              aria-controls={panelId}
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded
                ? text.closeDetails
                : taskId
                  ? text.openDetails
                  : text.openRegistrationDetails}{" "}
              <ChevronDown aria-hidden="true" />
            </button>
            <button
              type="button"
              className="icon-button focus-visible-control"
              aria-label={registering ? text.closeRegistration : text.close}
              onClick={() =>
                actions.close(
                  Boolean(section.current?.contains(document.activeElement)),
                )
              }
            >
              <X aria-hidden="true" />
            </button>
          </>
        )}
      </header>
      {showExecution && (
        <div className="request-execution" aria-label={studio.flow}>
          <ol aria-live="polite" aria-atomic="true">
            <ExecutionStep
              progress={taskId ? "done" : submitting ? "active" : "failed"}
              label={studio.register}
              value={
                taskId
                  ? studio.registered
                  : submitting
                    ? studio.registering
                    : studio.check
              }
            />
            <ExecutionStep
              progress={
                ["checking", "sending", "queued", "retrying"].includes(chatStep)
                  ? "active"
                  : chatStep
              }
              label={studio.sendChat}
              value={studio.chatLabels[chatStep]}
            />
          </ol>
          {(chatStep === "unknown" || (!submitting && !taskId)) && (
            <div className="request-execution__recovery">
              <span>
                {taskId ? studio.verifyDelivery : studio.verifyRegistration}
              </span>
              <button
                type="button"
                className="text-button focus-visible-control"
                onClick={actions.refresh}
              >
                {studio.readAgain}
              </button>
            </div>
          )}
          {chatStep === "failed" && (
            <div className="request-execution__recovery">
              <span>{studio.retryHint}</span>
              {failedChats.length === 1 ? (
                <button
                  type="button"
                  className="text-button focus-visible-control"
                  disabled={Boolean(running)}
                  onClick={() =>
                    void run(
                      "retry",
                      () => actions.retry(failedChats[0]),
                      text.retryProblem,
                    )
                  }
                >
                  {studio.retry}
                </button>
              ) : (
                <button
                  type="button"
                  className="text-button focus-visible-control"
                  onClick={() => setExpanded(true)}
                >
                  {studio.failures}
                </button>
              )}
            </div>
          )}
          {error && !expanded && (
            <p role="alert" className="inline-alert">
              {error}
            </p>
          )}
        </div>
      )}
      <div className="assignment-receipt__body" id={panelId} hidden={!expanded}>
        {expanded && (
          <>
            <p className="assignment-receipt__title">
              {receipt.data?.taskTitle ?? receipt.title}
            </p>
            {!taskId && <p>{text.registrationProblem}</p>}
            {taskId && data ? (
              <>
                <ul aria-label={text.checking}>
                  <ReceiptStatus
                    label={text.originalReaction}
                    status={data.reaction}
                  />
                  <ReceiptStatus
                    label={text.originalReply}
                    status={data.reply}
                  />
                  {data.deliveries.length > 0 &&
                    data.deliveries.map((delivery) => (
                      <ReceiptStatus
                        key={`${delivery.kind}:${delivery.id}`}
                        label={
                          delivery.kind === "itsm"
                            ? text.itsm
                            : text.chatAssignment
                        }
                        status={delivery.status}
                        retry={
                          delivery.status === "failed"
                            ? () =>
                                void run(
                                  "retry",
                                  () => actions.retry(delivery),
                                  text.retryProblem,
                                )
                            : undefined
                        }
                        retryLabel={
                          delivery.kind === "itsm"
                            ? text.retryItsm
                            : text.retryChat
                        }
                        busy={Boolean(running)}
                      />
                    ))}
                  {!data.deliveries.some(({ kind }) => kind === "webhook") && (
                    <ReceiptStatus
                      label={text.chatAssignment}
                      status="not_requested"
                    />
                  )}
                  {!data.deliveries.some(({ kind }) => kind === "itsm") && (
                    <ReceiptStatus label={text.itsm} status="not_requested" />
                  )}
                </ul>
                {sourceRetry && (
                  <button
                    type="button"
                    className="secondary-button focus-visible-control"
                    disabled={Boolean(running)}
                    onClick={() =>
                      void run(
                        "retry",
                        () => actions.retry("source"),
                        text.retryProblem,
                      )
                    }
                  >
                    {text.retrySource}
                  </button>
                )}
              </>
            ) : taskId && !receipt.readError ? (
              <p role="status">{text.checking}</p>
            ) : null}
            {running && (
              <p role="status">
                {running === "retry" ? text.retrying : text.openingTask}
              </p>
            )}
            {(error || receipt.readError) && (
              <p role="alert" className="inline-alert">
                {error || text.readProblem}
              </p>
            )}
            <div className="assignment-receipt__actions">
              {taskId && (
                <button
                  type="button"
                  className="secondary-button focus-visible-control"
                  disabled={Boolean(running)}
                  onClick={() =>
                    void run(
                      "open",
                      () => actions.openTask(taskId),
                      text.openTaskProblem,
                    )
                  }
                >
                  {text.openTask} <ChevronRight aria-hidden="true" />
                </button>
              )}
              {showRefresh && (
                <button
                  type="button"
                  className="secondary-button focus-visible-control"
                  disabled={Boolean(running)}
                  onClick={actions.refresh}
                >
                  <RefreshCw aria-hidden="true" /> {text.refresh}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

function ExecutionStep({
  progress,
  label,
  value,
}: {
  progress: string;
  label: string;
  value: string;
}) {
  const last = useRef(progress);
  const [justFinished, setJustFinished] = useState(false);
  useEffect(() => {
    setJustFinished(progress === "done" && last.current !== "done");
    last.current = progress;
  }, [progress]);
  const Mark =
    progress === "done"
      ? Check
      : progress === "failed" || progress === "unknown"
        ? CircleAlert
        : Clock3;
  return (
    <li data-progress={progress} data-just-finished={justFinished || undefined}>
      <span className="request-execution__step">
        <Mark aria-hidden="true" />
        {label}
      </span>
      <strong>{value}</strong>
      <i aria-hidden="true" />
    </li>
  );
}

function ReceiptStatus({
  label,
  status,
  retry,
  retryLabel,
  busy,
}: {
  label: string;
  status: SourceDeliveryState | AssignmentDelivery["status"];
  retry?: () => void;
  retryLabel?: string;
  busy?: boolean;
}) {
  const { Icon, label: state, tone } = statusView(status);
  return (
    <li data-tone={tone}>
      <span>{label}</span>
      <span>
        <Icon aria-hidden="true" /> {state}
      </span>
      {retry && (
        <button
          type="button"
          className="text-button focus-visible-control"
          disabled={busy}
          onClick={retry}
        >
          {retryLabel}
        </button>
      )}
    </li>
  );
}
