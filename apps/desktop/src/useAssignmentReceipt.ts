import { useEffect, useRef, useState } from "react";
import {
  assignmentStillPending,
  fetchAssignmentReceipt,
  type AssignmentReceiptData,
} from "./api/assignmentReceipt";
import type { ProjectInflowItem } from "./api/googleChat";

export type SubmittedAssignment = {
  key: number;
  origin: "home" | "projects";
  item: ProjectInflowItem;
  title: string;
  intent: "assignment" | "registration";
  focusOnConfirmation?: boolean;
  /** "holding": approved on screen, waiting a few seconds so it can be taken back; nothing sent yet. */
  phase: "holding" | "submitting" | "accepted" | "error";
  holdUntil?: number;
  assigneeName?: string;
  taskId?: string;
  data?: AssignmentReceiptData;
  readError?: boolean;
  pollingPaused?: boolean;
  feedbackHidden?: boolean;
};

export function useAssignmentReceipt({
  base,
  authenticate,
  onRegisteredTask,
  visible,
  sessionActive,
}: {
  base: string;
  authenticate<T>(request: (access: string) => Promise<T>): Promise<T>;
  onRegisteredTask(task: import("./api/planning").Task): void;
  visible: "home" | "projects" | undefined;
  sessionActive: boolean;
}) {
  const serial = useRef(0);
  const [receipt, setReceipt] = useState<SubmittedAssignment>();
  const [refresh, setRefresh] = useState(0);
  const active =
    sessionActive && receipt?.origin === visible ? receipt : undefined;
  const key = active?.key;
  const phase = active?.phase;
  const projectId = active?.item.projectId;
  const itemId = active?.item.id;

  useEffect(() => {
    if (!sessionActive) setReceipt(undefined);
  }, [sessionActive]);

  useEffect(() => {
    if (key === undefined || !projectId || !itemId || phase === "holding")
      return;
    const controller = new AbortController();
    const source = { projectId, id: itemId };
    let timer: number | undefined;
    const deadline = Date.now() + 30_000;
    const update = (change: Partial<SubmittedAssignment>) => {
      if (!controller.signal.aborted)
        setReceipt((current) =>
          current?.key === key ? { ...current, ...change } : current,
        );
    };
    async function read() {
      try {
        const data = await authenticate((access) =>
          fetchAssignmentReceipt(base, access, source, controller.signal),
        );
        if (controller.signal.aborted) return;
        if (
          data.registration === "promoted" &&
          data.registeredTask?.id === data.taskId
        )
          onRegisteredTask(data.registeredTask);
        const expired = Date.now() >= deadline && assignmentStillPending(data);
        update({ data, readError: false, pollingPaused: expired });
        if (
          phase !== "error" &&
          assignmentStillPending(data) &&
          Date.now() < deadline
        )
          timer = window.setTimeout(() => void read(), 1500);
      } catch {
        update({ readError: true, pollingPaused: Date.now() >= deadline });
        if (
          Date.now() < deadline &&
          phase !== "error" &&
          !controller.signal.aborted
        )
          timer = window.setTimeout(() => void read(), 3000);
      }
    }
    // Give a fast registration one round trip rather than racing it with reads.
    timer = window.setTimeout(
      () => void read(),
      phase === "submitting" ? 700 : 0,
    );
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [
    authenticate,
    base,
    itemId,
    key,
    onRegisteredTask,
    phase,
    projectId,
    refresh,
  ]);

  return {
    receipt: active,
    start(
      origin: SubmittedAssignment["origin"],
      item: ProjectInflowItem,
      title: string,
      intent: SubmittedAssignment["intent"],
      focusOnConfirmation = false,
      holdMs = 0,
      assigneeName?: string,
    ) {
      const key = ++serial.current;
      setReceipt({
        key,
        origin,
        item,
        title,
        intent,
        focusOnConfirmation,
        phase: holdMs > 0 ? "holding" : "submitting",
        holdUntil: holdMs > 0 ? Date.now() + holdMs : undefined,
        assigneeName,
      });
      return key;
    },
    /** The wait is over: the approval is now being written. */
    release(key: number) {
      setReceipt((current) =>
        current?.key === key && current.phase === "holding"
          ? { ...current, phase: "submitting", holdUntil: undefined }
          : current,
      );
    },
    finish(key: number, item?: ProjectInflowItem) {
      setReceipt((current) =>
        current?.key === key
          ? {
              ...current,
              phase: item?.promotedTaskId ? "accepted" : "error",
              taskId: item?.promotedTaskId ?? current.taskId,
            }
          : current,
      );
    },
    retryAccepted(key: number, target: "source" | string) {
      setReceipt((current) => {
        if (current?.key !== key || !current.data) return current;
        const data = current.data;
        return {
          ...current,
          data:
            target === "source"
              ? {
                  ...data,
                  reaction:
                    data.reaction === "failed" ? "pending" : data.reaction,
                  reply: data.reply === "failed" ? "pending" : data.reply,
                }
              : {
                  ...data,
                  deliveries: data.deliveries.map((entry) =>
                    entry.id === target
                      ? { ...entry, status: "queued" }
                      : entry,
                  ),
                },
        };
      });
    },
    refresh() {
      setRefresh((value) => value + 1);
    },
    hideFeedback(key: number) {
      setReceipt((current) =>
        current?.key === key ? { ...current, feedbackHidden: true } : current,
      );
    },
    close(key?: number) {
      setReceipt((current) =>
        key === undefined || current?.key === key ? undefined : current,
      );
    },
  };
}
