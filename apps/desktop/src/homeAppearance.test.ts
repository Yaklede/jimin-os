import { afterEach, describe, expect, it, vi } from "vitest";
import { readHomeAppearance, saveHomeAppearance } from "./homeAppearance";
import { defaultShortcuts, readShortcuts } from "./keyboardShortcuts";

afterEach(() => vi.unstubAllGlobals());

describe("home appearance", () => {
  it("opens the assistant home unless the classic home was chosen; remembers switching back", () => {
    const storage = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => storage.get(key),
        setItem: (key: string, value: string) => storage.set(key, value),
      },
    });
    expect(readHomeAppearance()).toBe("assistant");
    saveHomeAppearance("classic");
    expect(readHomeAppearance()).toBe("classic");
    saveHomeAppearance("assistant");
    expect(readHomeAppearance()).toBe("assistant");
  });

  it("does not steal a binding that was customized before the switch existed", () => {
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () =>
          JSON.stringify({
            ...defaultShortcuts,
            today: defaultShortcuts.homeMode,
            homeMode: undefined,
          }),
      },
    });
    expect(readShortcuts().today).toEqual(defaultShortcuts.homeMode);
    expect(readShortcuts().homeMode).toBeUndefined();
  });

  it("falls back without crashing if device storage is blocked", () => {
    vi.stubGlobal("window", {
      get localStorage() {
        throw new Error("disabled");
      },
    });
    expect(readHomeAppearance()).toBe("assistant");
    expect(() => saveHomeAppearance("classic")).not.toThrow();
  });
});
