import { afterEach, expect, it, vi } from "vitest";
import { requestJson, withinDeadline } from "./request";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("cancels reads without reporting a network failure or leaving a timer", async () => {
  vi.useFakeTimers();
  const controller = new AbortController();
  vi.stubGlobal(
    "fetch",
    vi.fn(() => new Promise<Response>(() => undefined)),
  );
  const pending = requestJson(
    "https://jimin-os.example/v1/home",
    {},
    { signal: controller.signal },
  );
  const cancelled = expect(pending).rejects.toMatchObject({
    name: "AbortError",
  });
  controller.abort();
  await cancelled;
  expect(vi.getTimerCount()).toBe(0);
});

it("never retries a mutation just because its acknowledgement times out", async () => {
  vi.useFakeTimers();
  const send = vi.fn(() => new Promise<Response>(() => undefined));
  vi.stubGlobal("fetch", send);
  const pending = requestJson(
    "https://jimin-os.example/v1/tasks",
    { method: "POST" },
    { timeoutMs: 40 },
  );
  const failed = expect(pending).rejects.toMatchObject({ kind: "timeout" });
  await vi.advanceTimersByTimeAsync(40);
  await failed;
  expect(send).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
});

it("releases a caller and aborts transport even when a read never settles", async () => {
  vi.useFakeTimers();
  let transport: AbortSignal | undefined;
  const pending = withinDeadline(
    (signal) => {
      transport = signal;
      return new Promise<never>(() => undefined);
    },
    { timeoutMs: 30 },
  );
  const failed = expect(pending).rejects.toMatchObject({
    code: "unavailable",
    kind: "timeout",
  });
  await vi.advanceTimersByTimeAsync(30);
  await failed;
  expect(transport?.aborted).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});

it("keeps the deadline active after headers arrive and the JSON body stalls", async () => {
  vi.useFakeTimers();
  const response = new Response(null, { status: 200 });
  response.json = () => new Promise<never>(() => undefined);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));
  const pending = requestJson(
    "https://jimin-os.example/v1/home",
    {},
    { timeoutMs: 40 },
  );
  const failed = expect(pending).rejects.toMatchObject({ kind: "timeout" });
  await vi.advanceTimersByTimeAsync(40);
  await failed;
  expect(vi.getTimerCount()).toBe(0);
});
