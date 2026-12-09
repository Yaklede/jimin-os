import { withinDeadline } from "./api/request";

type QueryObserver<T> = {
  loading?(value: boolean): void;
  data(value: T): void;
  error?(error: unknown | undefined): void;
};

export class LatestRequestGate {
  private generation = 0;
  private active:
    { key: string; controller: AbortController; finish(): void } | undefined;

  begin(): number {
    this.invalidate();
    return this.generation;
  }

  invalidate(): void {
    this.generation += 1;
    const previous = this.active;
    this.active = undefined;
    previous?.controller.abort();
    previous?.finish();
  }

  /** Navigation may adopt a destination which is already being prefetched. */
  retain(key: string | undefined): void {
    if (key !== undefined && this.active?.key === key) return;
    this.invalidate();
  }

  isCurrent(generation: number): boolean {
    return generation === this.generation;
  }

  async run<T>(
    key: string,
    read: (signal: AbortSignal) => Promise<T>,
    observer: QueryObserver<T>,
    timeoutMs = 15_000,
  ): Promise<T | undefined> {
    const generation = this.begin();
    const owner = {
      key,
      controller: new AbortController(),
      finish: () => observer.loading?.(false),
    };
    this.active = owner;
    observer.error?.(undefined);
    observer.loading?.(true);
    try {
      const result = await withinDeadline(read, {
        signal: owner.controller.signal,
        timeoutMs,
      });
      if (!this.isCurrent(generation)) return undefined;
      observer.data(result);
      return result;
    } catch (error) {
      if (
        this.isCurrent(generation) &&
        !owner.controller.signal.aborted &&
        !(error instanceof Error && error.name === "AbortError") &&
        !(
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === "superseded"
        )
      ) {
        observer.error?.(error);
      }
      return undefined;
    } finally {
      if (this.active === owner) {
        this.active = undefined;
        owner.finish();
      }
    }
  }
}
