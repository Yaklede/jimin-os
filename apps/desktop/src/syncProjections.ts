import { withinDeadline } from "./api/request";

/** A failed read must not prevent unrelated read models from catching up. */
export async function applySyncProjections(
  projections: Record<string, (signal: AbortSignal) => Promise<unknown>>,
  signal?: AbortSignal,
): Promise<void> {
  const results = await Promise.allSettled(
    Object.entries(projections).map(async ([name, project]) => {
      try {
        await withinDeadline(project, { signal, timeoutMs: 20_000 });
      } catch {
        // Keep diagnostics free of provider payloads or credentials.
        throw new Error(`Sync projection unavailable: ${name}`);
      }
    }),
  );
  signal?.throwIfAborted();
  const failures = results.flatMap((result) =>
    result.status === "rejected" ? [result.reason] : [],
  );
  if (failures.length)
    throw new AggregateError(failures, "Sync page remains unapplied.");
}
