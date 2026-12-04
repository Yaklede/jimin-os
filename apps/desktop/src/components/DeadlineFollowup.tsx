import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { deadlineFollowupCopy as copy } from "../copy/deadlineFollowup";
import {
  PlanningRequestError,
  type DeadlineFollowup,
  type DeadlineFollowupActions,
  type Task,
} from "../api/planning";

export function useDeadlineFollowups(actions?: DeadlineFollowupActions) {
  const source = useRef(actions);
  source.current = actions;
  const [items, setItems] = useState<DeadlineFollowup[]>([]);
  const [unavailable, setUnavailable] = useState(false);
  const epoch = useRef(0);
  async function refresh() {
    if (!source.current || document.visibilityState === "hidden") return;
    const run = ++epoch.current;
    try {
      const next = await source.current.list();
      if (run === epoch.current) {
        setItems(next);
        setUnavailable(false);
      }
    } catch {
      if (run === epoch.current) setUnavailable(true);
    }
  }
  const enabled = Boolean(actions);
  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const interval = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      epoch.current++;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [enabled]);
  function withdraw(id: string) {
    epoch.current++;
    setItems((current) => current.filter((item) => item.taskId !== id));
  }
  return { items, withdraw, refresh, unavailable };
}

export function DeadlineFollowupEditor({
  task,
  item,
  current,
  actions,
  onFinish,
}: {
  task: Task;
  item: DeadlineFollowup;
  actions: DeadlineFollowupActions;
  current: boolean;
  onFinish(message: string): void;
}) {
  const deadline = new Date(task.dueAt!);
  const when = deadline.toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const overdue = deadline.getTime() <= Date.now();
  const [message, setMessage] = useState(() =>
    copy.draft(
      task.assigneeName ?? "",
      task.title,
      when,
      overdue,
      item.completionHint ?? "",
    ),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const id = useId();
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (lock.current || !message.trim() || !current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await actions.approve(item, message.trim());
      onFinish(copy.queued);
    } catch (e) {
      if (e instanceof PlanningRequestError && e.code === "conflict") {
        onFinish(copy.changed);
      } else {
        setError(copy.requestProblem);
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <form className="deadline-followup" onSubmit={submit} aria-labelledby={id}>
      <strong id={id}>{copy.title}</strong>
      {current ? (
        <p>{copy.reason(overdue)}</p>
      ) : (
        <p role="status">{copy.expired}</p>
      )}
      <label htmlFor={id + "-text"}>{copy.field}</label>
      <textarea
        id={id + "-text"}
        rows={3}
        maxLength={1200}
        readOnly={busy}
        value={message}
        onChange={(e) => setMessage(e.target.value)}
      />
      <p>{copy.destination(item.roomName)}</p>
      <button
        className="primary-button focus-visible-control"
        type="submit"
        disabled={busy || !message.trim() || !current}
      >
        {busy ? copy.sending : copy.send}
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
