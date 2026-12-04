import { Check, CircleAlert, Clock3, Sparkle } from "lucide-react";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  workFeedbackCopy,
  type WorkFeedbackAction,
} from "../copy/workFeedback";
import {
  settleWorkFeedback,
  type WorkFeedbackNotice,
} from "./workFeedbackState";
import { Spinner } from "./Spinner";

export type RunWorkFeedback = <T>(
  action: WorkFeedbackAction,
  operation: () => Promise<T>,
  confirmed?: (result: T) => boolean,
) => Promise<T>;

export function useWorkFeedback() {
  const nextId = useRef(0);
  const [notice, setNotice] = useState<WorkFeedbackNotice>();
  const clear = useCallback(() => setNotice(undefined), []);
  const dismiss = useCallback((id: number) => {
    setNotice((current) => settleWorkFeedback(current, id, false));
  }, []);
  const run = useCallback<RunWorkFeedback>(
    async (action, operation, confirmed) => {
      const id = ++nextId.current;
      setNotice({ id, action, phase: "submitting" });
      try {
        const result = await operation();
        const succeeded = confirmed?.(result) ?? true;
        setNotice((current) => settleWorkFeedback(current, id, succeeded));
        return result;
      } catch (error) {
        dismiss(id);
        throw error;
      }
    },
    [dismiss],
  );
  return { notice, run, clear, dismiss };
}

export function useWorkFeedbackExpiry(active: boolean, onHide: () => void) {
  const [leaving, setLeaving] = useState(false);
  const hide = useEffectEvent(onHide);

  useEffect(() => {
    if (!active) {
      setLeaving(false);
      return;
    }
    let exit: number | undefined;
    const hold = window.setTimeout(() => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        hide();
        return;
      }
      setLeaving(true);
      exit = window.setTimeout(hide, 160);
    }, 2_200);
    return () => {
      window.clearTimeout(hold);
      window.clearTimeout(exit);
    };
  }, [active]);

  return leaving;
}

type FeedbackMode =
  "submitting" | "complete" | "reflected" | "reflecting" | "attention";

export function WorkFeedbackHeading({
  mode,
  title,
  supporting,
  attention,
}: {
  mode: FeedbackMode;
  title: string;
  supporting?: string;
  attention?: boolean;
}) {
  return (
    <div
      className="assignment-receipt__state"
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      <span className="assignment-receipt__mark" aria-hidden="true">
        {mode === "submitting" ? (
          <Spinner />
        ) : mode === "complete" ? (
          <>
            <Check className="assignment-receipt__check" />
            <Sparkle className="assignment-receipt__spark" />
          </>
        ) : mode === "reflected" ? (
          <Check />
        ) : mode === "reflecting" ? (
          <Clock3 />
        ) : (
          <CircleAlert />
        )}
      </span>
      <div>
        <strong>{title}</strong>
        {supporting && <small data-attention={attention}>{supporting}</small>}
      </div>
    </div>
  );
}

export function WorkspaceActionFeedback({
  notice,
  onDismiss,
  suppressed,
}: {
  notice: WorkFeedbackNotice;
  onDismiss: (id: number) => void;
  suppressed: boolean;
}) {
  const element = useRef<HTMLDivElement>(null);
  const complete = notice.phase === "complete";
  const leaving = useWorkFeedbackExpiry(complete, () => onDismiss(notice.id));
  const title = workFeedbackCopy[notice.action][complete ? 1 : 0];

  useLayoutEffect(() => {
    element.current?.toggleAttribute(
      "data-from-dialog",
      Boolean(document.querySelector("dialog[open]")),
    );
  }, []);

  useLayoutEffect(() => {
    const popup = element.current;
    if (suppressed || !popup || typeof popup.showPopover !== "function") return;
    // Paint above a native dialog, without autofocus, focus trapping, or light dismissal.
    popup.setAttribute("popover", "manual");
    popup.showPopover();
    return () => {
      popup.hidePopover();
      popup.removeAttribute("popover");
    };
  }, [suppressed]);

  return createPortal(
    <div
      ref={element}
      className="workspace-action-feedback"
      hidden={suppressed}
    >
      <div
        className="assignment-receipt"
        data-state={notice.phase}
        data-leaving={leaving}
      >
        <header className="assignment-receipt__header">
          <WorkFeedbackHeading mode={notice.phase} title={title} />
        </header>
      </div>
    </div>,
    document.body,
  );
}
