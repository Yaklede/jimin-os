import { withinDeadline } from "./api/request";

type SyncPullOperation = (signal: AbortSignal) => Promise<void>;
type Pull = {
  requested: boolean;
  operation: SyncPullOperation;
  controller: AbortController;
  promise: Promise<void>;
};

/** Coalesces pulses, bounds stalled pulls and invalidates ownership on reset. */
export class SyncPullCoordinator {
  private active: Pull | undefined;

  constructor(private readonly timeoutMs = 45_000) {}

  request(operation: SyncPullOperation): Promise<void> {
    if (this.active) {
      this.active.requested = true;
      this.active.operation = operation;
      return this.active.promise;
    }
    const pull: Pull = {
      requested: true,
      operation,
      controller: new AbortController(),
      promise: Promise.resolve(),
    };
    this.active = pull;
    pull.promise = this.drain(pull);
    return pull.promise;
  }

  reset(): void {
    const previous = this.active;
    this.active = undefined;
    previous?.controller.abort();
  }

  private async drain(pull: Pull): Promise<void> {
    try {
      while (pull.requested && this.active === pull) {
        pull.requested = false;
        try {
          await withinDeadline(pull.operation, {
            signal: pull.controller.signal,
            timeoutMs: this.timeoutMs,
          });
        } catch (error) {
          if (!pull.requested || pull.controller.signal.aborted) throw error;
        }
      }
    } finally {
      if (this.active === pull) this.active = undefined;
    }
  }
}
