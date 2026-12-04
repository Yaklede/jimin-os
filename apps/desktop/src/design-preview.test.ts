import { afterEach, describe, expect, it, vi } from "vitest";

import { installDesignPreview } from "./design-preview";
import {
  clearDeviceSession,
  readDeviceSession,
  readOrCreateInstallationId,
  saveDeviceSession,
} from "./device-session";
import type { ProjectInflowItem } from "./api/googleChat";
import type { Task } from "./api/planning";

function setupPreview(search = "") {
  const originalFetch = vi.fn();
  const location = { origin: "https://preview.example", search };
  vi.stubGlobal("window", { fetch: originalFetch, location });
  vi.stubGlobal("location", location);
  installDesignPreview();
  return originalFetch;
}

afterEach(() => vi.unstubAllGlobals());

describe("design preview API isolation", () => {
  it("issues distinct local sessions on startup and refresh without reading or overwriting the device session", async () => {
    const persisted = {
      tokens: {
        accessToken: crypto.randomUUID(),
        refreshToken: crypto.randomUUID(),
      },
    };
    const stored = {
      getItem: vi.fn(() => JSON.stringify(persisted)),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    };
    vi.stubGlobal("sessionStorage", stored);
    vi.stubGlobal("localStorage", stored);
    const originalFetch = setupPreview();
    const initial = await readDeviceSession();
    expect(initial).not.toEqual(persisted);
    const issue = async (path: string) => {
      const response = await window.fetch(path, { method: "POST" });
      expect(response.status).toBe(200);
      const { accessToken, refreshToken, syncCursor } = await response.json();
      expect(syncCursor).toBe("0");
      return { accessToken, refreshToken };
    };
    const opened = await issue("/server/v1/access/session");
    const renewed = await issue("/server/v1/auth/refresh");
    expect(initial).toBeDefined();
    const values = [
      ...Object.values(initial!.tokens),
      ...Object.values(opened),
      ...Object.values(renewed),
    ];
    expect(
      values.every((value) => typeof value === "string" && value.length > 0),
    ).toBe(true);
    expect(new Set(values).size).toBe(6);
    await saveDeviceSession({ tokens: renewed });
    expect((await readDeviceSession())?.tokens).toEqual(renewed);
    expect(await readOrCreateInstallationId()).toEqual(
      await readOrCreateInstallationId(),
    );
    await clearDeviceSession();
    expect(await readDeviceSession()).toBeUndefined();
    expect(stored.getItem).not.toHaveBeenCalled();
    expect(stored.setItem).not.toHaveBeenCalled();
    expect(stored.removeItem).not.toHaveBeenCalled();
    expect(originalFetch).not.toHaveBeenCalled();
  });

  it("keeps previous chat history separate from a new home draft and deletes only the requested conversation", async () => {
    const originalFetch = setupPreview();
    const before = await previewHome();
    const draft = await window.fetch("/server/v1/conversations", {
      method: "POST",
      body: JSON.stringify({
        clientConversationId: "preview-blank-draft",
        title: null,
        surface: "home",
        preservePreviousHome: true,
      }),
    });
    expect(draft.status).toBe(201);
    const active = () =>
      window
        .fetch("/server/v1/conversations")
        .then((response) => response.json());
    expect((await active()).items).toEqual([
      expect.objectContaining({ id: "preview-home", surface: "chat" }),
      expect.objectContaining({ id: "preview-history-0", surface: "chat" }),
      expect.objectContaining({ id: "preview-history-1", surface: "chat" }),
      expect.objectContaining({
        id: "preview-blank-draft",
        surface: "home",
        lastMessageAt: null,
      }),
    ]);
    const messages = (id: string) =>
      window.fetch(`/server/v1/conversations/${id}/messages`);
    expect(
      (await (await messages("preview-home")).json()).items.length,
    ).toBeGreaterThan(0);
    expect(
      (await (await messages("preview-blank-draft")).json()).items,
    ).toEqual([]);
    expect(
      (
        await window.fetch("/server/v1/conversations/preview-home", {
          method: "DELETE",
        })
      ).status,
    ).toBe(204);
    expect((await messages("preview-home")).status).toBe(404);
    expect(
      (await active()).items.map((item: { id: string }) => item.id),
    ).toEqual([
      "preview-history-0",
      "preview-history-1",
      "preview-blank-draft",
    ]);
    expect((await previewHome()).tasks).toEqual(before.tasks);
    expect(originalFetch).not.toHaveBeenCalled();
  });

  it("archives the prior request and opens an empty conversation without a server", async () => {
    const originalFetch = setupPreview();
    expect(
      (
        await window.fetch("/server/v1/conversations/preview-home/archive", {
          method: "POST",
        })
      ).status,
    ).toBe(204);
    const created = await window.fetch("/server/v1/conversations", {
      method: "POST",
      body: JSON.stringify({
        clientConversationId: "preview-new-home",
        title: null,
        surface: "home",
      }),
    });
    expect(await created.json()).toMatchObject({
      id: "preview-new-home",
      status: "active",
      lastMessageAt: null,
    });
    const active = await window
      .fetch("/server/v1/conversations")
      .then((response) => response.json());
    expect(active.items.map((item: { id: string }) => item.id)).toEqual([
      "preview-history-0",
      "preview-history-1",
      "preview-new-home",
    ]);
    expect(
      await window
        .fetch("/server/v1/conversations/preview-new-home/messages")
        .then((response) => response.json()),
    ).toEqual({ items: [], nextCursor: null });
    expect(
      (
        await window.fetch(
          "/server/v1/conversations/preview-new-home/jobs/latest",
        )
      ).status,
    ).toBe(204);
    expect(originalFetch).not.toHaveBeenCalled();
  });
  it("keeps reviewed conversations pending and stores exclusion reasons without external replies", async () => {
    const originalFetch = setupPreview();
    const candidate = (await previewHome()).inflow[0];
    expect(
      (
        await decideCandidate(candidate, {
          decision: "mark_seen",
        })
      ).status,
    ).toBe(200);
    const reviewed = (await previewHome()).inflow.find(
      (item) => item.id === candidate.id,
    );
    expect(reviewed).toMatchObject({ status: "pending", reviewed: true });
    expect(
      (
        await decideCandidate(reviewed!, {
          decision: "dismiss",
          reason: "이미 처리한 예시 요청",
          replyToSource: true,
        })
      ).status,
    ).toBe(200);
    const history = await window
      .fetch("/server/v1/projects/preview-project/inflow?status=all")
      .then((response) => response.json());
    expect(
      history.items.find((item: ProjectInflowItem) => item.id === candidate.id),
    ).toMatchObject({
      status: "dismissed",
      dismissalReason: "이미 처리한 예시 요청",
    });
    expect(originalFetch).not.toHaveBeenCalled();
  });
  it("removes a dismissed candidate from review while retaining its history and original text", async () => {
    const originalFetch = setupPreview();
    const before = await previewHome();
    const candidate = before.inflow[0];
    const response = await decideCandidate(candidate, { decision: "dismiss" });

    expect(response.status).toBe(200);
    const after = await previewHome();
    expect(after.inflow).toHaveLength(25);
    expect(after.tasks).toEqual(before.tasks);
    const history = await window
      .fetch("/server/v1/projects/preview-project/inflow?status=all")
      .then((response) => response.json());
    expect(
      history.items.find((item: ProjectInflowItem) => item.id === candidate.id),
    ).toMatchObject({
      status: "dismissed",
      contentText: candidate.contentText,
      promotedTaskId: null,
    });
    expect(originalFetch).not.toHaveBeenCalled();
  });

  it("registers a candidate only on submission with the chosen task fields", async () => {
    const originalFetch = setupPreview();
    const before = await previewHome();
    const candidate = before.inflow[0];
    const response = await decideCandidate(candidate, {
      decision: "promote",
      title: "담당자가 확인한 할 일",
      notes: "사용자가 정한 완료 조건",
      assigneeName: "송천안",
      priority: 3,
      dueAt: "2026-10-08T09:00:00.000Z",
      withoutDeadline: false,
    });

    expect(response.status).toBe(200);
    const promoted = await response.json();
    const after = await previewHome();
    expect(after.inflow).toHaveLength(25);
    expect(after.tasks).toHaveLength(before.tasks.length + 1);
    expect(
      after.tasks.find(
        (task: { id: string }) => task.id === promoted.promotedTaskId,
      ),
    ).toMatchObject({
      title: "담당자가 확인한 할 일",
      notes: "사용자가 정한 완료 조건",
      assigneeName: "송천안",
      priority: 3,
      dueAt: "2026-10-08T09:00:00.000Z",
      status: "open",
      projectId: candidate.projectId,
    });
    const duplicate = await decideCandidate(candidate, {
      decision: "promote",
      title: "중복 등록",
      notes: "",
      priority: 1,
      dueAt: null,
      withoutDeadline: true,
    });
    expect(duplicate.status).toBe(409);
    expect((await previewHome()).tasks).toHaveLength(before.tasks.length + 1);
    expect(originalFetch).not.toHaveBeenCalled();
  });

  it("requires either a valid deadline or the explicit no-deadline choice", async () => {
    setupPreview();
    const before = await previewHome();
    const candidate = before.inflow[0];
    const fields = {
      decision: "promote",
      title: "새 할 일",
      notes: "",
      priority: 1,
      dueAt: null,
      withoutDeadline: false,
    };
    expect((await decideCandidate(candidate, fields)).status).toBe(400);
    expect((await previewHome()).inflow).toHaveLength(26);
    expect((await previewHome()).tasks).toEqual(before.tasks);
    expect(
      (await decideCandidate(candidate, { ...fields, withoutDeadline: true }))
        .status,
    ).toBe(200);
    expect((await previewHome()).tasks.at(-1)).toMatchObject({
      title: "새 할 일",
      dueAt: null,
    });
  });

  it("rejects changed analysis and invalid assignees without changing review or tasks", async () => {
    setupPreview();
    const before = await previewHome();
    const candidate = before.inflow[0];
    const fields = {
      decision: "promote",
      title: "새 할 일",
      notes: "",
      priority: 1,
      dueAt: null,
      withoutDeadline: true,
    };
    expect(
      (
        await decideCandidate(candidate, {
          ...fields,
          assigneeName: "없는 담당자",
        })
      ).status,
    ).toBe(400);
    const changed = await window.fetch(
      `/server/v1/projects/${candidate.projectId}/inflow/${candidate.id}/decision`,
      {
        method: "POST",
        body: JSON.stringify({
          ...fields,
          expectedVersion: candidate.version,
          conversationId: candidate.conversationId,
          representativeItemId: candidate.representativeItemId,
          expectedSourceRevision: 2,
          expectedAnalyzedRevision: 1,
        }),
      },
    );
    expect(changed.status).toBe(409);
    expect((await previewHome()).tasks).toEqual(before.tasks);
    expect((await previewHome()).inflow).toHaveLength(26);
  });

  it("loads example tasks without reaching a server", async () => {
    const originalFetch = setupPreview();
    const response = await window.fetch("/server/v1/tasks");
    const result = await response.json();
    expect(result.items).toHaveLength(10);
    expect(result.items[0].id).toBe("preview-task-0");
    expect(originalFetch).not.toHaveBeenCalled();
  });

  it("uses keyboard-review tasks and a meeting without contacting a server", async () => {
    const originalFetch = setupPreview("?review=keyboard");
    const tasks = await (await window.fetch("/server/v1/tasks")).json();
    const meetings = await (await window.fetch("/server/v1/meetings")).json();
    expect(tasks.items[0].title).toBe("거래 취소 사유 표기 개선");
    expect(meetings.items[0]).toMatchObject({
      title: "운영 주간 점검",
      status: "review_ready",
    });
    expect(meetings.items[0]).not.toHaveProperty("transcript");
    expect(originalFetch).not.toHaveBeenCalled();
  });

  it("shows synthetic dated reports without importing private conversations", async () => {
    const originalFetch = setupPreview();
    const response = await window.fetch("/server/v1/home");
    const result = await response.json();
    expect(result.inflow).toHaveLength(26);
    expect(
      new Set(
        result.inflow.map((item: { receivedAt: string }) =>
          new Date(item.receivedAt).toDateString(),
        ),
      ).size,
    ).toBe(7);
    expect(
      result.inflow.every(
        (item: { contentText: string; referenceLinks: string[] }) =>
          item.contentText.startsWith("예시 업무 요청") &&
          item.referenceLinks.length === 0,
      ),
    ).toBe(true);
    expect(originalFetch).not.toHaveBeenCalled();
  });

  it("blocks unsupported actions without sending them to a real server", async () => {
    const originalFetch = setupPreview();
    const response = await window.fetch(
      "https://os.jimin.ai.kr/v1/google-calendar/authorization",
      { method: "POST" },
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "design_preview_only" });
    expect(originalFetch).not.toHaveBeenCalled();
  });

  it("never forwards foreign requests, server routes, or credentialed requests but still loads local assets", async () => {
    const originalFetch = setupPreview();
    originalFetch.mockResolvedValue(new Response("asset"));
    const local = location.origin;
    const credential = (await readDeviceSession())!.tokens.accessToken;
    for (const request of [
      new Request("https://external.invalid/some-file"),
      new Request(`${local}/server/nonstandard-route`),
      new Request(`${local}/some-file`, {
        headers: { Authorization: `Bearer ${credential}` },
      }),
      new Request(`${local}/some-file`, { method: "POST" }),
      new Request(`${local}/server/v1/unknown-action`, { method: "POST" }),
    ]) {
      expect((await window.fetch(request)).status).toBe(400);
    }
    expect(originalFetch).not.toHaveBeenCalled();
    expect(await (await window.fetch("/assets/app.svg")).text()).toBe("asset");
    expect(originalFetch).toHaveBeenCalledTimes(1);
  });

  it("keeps completion changes inside the temporary example data", async () => {
    const originalFetch = setupPreview();
    await window.fetch("/server/v1/tasks/preview-task-0/complete", {
      method: "POST",
    });
    const response = await window.fetch("/server/v1/tasks?status=all");
    const result = await response.json();
    expect(result.items[0].status).toBe("completed");
    expect(originalFetch).not.toHaveBeenCalled();
  });
});

async function previewHome() {
  return window
    .fetch("/server/v1/home")
    .then((response) => response.json()) as Promise<{
    inflow: ProjectInflowItem[];
    tasks: Task[];
  }>;
}

function decideCandidate(
  item: ProjectInflowItem,
  fields: Record<string, unknown>,
) {
  return window.fetch(
    `/server/v1/projects/${item.projectId}/inflow/${item.id}/decision`,
    {
      method: "POST",
      body: JSON.stringify({
        ...fields,
        expectedVersion: item.version,
        conversationId: item.conversationId,
        representativeItemId: item.representativeItemId,
        expectedSourceRevision: item.sourceRevision,
        expectedAnalyzedRevision: item.analyzedRevision,
      }),
    },
  );
}
