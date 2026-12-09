import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionCoordinator, SessionSuperseded } from "./sessionCoordinator";
import type { SessionTokens } from "./api/planning";
afterEach(() => vi.useRealTimers());

const sessions = new Map<string, SessionTokens>();
const session = (name: string) => {
  let value = sessions.get(name);
  if (!value) {
    value = {
      accessToken: crypto.randomUUID(),
      refreshToken: crypto.randomUUID(),
    };
    sessions.set(name, value);
  }
  return value;
};

const storage = () => ({
  prepare: () => crypto.randomUUID(),
  save: async () => undefined,
  clear: async () => undefined,
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, failed) => {
    resolve = done;
    reject = failed;
  });
  return { promise, resolve, reject };
}

describe("authorized device session", () => {
  it("does not mark a newer rotation as saved when an older native write finishes", async () => {
    const first = deferred<void>();
    const second = deferred<void>();
    let writes = 0;
    let preparations = 0;
    const coordinator = new SessionCoordinator({
      changed: () => undefined,
      rotate: async () => session("rotated"),
      storage: {
        ...storage(),
        prepare: () => {
          preparations++;
          return crypto.randomUUID();
        },
        save: () => (++writes === 1 ? first.promise : second.promise),
      },
    });
    const installed = coordinator.install(session("old"));
    await vi.waitFor(() => expect(writes).toBe(1));
    const rotated = coordinator.refresh(session("old").refreshToken);
    await vi.waitFor(() => expect(preparations).toBe(2));
    first.resolve();
    await installed;
    await vi.waitFor(() => expect(writes).toBe(2));
    expect(coordinator.persistence).toBe("recovery_required");
    second.resolve();
    await rotated;
    expect(coordinator.persistence).toBe("saved");
  });
  it("shares one rotation across simultaneous unauthorized requests", async () => {
    const rotated = deferred<ReturnType<typeof session>>();
    const rotate = vi.fn(() => rotated.promise);
    const coordinator = new SessionCoordinator({
      rotate,
      changed: () => undefined,
      storage: storage(),
    });
    coordinator.adopt(session("old"));
    const execute = async (access: string) => {
      if (access === session("old").accessToken) throw { code: "unauthorized" };
      return "fresh result";
    };
    const requests = [
      coordinator.authorized(execute),
      coordinator.authorized(execute),
    ];
    await Promise.resolve();
    rotated.resolve(session("rotated"));
    expect(await Promise.all(requests)).toEqual([
      "fresh result",
      "fresh result",
    ]);
    expect(rotate).toHaveBeenCalledTimes(1);
  });

  it("does not consume refresh when the recovery marker cannot be stored", async () => {
    const rotate = vi.fn(async () => session("rotated"));
    const coordinator = new SessionCoordinator({
      rotate,
      changed: () => undefined,
      storage: {
        ...storage(),
        prepare: () => {
          throw new Error("synthetic storage unavailable");
        },
      },
    });
    coordinator.adopt(session("old"));
    await expect(
      coordinator.refresh(session("old").refreshToken),
    ).rejects.toThrow("synthetic storage unavailable");
    expect(rotate).not.toHaveBeenCalled();
  });

  it("bounds a stalled native write without replaying or losing the current session", async () => {
    vi.useFakeTimers();
    const save = vi.fn(() => new Promise<void>(() => undefined));
    const coordinator = new SessionCoordinator({
      rotate: async () => session("rotated"),
      changed: () => undefined,
      storage: { ...storage(), save },
      storageTimeoutMs: 40,
    });
    const pending = coordinator.install(session("current"));
    await vi.advanceTimersByTimeAsync(40);
    expect(await pending).toBe(false);
    expect(coordinator.persistence).toBe("recovery_required");
    expect(coordinator.current).toEqual(session("current"));
    expect(save).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("does not replace a newer session when an earlier rotation finishes", async () => {
    const rotation = deferred<ReturnType<typeof session>>();
    const coordinator = new SessionCoordinator({
      rotate: () => rotation.promise,
      changed: () => undefined,
      storage: storage(),
    });
    coordinator.adopt(session("old"));
    const pending = coordinator.refresh(session("old").refreshToken);
    coordinator.adopt(session("new"));
    const rejected = expect(pending).rejects.toBeInstanceOf(SessionSuperseded);
    rotation.resolve(session("old-rotated"));
    await rejected;
    expect(coordinator.current).toEqual(session("new"));
  });

  it("ignores an old authorization failure after another session is installed", async () => {
    const response = deferred<string>();
    const coordinator = new SessionCoordinator({
      rotate: async () => session("rotated"),
      changed: () => undefined,
      storage: storage(),
    });
    coordinator.adopt(session("old"));
    const pending = coordinator.authorized(() => response.promise);
    coordinator.adopt(session("new"));
    const rejected = expect(pending).rejects.toBeInstanceOf(SessionSuperseded);
    // The transport failure is final, rather than an initial 401 awaiting rotation.
    response.reject({ code: "unauthorized" });
    await rejected;
    expect(coordinator.current).toEqual(session("new"));
  });

  it("keeps a live session usable but reports that a failed save needs recovery", async () => {
    const coordinator = new SessionCoordinator({
      rotate: async () => session("rotated"),
      changed: () => undefined,
      storage: {
        prepare: () => crypto.randomUUID(),
        save: async () => {
          throw new Error("synthetic storage failure");
        },
        clear: async () => undefined,
      },
    });
    expect(await coordinator.install(session("new"))).toBe(false);
    expect(coordinator.persistence).toBe("recovery_required");
    expect(
      await coordinator.authorized(async () => "current work stays usable"),
    ).toBe("current work stays usable");
  });

  it("marks durable recovery before consuming a one-use refresh value, then stores its replacement", async () => {
    let marked = false;
    let saved: ReturnType<typeof session> | undefined;
    const coordinator = new SessionCoordinator({
      changed: () => undefined,
      rotate: async () => {
        expect(marked).toBe(true);
        return session("rotated");
      },
      storage: {
        prepare: () => {
          marked = true;
          return crypto.randomUUID();
        },
        save: async (value) => {
          saved = value;
        },
        clear: async () => undefined,
      },
    });
    coordinator.adopt(session("old"));
    expect(await coordinator.refresh(session("old").refreshToken)).toEqual(
      session("rotated"),
    );
    expect(saved).toEqual(session("rotated"));
  });

  it("invalidates work before clearing the persisted session", async () => {
    const rotation = deferred<ReturnType<typeof session>>();
    const coordinator = new SessionCoordinator({
      rotate: () => rotation.promise,
      changed: () => undefined,
      storage: storage(),
    });
    coordinator.adopt(session("old"));
    const pending = coordinator.refresh(session("old").refreshToken);
    const rejected = expect(pending).rejects.toBeInstanceOf(SessionSuperseded);
    await coordinator.clear();
    rotation.resolve(session("old-rotated"));
    await rejected;
    expect(coordinator.current).toBeUndefined();
  });

  it("never consumes a refresh value again after its response is lost", async () => {
    let rotations = 0;
    const coordinator = new SessionCoordinator({
      rotate: async () => {
        rotations++;
        throw new Error("synthetic lost response");
      },
      changed: () => undefined,
      storage: storage(),
    });
    coordinator.adopt(session("old"));
    for (let i = 0; i < 2; i++) {
      await expect(
        coordinator.refresh(session("old").refreshToken),
      ).rejects.toMatchObject({ code: "unauthorized" });
    }
    expect(rotations).toBe(1);
  });
});
