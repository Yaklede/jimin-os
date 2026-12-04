import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assignmentStillPending,
  fetchAssignmentReceipt,
  type AssignmentReceiptData,
} from "./assignmentReceipt";

const receipt: AssignmentReceiptData = {
  registration: "promoted",
  version: 3,
  taskId: "task",
  taskTitle: "검수할 일",
  reaction: "done",
  reply: "failed",
  deliveries: [
    { id: "chat", kind: "webhook", status: "delivered" },
    { id: "itsm", kind: "itsm", status: "failed" },
  ],
};
const item = { projectId: "project", id: "message" };

afterEach(() => vi.unstubAllGlobals());

describe("assignment receipt", () => {
  it("reads the exact item and preserves independent outcomes", async () => {
    const request = vi.fn().mockResolvedValue(Response.json(receipt));
    vi.stubGlobal("fetch", request);
    const signal = new AbortController().signal;
    expect(
      await fetchAssignmentReceipt(
        "https://app.example/",
        "test",
        item,
        signal,
      ),
    ).toEqual(receipt);
    expect(request).toHaveBeenCalledWith(
      "https://app.example/v1/projects/project/inflow/message/receipt",
      expect.objectContaining({ signal }),
    );
    expect(assignmentStillPending(receipt)).toBe(false);
    expect(assignmentStillPending({ ...receipt, reply: "pending" })).toBe(true);
    expect(
      assignmentStillPending({
        ...receipt,
        deliveries: [{ id: "itsm", kind: "itsm", status: "retry_wait" }],
      }),
    ).toBe(true);
  });

  it("does not treat a partial or unsupported response as a successful read", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          Response.json({ ...receipt, deliveries: undefined }),
        ),
    );
    await expect(
      fetchAssignmentReceipt("https://app.example", "test", item),
    ).rejects.toMatchObject({ code: "unavailable" });
  });
});
