import type { SessionTokens } from "./api/planning";
import { isUnauthorizedFailure } from "./session-retry";
import { withinDeadline } from "./api/request";

export class SessionSuperseded extends Error {
  readonly code = "superseded";
  constructor() {
    super("The request belongs to a previous session.");
  }
}

export class SessionRecoveryRequired extends Error {
  readonly code = "unauthorized";
  constructor(readonly epoch: number) {
    super("The device session needs recovery.");
  }
}

export type SessionStorage = {
  prepare(): string;
  save(value: SessionTokens, intent: string): Promise<void>;
  clear(intent: string): Promise<void>;
};

type SessionPorts = {
  rotate(value: string): Promise<SessionTokens>;
  changed(value: SessionTokens | undefined): void;
  storage: SessionStorage;
  storageTimeoutMs?: number;
  persistenceChanged?(state: "saved" | "recovery_required"): void;
};

/** Owns rotation and session lifetime; callers never apply a rotation themselves. */
export class SessionCoordinator {
  private value: SessionTokens | undefined;
  private generation = 0;
  private uncertainRotationEpoch: number | undefined;
  private pending:
    { generation: number; promise: Promise<SessionTokens> } | undefined;
  private storeTail: Promise<unknown> = Promise.resolve();
  private storeGeneration = 0;
  private storageState: "saved" | "recovery_required" = "saved";

  constructor(private readonly ports: SessionPorts) {}

  get current() {
    return this.value;
  }
  get epoch() {
    return this.generation;
  }
  get persistence() {
    return this.storageState;
  }
  isCurrent(epoch: number) {
    return this.generation === epoch;
  }

  adopt(value: SessionTokens | undefined) {
    this.generation += 1;
    this.value = value;
    this.ports.changed(value);
  }

  async install(value: SessionTokens): Promise<boolean> {
    const { intent, revision } = this.prepareWrite();
    this.adopt(value);
    return this.write(this.generation, revision, () =>
      this.ports.storage.save(value, intent),
    );
  }

  async clear(): Promise<boolean> {
    this.adopt(undefined);
    const { intent, revision } = this.prepareWrite();
    return this.write(this.generation, revision, () =>
      this.ports.storage.clear(intent),
    );
  }

  private prepareWrite() {
    const intent = this.ports.storage.prepare();
    const revision = ++this.storeGeneration;
    this.setPersistence("recovery_required");
    return { intent, revision };
  }

  private setPersistence(state: "saved" | "recovery_required") {
    this.storageState = state;
    this.ports.persistenceChanged?.(state);
  }

  private async write(
    epoch: number,
    revision: number,
    operation: () => Promise<void>,
  ): Promise<boolean> {
    // A native write cannot always be cancelled. Keep actual writes serialized,
    // while bounding how long UI callers have to wait for an acknowledgement.
    const write = this.storeTail
      .catch(() => undefined)
      .then(async () => {
        if (!this.isCurrent(epoch)) throw new SessionSuperseded();
        await operation();
        if (!this.isCurrent(epoch)) throw new SessionSuperseded();
        if (revision === this.storeGeneration) this.setPersistence("saved");
      });
    this.storeTail = write.catch(() => undefined);
    try {
      await withinDeadline(() => write, {
        timeoutMs: this.ports.storageTimeoutMs ?? 5_000,
      });
      return revision === this.storeGeneration;
    } catch (error) {
      if (!this.isCurrent(epoch)) throw new SessionSuperseded();
      if (revision === this.storeGeneration)
        this.setPersistence("recovery_required");
      return false;
    }
  }

  async authorized<T>(operation: (access: string) => Promise<T>): Promise<T> {
    const epoch = this.generation;
    const session = this.value;
    if (!session) throw new SessionRecoveryRequired(epoch);
    try {
      let result: T;
      try {
        result = await operation(session.accessToken);
      } catch (error) {
        if (!this.isCurrent(epoch)) throw new SessionSuperseded();
        if (!isUnauthorizedFailure(error)) throw error;
        const next = await this.refresh(session.refreshToken);
        if (!this.isCurrent(epoch)) throw new SessionSuperseded();
        result = await operation(next.accessToken);
      }
      if (!this.isCurrent(epoch)) throw new SessionSuperseded();
      return result;
    } catch (error) {
      if (!this.isCurrent(epoch)) throw new SessionSuperseded();
      throw error;
    }
  }

  async refresh(stale: string): Promise<SessionTokens> {
    const epoch = this.generation;
    if (!this.value) throw new SessionSuperseded();
    if (this.uncertainRotationEpoch === epoch)
      throw new SessionRecoveryRequired(epoch);
    if (this.value.refreshToken !== stale) return this.value;
    if (this.pending?.generation === epoch) return this.pending.promise;
    const promise = (async () => {
      let rotationStarted = false;
      try {
        const { intent, revision } = this.prepareWrite();
        rotationStarted = true;
        const next = await this.ports.rotate(stale);
        if (!this.isCurrent(epoch)) throw new SessionSuperseded();
        this.value = next;
        this.ports.changed(next);
        await this.write(epoch, revision, () =>
          this.ports.storage.save(next, intent),
        );
        return next;
      } catch (error) {
        if (!this.isCurrent(epoch)) throw new SessionSuperseded();
        // A lost response might already have consumed the one-use verifier.
        // Recover through the trusted-session flow instead of rotating it again.
        if (rotationStarted) {
          this.uncertainRotationEpoch = epoch;
          throw new SessionRecoveryRequired(epoch);
        }
        throw error;
      }
    })();
    const pending = { generation: epoch, promise };
    this.pending = pending;
    try {
      return await promise;
    } finally {
      if (this.pending === pending) this.pending = undefined;
    }
  }
}
