/** Transport budgets do not imply mutation replay; only authentication can retry a 401. */
export class RequestFailure extends Error {
  readonly code = "unavailable";
  constructor(readonly kind: "timeout" | "network") {
    super(
      kind === "timeout"
        ? "The request timed out."
        : "The request could not finish.",
    );
  }
}

export type RequestBudget = { signal?: AbortSignal; timeoutMs?: number };

export async function requestJson(
  input: string | URL,
  init: RequestInit = {},
  budget: RequestBudget = {},
): Promise<{ response: Response; body: unknown }> {
  return withinDeadline(
    async (signal) => {
      let response: Response;
      try {
        response = await fetch(input, { ...init, signal });
      } catch (error) {
        if (signal.aborted) throw error;
        throw new RequestFailure("network");
      }
      const body: unknown = await response.json().catch(() => null);
      return { response, body };
    },
    { ...budget, signal: budget.signal ?? init.signal ?? undefined },
  );
}

/** Bounds headers, response body and native work, including adapters that ignore abort. */
export async function withinDeadline<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  { signal, timeoutMs = 15_000 }: RequestBudget = {},
): Promise<T> {
  if (signal?.aborted)
    throw new DOMException("Request cancelled.", "AbortError");
  const controller = new AbortController();
  let reject!: (error: unknown) => void;
  const cancelled = new Promise<never>((_, failed) => {
    reject = failed;
  });
  const cancel = () => {
    reject(new DOMException("Request cancelled.", "AbortError"));
    controller.abort();
  };
  signal?.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(() => {
    reject(new RequestFailure("timeout"));
    controller.abort();
  }, timeoutMs);
  try {
    return await Promise.race([operation(controller.signal), cancelled]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}
