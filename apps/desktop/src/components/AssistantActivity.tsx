import { useSyncExternalStore } from "react";
import { ThinkingOrb, type OrbState } from "thinking-orbs";

import type { AgentJob, ConversationMessage } from "../api/agent";
import { currentAppearance } from "../appearance-preferences";
import { copy } from "../copy";
import { useDelayedSkeleton } from "./ContentSkeleton";
import { assistantTurnFeedback } from "./conversationResponse";
import "./assistantActivity.css";

const ORB_DELAY_MS = 2000;

export function assistantOrbState(
  state: AgentJob["state"] | undefined,
  reply: ConversationMessage | undefined,
): OrbState | undefined {
  if (state === "queued" || state === "claimed") return "breathing";
  if (state === "retry_wait") return "working";
  if (state === "running") {
    return reply?.status === "streaming" && reply.content.trim()
      ? "composing"
      : "working";
  }
  return undefined;
}

function subscribeToMode(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributeFilter: ["data-preview-theme"],
  });
  return () => observer.disconnect();
}

const appearanceMode = () => currentAppearance().mode;
const serverAppearance = () => "dark" as const;

const motionQuery = "(prefers-reduced-motion: reduce)";
function watchMotion(listener: () => void) {
  const media = window.matchMedia(motionQuery);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}
export function ActivityOrb({ state }: { state: OrbState }) {
  const reduced = useSyncExternalStore(
    watchMotion,
    () => window.matchMedia(motionQuery).matches,
    () => true,
  );
  const theme = useSyncExternalStore(
    subscribeToMode,
    appearanceMode,
    serverAppearance,
  );
  if (reduced) return <i aria-hidden="true" className="request-still-dot" />;
  return (
    <ThinkingOrb state={state} theme={theme} size={20} aria-hidden="true" />
  );
}

export function AssistantActivity({
  job,
  reply,
}: {
  job: AgentJob | undefined;
  reply: ConversationMessage | undefined;
}) {
  const feedback = assistantTurnFeedback(job, reply);
  const orb = assistantOrbState(job?.state, reply);
  const showOrb = useDelayedSkeleton(Boolean(orb), ORB_DELAY_MS, 0);
  if (!feedback) return null;
  const label =
    job?.state === "running" && orb !== "composing"
      ? copy.home.commandProcessing
      : feedback.label;

  return (
    <p
      className="assistant-turn-feedback assistant-turn-feedback--thread assistant-activity"
      data-tone={feedback.tone}
      data-phase={orb ?? job?.state}
      role={feedback.tone === "error" ? "alert" : "status"}
      aria-live={feedback.tone === "error" ? undefined : "polite"}
    >
      <span className="assistant-activity__marker" aria-hidden="true">
        {orb && showOrb ? <ActivityOrb state={orb} /> : <i />}
      </span>
      <span className="assistant-activity__label">{label}</span>
    </p>
  );
}

/**
 * The one "the assistant is working on this" line outside a conversation turn: the same
 * marker and sentence as a turn's status, never a progress rail. The marker becomes the
 * orb only when the work outlasts ORB_DELAY_MS, so a quick save never animates.
 */
export function AssistantWorking({ label }: { label: string }) {
  const showOrb = useDelayedSkeleton(true, ORB_DELAY_MS, 0);
  return (
    <p
      className="assistant-activity assistant-working"
      data-tone="busy"
      role="status"
      aria-live="polite"
    >
      <span className="assistant-activity__marker" aria-hidden="true">
        {showOrb ? <ActivityOrb state="working" /> : <i />}
      </span>
      <span className="assistant-activity__label">{label}</span>
    </p>
  );
}
