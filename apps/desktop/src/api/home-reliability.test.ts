import { afterEach, expect, it, vi } from "vitest";
import { fetchHomeSnapshot } from "./home";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("returns a finite failure for an unreachable home read instead of leaving the screen busy", async () => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "fetch",
    vi.fn(() => new Promise<never>(() => undefined)),
  );
  let failure: unknown;
  const pending = fetchHomeSnapshot(
    "https://jimin-os.example",
    crypto.randomUUID(),
    new Date(0),
    new Date(1),
  ).catch((error: unknown) => {
    failure = error;
  });
  await vi.advanceTimersByTimeAsync(15_001);
  expect(failure).toMatchObject({ code: "unavailable", kind: "timeout" });
  await pending;
});
