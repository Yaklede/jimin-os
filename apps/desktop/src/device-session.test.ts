import { describe, expect, it, vi } from "vitest";

import {
  clearDeviceSession,
  readDeviceSession,
  readOrCreateInstallationId,
  saveDeviceSession,
  shouldUseNativeSecureStore,
  startDesignPreviewSession,
} from "./device-session";

const native = vi.hoisted(() => ({ isTauri: () => true, invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => native);

describe("shouldUseNativeSecureStore", () => {
  it("keeps production Tauri sessions in the native secure store", () => {
    expect(shouldUseNativeSecureStore(true, undefined)).toBe(true);
  });

  it("uses browser storage for explicitly marked local test builds", () => {
    expect(shouldUseNativeSecureStore(true, "1")).toBe(false);
  });

  it("uses browser storage outside the Tauri runtime", () => {
    expect(shouldUseNativeSecureStore(false, undefined)).toBe(false);
  });
});

it("leaves the native credential store alone once the design preview is started", async () => {
  const tokens = () => ({
    accessToken: crypto.randomUUID(),
    refreshToken: crypto.randomUUID(),
  });
  const real = { tokens: tokens() };
  native.invoke.mockResolvedValue(JSON.stringify(real));
  expect(await readDeviceSession()).toEqual(real);
  expect(native.invoke).toHaveBeenCalledWith("read_device_session");
  native.invoke.mockClear();

  const preview = { tokens: tokens() };
  startDesignPreviewSession(preview.tokens);
  expect(await readDeviceSession()).toEqual(preview);
  await readOrCreateInstallationId();
  await saveDeviceSession({ tokens: tokens() });
  await clearDeviceSession();
  expect(await readDeviceSession()).toBeUndefined();
  expect(native.invoke).not.toHaveBeenCalled();
});
