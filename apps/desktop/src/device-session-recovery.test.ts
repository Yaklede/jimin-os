import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({ isTauri: () => true, invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => native);
afterEach(() => vi.unstubAllGlobals());

beforeEach(() => {
  vi.resetModules();
  native.invoke.mockReset();
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
});

describe("device session recovery", () => {
  it("keeps a newer recovery marker when an older native write finishes", async () => {
    let release!: () => void;
    let persisted: string | undefined;
    let writes = 0;
    native.invoke.mockImplementation(
      async (command: string, args?: { value: string }) => {
        if (command === "read_device_session") return persisted;
        if (command !== "save_device_session")
          throw new Error("unexpected test command");
        if (++writes === 1)
          await new Promise<void>((done) => {
            release = done;
          });
        persisted = args?.value;
      },
    );
    const store = await import("./device-session");
    const value = () => ({
      tokens: {
        accessToken: crypto.randomUUID(),
        refreshToken: crypto.randomUUID(),
      },
    });
    const old = store.saveDeviceSession(
      value(),
      store.prepareDeviceSessionWrite(),
    );
    const nextIntent = store.prepareDeviceSessionWrite();
    release();
    await old;
    expect(await store.readDeviceSession()).toBeUndefined();
    const next = value();
    await store.saveDeviceSession(next, nextIntent);
    expect(await store.readDeviceSession()).toEqual(next);
  });
  it("does not reuse the old secure-store value after an interrupted rotation save", async () => {
    const old = {
      tokens: {
        accessToken: crypto.randomUUID(),
        refreshToken: crypto.randomUUID(),
      },
    };
    native.invoke.mockImplementation(async (command: string) => {
      if (command === "read_device_session") return JSON.stringify(old);
      throw new Error("synthetic secure store write failure");
    });
    const store = await import("./device-session");
    expect(await store.readDeviceSession()).toEqual(old);
    const intent = store.prepareDeviceSessionWrite();
    await expect(
      store.saveDeviceSession(
        {
          tokens: {
            accessToken: crypto.randomUUID(),
            refreshToken: crypto.randomUUID(),
          },
        },
        intent,
      ),
    ).rejects.toThrow("synthetic secure store write failure");
    // Recreate the module as on a new launch, while the device storage survives.
    vi.resetModules();
    const relaunched = await import("./device-session");
    expect(await relaunched.readDeviceSession()).toBeUndefined();
  });
});
