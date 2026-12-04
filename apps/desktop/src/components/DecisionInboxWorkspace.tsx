import {
  CheckCircle2,
  ChevronDown,
  Clock3,
  Inbox,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { type Recommendation } from "../api/home";
import { type DeliveryRecovery } from "../api/deliveryRecovery";
import {
  projectInflowPromotionReadiness,
  type ProjectInflowItem,
} from "../api/googleChat";
import { type RecommendationDecision } from "../api/intelligence";
import { type ProjectItsmDecisionCandidate } from "../api/itsm";
import { copy } from "../copy";
import { deliveryAttentionCopy } from "../copy/deliveryAttention";
import { actionableDeliveryFailureCount } from "../deliveryAttention";
import { workspaceNextActionCopy as nextActionCopy } from "../copy/workspaceNextActions";
import { focusWorkspaceActionTarget, WorkspaceNextAction } from "./WorkspaceNextAction";
import {
  canRetryInflowDelivery,
  inflowRecoveryItems,
} from "../inflowDeliveryState";
import { DeliveryRecoveryPanel } from "./DeliveryRecoveryPanel";
import { SkeletonBlock, SkeletonGroup } from "./ContentSkeleton";
import { InflowRecoveryPanel } from "./InflowRecoveryPanel";
import {
  GmailInflowReview,
  type GmailInflowReviewProps,
} from "./GmailInflowReview";
import {
  InflowItemRow,
  inflowConversationKey,
  type PromoteInflowInput,
} from "./ProjectInflowPanel";

type DecisionInboxWorkspaceProps = {
  mode?: "page" | "home" | "history";
  recoveryEntry?: number;
  recovery?: {
    deliveryItems: DeliveryRecovery[];
    sourceItems: ProjectInflowItem[];
    onRetryDelivery(item: DeliveryRecovery): Promise<void>;
  };
  recommendations: Recommendation[];
  inflowItems: ProjectInflowItem[];
  itsmCandidates: ProjectItsmDecisionCandidate[];
  loading: boolean;
  error: string | undefined;
  inflowSaving: boolean;
  gmailReview: GmailInflowReviewProps;
  onOpenConversation(conversationId: string): void;
  onOpenTask(taskId: string): Promise<void>;
  onPromoteInflow(
    item: ProjectInflowItem,
    input: PromoteInflowInput,
  ): Promise<void>;
  onDismissInflow(
    item: ProjectInflowItem,
    input?: { reason?: string; replyToSource?: boolean; markSeen?: boolean },
  ): Promise<void>;
  onRetryInflowAnalysis(item: ProjectInflowItem): Promise<void>;
  onRetryInflowCompletion(item: ProjectInflowItem): Promise<void>;
  onConfirmItsm(candidate: ProjectItsmDecisionCandidate): Promise<void>;
  onDecide(
    recommendation: Recommendation,
    decision: RecommendationDecision,
  ): Promise<boolean>;
  onRetryAnalysis(recommendation: Recommendation): Promise<boolean>;
};

export function DecisionInboxWorkspace({
  mode = "page",
  recoveryEntry = 0,
  recovery,
  recommendations,
  inflowItems,
  itsmCandidates,
  loading,
  error,
  inflowSaving,
  gmailReview,
  onOpenConversation,
  onOpenTask,
  onPromoteInflow,
  onDismissInflow,
  onRetryInflowAnalysis,
  onRetryInflowCompletion,
  onConfirmItsm,
  onDecide,
  onRetryAnalysis,
}: DecisionInboxWorkspaceProps) {
  const [pendingId, setPendingId] = useState<string>();
  const [confirmingItsmId, setConfirmingItsmId] = useState<string>();
  const [decisionError, setDecisionError] = useState<string>();
  const recoverySection = useRef<HTMLElement>(null);
  const focusedRecoveryEntry = useRef(0);
  const pending = useMemo(
    () => recommendations.filter((item) => isDecisionActionableNow(item)),
    [recommendations],
  );
  const inProgress = useMemo(
    () => recommendations.filter((item) => isDecisionInProgress(item)),
    [recommendations],
  );
  const retryable = useMemo(
    () => recommendations.filter((item) => item.status === "failed"),
    [recommendations],
  );
  const history = useMemo(
    () =>
      recommendations.filter(
        (item) =>
          !isDecisionActionableNow(item) &&
          !isDecisionInProgress(item) &&
          item.status !== "failed",
      ),
    [recommendations],
  );
  const pendingInflow = useMemo(
    () => inflowItems.filter(isProjectInflowDecisionItem),
    [inflowItems],
  );
  const sourceRecovery = inflowRecoveryItems(recovery?.sourceItems ?? []);
  const hasRecovery =
    (recovery?.deliveryItems.length ?? 0) > 0 || sourceRecovery.length > 0;
  useEffect(() => {
    if (
      recoveryEntry === 0 ||
      recoveryEntry === focusedRecoveryEntry.current ||
      !recoverySection.current
    )
      return;
    focusedRecoveryEntry.current = recoveryEntry;
    recoverySection.current.focus({ preventScroll: true });
  }, [hasRecovery, recoveryEntry]);
  const sourceFailureCount = sourceRecovery.filter(
    canRetryInflowDelivery,
  ).length;
  const deliveryFailureCount =
    recovery?.deliveryItems.filter((item) => item.status === "failed").length ??
    0;
  const actionableRecoveryCount = actionableDeliveryFailureCount(
    recovery?.deliveryItems ?? [],
    recovery?.sourceItems ?? [],
  );
  const attentionCount =
    pending.length +
    retryable.length +
    itsmCandidates.length +
    sourceFailureCount +
    deliveryFailureCount;
  const processingCount =
    inProgress.length +
    sourceRecovery.length -
    sourceFailureCount +
    (recovery?.deliveryItems.filter((item) => item.status === "retry_wait")
      .length ?? 0);

  async function decide(
    recommendation: Recommendation,
    decision: RecommendationDecision,
  ) {
    if (pendingId) return;
    setPendingId(recommendation.id);
    setDecisionError(undefined);
    const succeeded = await onDecide(recommendation, decision);
    setPendingId(undefined);
    if (!succeeded) {
      setDecisionError(copy.decisions.decisionNotice);
    }
  }

  async function confirmItsm(candidate: ProjectItsmDecisionCandidate) {
    if (confirmingItsmId) return;
    setConfirmingItsmId(candidate.connection.id);
    setDecisionError(undefined);
    try {
      await onConfirmItsm(candidate);
    } catch {
      setDecisionError(copy.decisions.confirmItsmProblem);
    } finally {
      setConfirmingItsmId(undefined);
    }
  }

  async function retryAnalysis(recommendation: Recommendation) {
    if (pendingId) return;
    setPendingId(recommendation.id);
    setDecisionError(undefined);
    const succeeded = await onRetryAnalysis(recommendation);
    setPendingId(undefined);
    if (!succeeded) {
      setDecisionError(copy.decisions.retryAnalysisProblem);
    }
  }

  const content = (
    <section
      className={`decision-page${mode === "home" ? " decision-page--inline" : ""}`}
      aria-busy={loading}
    >
      {mode !== "home" && (
        <header className="page-heading decision-page__heading">
          <div>
            <h1>
              {mode === "history"
                ? copy.home.openDecisionInbox
                : copy.decisions.title}
            </h1>
            <p>{copy.decisions.description}</p>
          </div>
          <span className="decision-page__symbol" aria-hidden="true">
            <Inbox />
          </span>
        </header>
      )}

      {(error || decisionError) && (
        <p className="inline-alert" role="alert">
          {decisionError ?? error}
        </p>
      )}

      {mode === "history" && actionableRecoveryCount > 0 && (
        <WorkspaceNextAction
          kind="recovery"
          icon={ShieldAlert}
          reason={nextActionCopy.recovery(actionableRecoveryCount)}
          detail={nextActionCopy.recoveryDetail}
          action={nextActionCopy.openRecovery}
          onOpen={() => {
            const section = recoverySection.current;
            if (!section) return;
            for (const details of section.querySelectorAll("details")) details.open = true;
            focusWorkspaceActionTarget(section.querySelector("summary"));
          }}
        />
      )}

      {mode === "history" && recovery && hasRecovery && (
        <section
          ref={recoverySection}
          className="home-review-actions__recoveries"
          aria-label={deliveryAttentionCopy.section}
          tabIndex={-1}
        >
          <DeliveryRecoveryPanel
            key={`delivery-${recoveryEntry}`}
            items={recovery.deliveryItems}
            onRetry={recovery.onRetryDelivery}
            defaultExpanded={recoveryEntry > 0}
          />
          <InflowRecoveryPanel
            key={`chat-${recoveryEntry}`}
            items={sourceRecovery}
            saving={inflowSaving}
            onRetry={onRetryInflowCompletion}
            onOpenTask={onOpenTask}
            defaultExpanded={recoveryEntry > 0}
          />
        </section>
      )}

      {loading &&
      recommendations.length === 0 &&
      pendingInflow.length === 0 &&
      itsmCandidates.length === 0 &&
      gmailReview.items.length === 0 ? (
        <DecisionInboxSkeleton />
      ) : (
        <>
          <ItsmConfirmationSection
            items={itsmCandidates}
            confirmingId={confirmingItsmId}
            onConfirm={confirmItsm}
          />
          {mode === "page" && (
            <InflowDecisionSection
              items={pendingInflow}
              saving={inflowSaving}
              onPromote={onPromoteInflow}
              onDismiss={onDismissInflow}
              onRetryAnalysis={onRetryInflowAnalysis}
              onOpenTask={onOpenTask}
            />
          )}
          {mode === "page" && <GmailInflowReview {...gmailReview} />}
          {(mode !== "home" || pending.length > 0) && (
            <DecisionSection
              id="pending-decisions"
              title={copy.decisions.pendingTitle}
              items={pending}
              pendingId={pendingId}
              emptyTitle={copy.decisions.emptyPendingTitle}
              emptyDescription={copy.decisions.emptyPendingDescription}
              onOpenConversation={onOpenConversation}
              onDecide={decide}
              onRetryAnalysis={retryAnalysis}
            />
          )}
          {inProgress.length > 0 && (
            <DecisionSection
              id="in-progress-decisions"
              title={copy.decisions.inProgressTitle}
              items={inProgress}
              pendingId={pendingId}
              emptyTitle=""
              emptyDescription=""
              onOpenConversation={onOpenConversation}
              onDecide={decide}
              onRetryAnalysis={retryAnalysis}
            />
          )}
          {retryable.length > 0 && (
            <DecisionSection
              id="retry-decisions"
              title={copy.decisions.retryTitle}
              items={retryable}
              pendingId={pendingId}
              emptyTitle=""
              emptyDescription=""
              onOpenConversation={onOpenConversation}
              onDecide={decide}
              onRetryAnalysis={retryAnalysis}
            />
          )}
          <DecisionHistory
            items={history}
            pendingId={pendingId}
            onOpenConversation={onOpenConversation}
            onDecide={decide}
            onRetryAnalysis={retryAnalysis}
          />
        </>
      )}
    </section>
  );
  if (mode !== "home") return content;
  return (
    <details id="home-review-actions" className="home-review-actions">
      <summary className="focus-visible-control">
        <span>확인·처리 기록</span>
        <span>
          {loading ? "확인 중…" : `${attentionCount}건 확인 필요`}
          {processingCount > 0 ? ` · ${processingCount}건 처리 중` : ""}
        </span>
        <ChevronDown aria-hidden="true" />
      </summary>
      <p>
        알림 전송과 Chat 반영 상태, 승인이 필요한 제안과 처리 기록을 확인해요.
        새 업무는 위의 업무 요청에서 정리해 주세요.
      </p>
      {content}
    </details>
  );
}

function ItsmConfirmationSection({
  items,
  confirmingId,
  onConfirm,
}: {
  items: ProjectItsmDecisionCandidate[];
  confirmingId: string | undefined;
  onConfirm(candidate: ProjectItsmDecisionCandidate): Promise<void>;
}) {
  if (items.length === 0) return null;
  return (
    <section className="decision-section" aria-labelledby="itsm-decisions">
      <header>
        <h2 id="itsm-decisions">{copy.decisions.itsmTitle}</h2>
        <span>{copy.decisions.count(items.length)}</span>
      </header>
      <ol>
        {items.map((candidate) => (
          <li
            className="decision-card decision-card--itsm"
            data-status="pending"
            key={candidate.connection.id}
          >
            <span className="decision-card__icon" aria-hidden="true">
              <ShieldAlert />
            </span>
            <div className="decision-card__body">
              <div className="decision-card__title-row">
                <h3>
                  {copy.decisions.itsmCandidateTitle(
                    candidate.connection.candidateProjectName ??
                      candidate.projectName,
                  )}
                </h3>
                <span>{copy.decisions.inflowStatus}</span>
              </div>
              <p>{copy.decisions.itsmCandidateDescription}</p>
              <dl>
                <div>
                  <dt>{copy.decisions.project}</dt>
                  <dd>{candidate.projectName}</dd>
                </div>
              </dl>
            </div>
            <div className="decision-card__actions">
              <button
                className="primary-button focus-visible-control"
                type="button"
                disabled={Boolean(confirmingId)}
                onClick={() => void onConfirm(candidate)}
              >
                {confirmingId === candidate.connection.id && (
                  <span className="button-spinner" aria-hidden="true" />
                )}
                {copy.decisions.confirmItsm}
              </button>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function DecisionEmptySurface({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="empty-surface">
      <div>
        <strong>{title}</strong>
        <p>{description}</p>
      </div>
    </div>
  );
}

function InflowDecisionSection({
  items,
  saving,
  onPromote,
  onDismiss,
  onRetryAnalysis,
  onOpenTask,
}: {
  items: ProjectInflowItem[];
  saving: boolean;
  onPromote(item: ProjectInflowItem, input: PromoteInflowInput): Promise<void>;
  onDismiss(
    item: ProjectInflowItem,
    input?: { reason?: string; replyToSource?: boolean; markSeen?: boolean },
  ): Promise<void>;
  onRetryAnalysis(item: ProjectInflowItem): Promise<void>;
  onOpenTask(taskId: string): Promise<void>;
}) {
  return (
    <section className="decision-section" aria-labelledby="inflow-decisions">
      <header>
        <h2 id="inflow-decisions">{copy.decisions.inflowTitle}</h2>
        <span>{copy.decisions.count(items.length)}</span>
      </header>
      {items.length === 0 ? (
        <DecisionEmptySurface
          title={copy.decisions.emptyInflowTitle}
          description={copy.decisions.emptyInflowDescription}
        />
      ) : (
        <ul className="decision-section__inflow-list">
          {items.map((item) => (
            <InflowItemRow
              key={inflowConversationKey(item)}
              item={item}
              saving={saving}
              onPromote={onPromote}
              onDismiss={onDismiss}
              onRetryAnalysis={onRetryAnalysis}
              onOpenTask={(taskId) => void onOpenTask(taskId)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

export function inflowDecisionSummary(item: ProjectInflowItem): string {
  const decisions: string[] = [copy.decisions.promoteDecision];
  if (!item.suggestedAssigneeName) decisions.push(copy.decisions.assignee);
  if (!item.suggestedDueAt) decisions.push(copy.decisions.deadline);
  return decisions.join(" · ");
}

export function isProjectInflowDecisionItem(item: ProjectInflowItem): boolean {
  if (item.status === "dismissed")
    return item.dismissalReplyStatus === "failed";
  if (item.status === "promoted") return item.completionStatus === "failed";
  if (item.status !== "pending" || item.reviewed) return false;
  if (item.promotedTaskId) return true;
  if (item.analysisStatus === "failed" || item.analysisStatus === "stale") {
    return true;
  }
  return projectInflowPromotionReadiness(item).canPromote;
}

function DecisionSection({
  id,
  title,
  items,
  pendingId,
  emptyTitle,
  emptyDescription,
  onOpenConversation,
  onDecide,
  onRetryAnalysis,
}: {
  id: string;
  title: string;
  items: Recommendation[];
  pendingId: string | undefined;
  emptyTitle: string;
  emptyDescription: string;
  onOpenConversation(conversationId: string): void;
  onDecide(
    recommendation: Recommendation,
    decision: RecommendationDecision,
  ): Promise<void>;
  onRetryAnalysis(recommendation: Recommendation): Promise<void>;
}) {
  return (
    <section className="decision-section" aria-labelledby={id}>
      <header>
        <h2 id={id}>{title}</h2>
        <span>{copy.decisions.count(items.length)}</span>
      </header>
      {items.length === 0 ? (
        <DecisionEmptySurface
          title={emptyTitle}
          description={emptyDescription}
        />
      ) : (
        <ol>
          {items.map((recommendation) => (
            <DecisionCard
              key={recommendation.id}
              recommendation={recommendation}
              pending={pendingId === recommendation.id}
              interactionLocked={Boolean(pendingId)}
              onOpenConversation={onOpenConversation}
              onDecide={onDecide}
              onRetryAnalysis={onRetryAnalysis}
            />
          ))}
        </ol>
      )}
    </section>
  );
}

function DecisionHistory({
  items,
  pendingId,
  onOpenConversation,
  onDecide,
  onRetryAnalysis,
}: {
  items: Recommendation[];
  pendingId: string | undefined;
  onOpenConversation(conversationId: string): void;
  onDecide(
    recommendation: Recommendation,
    decision: RecommendationDecision,
  ): Promise<void>;
  onRetryAnalysis(recommendation: Recommendation): Promise<void>;
}) {
  if (items.length === 0) return null;
  return (
    <details className="decision-history">
      <summary className="focus-visible-control">
        <span>{copy.decisions.historyTitle}</span>
        <small>{copy.decisions.count(items.length)}</small>
        <ChevronDown aria-hidden="true" />
      </summary>
      <ol>
        {items.map((recommendation) => (
          <DecisionCard
            key={recommendation.id}
            recommendation={recommendation}
            pending={pendingId === recommendation.id}
            interactionLocked={Boolean(pendingId)}
            onOpenConversation={onOpenConversation}
            onDecide={onDecide}
            onRetryAnalysis={onRetryAnalysis}
          />
        ))}
      </ol>
    </details>
  );
}

function DecisionCard({
  recommendation,
  pending,
  interactionLocked,
  onOpenConversation,
  onDecide,
  onRetryAnalysis,
}: {
  recommendation: Recommendation;
  pending: boolean;
  interactionLocked: boolean;
  onOpenConversation(conversationId: string): void;
  onDecide(
    recommendation: Recommendation,
    decision: RecommendationDecision,
  ): Promise<void>;
  onRetryAnalysis(recommendation: Recommendation): Promise<void>;
}) {
  const actionable = isDecisionActionableNow(recommendation);
  const retryable = recommendation.status === "failed";
  const conversationDecision = isConversationDecision(recommendation);
  return (
    <li className="decision-card" data-status={recommendation.status}>
      <span className="decision-card__icon" aria-hidden="true">
        <StatusIcon status={recommendation.status} />
      </span>
      <div className="decision-card__body">
        <div className="decision-card__title-row">
          <h3>{recommendation.title}</h3>
          <span>{statusLabel(recommendation.status)}</span>
        </div>
        <p>{recommendation.rationale}</p>
        <dl>
          <div>
            <dt>{copy.decisions.expectedEffect}</dt>
            <dd>{recommendation.expectedEffect}</dd>
          </div>
          {recommendation.riskSummary && (
            <div>
              <dt>{copy.decisions.risk}</dt>
              <dd>{recommendation.riskSummary}</dd>
            </div>
          )}
        </dl>
        <time dateTime={recommendation.updatedAt}>
          {formatDecisionTime(recommendation.updatedAt)}
        </time>
      </div>
      {actionable && (
        <div className="decision-card__actions">
          <button
            className="text-button focus-visible-control"
            type="button"
            disabled={interactionLocked}
            onClick={() => void onDecide(recommendation, "reject")}
          >
            {copy.decisions.reject}
          </button>
          <button
            className="secondary-button focus-visible-control"
            type="button"
            disabled={interactionLocked}
            onClick={() => void onDecide(recommendation, "defer")}
          >
            {copy.decisions.defer}
          </button>
          <button
            className="primary-button focus-visible-control"
            type="button"
            disabled={interactionLocked}
            onClick={() => {
              if (conversationDecision && recommendation.suggestedEntityId) {
                onOpenConversation(recommendation.suggestedEntityId);
                return;
              }
              void onDecide(recommendation, "approve");
            }}
          >
            {pending && <span className="button-spinner" aria-hidden="true" />}
            {conversationDecision
              ? copy.decisions.openConversation
              : copy.decisions.approve}
          </button>
        </div>
      )}
      {retryable && (
        <div className="decision-card__actions">
          <button
            className="primary-button focus-visible-control"
            type="button"
            disabled={interactionLocked}
            onClick={() => void onRetryAnalysis(recommendation)}
          >
            {pending && <span className="button-spinner" aria-hidden="true" />}
            {copy.decisions.retryAnalysis}
          </button>
        </div>
      )}
    </li>
  );
}

export function isDecisionActionableNow(
  recommendation: Recommendation,
  now = Date.now(),
): boolean {
  if (
    recommendation.status === "pending" ||
    recommendation.status === "analysis_requested"
  ) {
    return true;
  }
  if (recommendation.status !== "deferred" || !recommendation.revisitAt) {
    return false;
  }
  const revisitAt = new Date(recommendation.revisitAt).getTime();
  return Number.isFinite(revisitAt) && revisitAt <= now;
}

export function isDecisionInProgress(recommendation: Recommendation): boolean {
  return (
    recommendation.status === "approved" ||
    recommendation.status === "executing"
  );
}

export function isConversationDecision(
  recommendation: Recommendation,
): boolean {
  return (
    recommendation.suggestedActionKind === "request_analysis" &&
    Boolean(recommendation.suggestedEntityId)
  );
}

function StatusIcon({ status }: { status: Recommendation["status"] }) {
  if (status === "executed") return <CheckCircle2 />;
  if (status === "rejected" || status === "expired") return <XCircle />;
  if (status === "failed") return <ShieldAlert />;
  return <Clock3 />;
}

function statusLabel(status: Recommendation["status"]): string {
  return copy.decisions.status[status];
}

function formatDecisionTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("ko-KR", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function DecisionInboxSkeleton() {
  return (
    <SkeletonGroup className="decision-page__skeleton" label={copy.home.loadingShort} visible>
      <SkeletonBlock className="skeleton--card" />
      <SkeletonBlock className="skeleton--card" />
      <SkeletonBlock className="skeleton--card" />
    </SkeletonGroup>
  );
}
