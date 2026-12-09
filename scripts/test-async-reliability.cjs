// Real React/request adapters with synthetic transport faults. Never use a live API.
const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = new URL(process.env.JIMIN_PREVIEW_URL || "http://127.0.0.1:1459/");
if (
  base.protocol !== "http:" ||
  !["127.0.0.1", "localhost"].includes(base.hostname)
) {
  throw new Error("An isolated loopback design-preview server is required.");
}

async function faults(page) {
  await page.evaluate(() => {
    const preview = window.fetch;
    window.asyncFaults = {};
    window.fetch = async (input, init) => {
      const url = new URL(
        typeof input === "string" ? input : input.url || input.href,
        location.href,
      );
      const path = url.pathname;
      const state = window.asyncFaults;
      if (state.calendarRace && path.endsWith("/v1/sync/changes")) {
        const after = url.searchParams.get("after") || "0";
        if (state.holdSync) {
          state.holdSync = false;
          state.syncWaiting = true;
          await new Promise((resolve) => {
            state.releaseSync = resolve;
          });
          const next = String(BigInt(after) + 1n);
          return Response.json({
            items: [
              {
                sequence: next,
                entityType: "task",
                entityId: "synthetic-change",
                operation: "upsert",
                entityVersion: 1,
                changedAt: new Date().toISOString(),
              },
            ],
            nextCursor: next,
            currentCursor: next,
            hasMore: false,
          });
        }
        return Response.json({
          items: [],
          nextCursor: after,
          currentCursor: after,
          hasMore: false,
        });
      }
      if (state.calendarRace && path.endsWith("/v1/schedule-entries")) {
        state.ranges.push(url.searchParams.get("from"));
      }
      if (
        (state.home && path.endsWith("/v1/home")) ||
        (state.brief && path.endsWith("/briefs/work/refresh")) ||
        (state.weekly && /\/reports\/weekly(?:\/history)?$/.test(path))
      ) {
        return new Promise(() => {}); // Intentionally ignore AbortSignal, like a stalled native adapter.
      }
      const response = await preview(input, init);
      if (state.partial && path.endsWith("/v1/home")) {
        const body = await response.json();
        return Response.json({
          ...body,
          unavailableSections: ["recommendations"],
        });
      }
      if (
        state.projects &&
        path.endsWith("/v1/projects") &&
        (!init?.method || init.method === "GET")
      ) {
        const body = await response.json();
        body.items.push({
          ...body.items[0],
          id: "preview-second-project",
          title: "지연 검증 프로젝트",
        });
        return Response.json(body);
      }
      if (
        state.projects &&
        path.endsWith("/v1/tasks") &&
        url.searchParams.has("projectId")
      ) {
        const body = await response.json();
        const second =
          url.searchParams.get("projectId") === "preview-second-project";
        if (body.items[0]) state.taskTemplate = body.items[0];
        const item = {
          status: "open",
          priority: 1,
          notes: null,
          dueAt: null,
          completedAt: null,
          version: 1,
          ...(body.items[0] || state.taskTemplate),
          id: second ? "latest-task" : "old-task",
          projectId: url.searchParams.get("projectId"),
          title: second ? "최신 프로젝트 일감" : "이전 프로젝트 일감",
        };
        if (!second && !state.released) {
          state.waiting = true;
          await new Promise((resolve) => {
            state.release = resolve;
          });
        }
        return Response.json({ ...body, items: [item] });
      }
      return response;
    };
  });
}

async function verifyCalendar(page, width) {
  await faults(page);
  await page.getByRole("button", { name: "일정", exact: true }).first().click();
  await page
    .getByRole("button", { name: "다음 기간 보기", exact: true })
    .waitFor();
  await page.waitForFunction(
    () => !document.querySelector('[aria-label="다음 기간 보기"]').disabled,
  );
  await page.evaluate(() => {
    Object.assign(window.asyncFaults, {
      calendarRace: true,
      holdSync: true,
      ranges: [],
    });
    window.dispatchEvent(new Event("focus"));
  });
  await page.waitForFunction(() => window.asyncFaults.syncWaiting);
  await page
    .getByRole("button", { name: "다음 기간 보기", exact: true })
    .click();
  await page.waitForFunction(
    () =>
      window.asyncFaults.ranges.length > 0 &&
      !document.querySelector('[aria-label="다음 기간 보기"]').disabled,
  );
  const expected = await page.evaluate(() => window.asyncFaults.ranges.at(-1));
  await page.evaluate(() => {
    window.asyncFaults.ranges = [];
    window.asyncFaults.releaseSync();
  });
  await page.waitForFunction(() => window.asyncFaults.ranges.length > 0);
  await page.waitForTimeout(200);
  assert(
    (await page.evaluate(() => window.asyncFaults.ranges)).every(
      (value) => value === expected,
    ),
    "late sync refresh uses the currently selected month, not a captured old month",
  );
  console.log("PASS", `late-sync-keeps-selected-calendar-range-${width}`);
}

async function verify(page, width) {
  const refresh = page
    .getByRole("button", { name: "새로고침", exact: true })
    .first();
  const reload = async () => {
    if (width < 600) {
      await page.locator('summary[aria-label="더보기"]').tap();
      await refresh.tap();
    } else await refresh.press("Enter");
  };
  await faults(page);
  await page.evaluate(() => {
    window.asyncFaults.brief = true;
    window.asyncFaults.partial = true;
  });
  await reload();
  await page
    .getByRole("status")
    .filter({ hasText: "표시된 업무는 계속 처리할 수 있어요" })
    .waitFor();
  await page.waitForFunction(
    () => !document.querySelector(".os-topbar__refresh")?.disabled,
  );
  console.log("PASS", `home-independent-brief-and-partial-status-${width}`);

  const count = await page.locator(".home-inflow-review__queue-item").count();
  assert(count > 0, "the successful request data is available");
  await page.clock.install();
  await page.evaluate(() => {
    window.asyncFaults.home = true;
    window.asyncFaults.partial = false;
  });
  await reload();
  await page.clock.fastForward(17_000);
  await page
    .getByRole("alert")
    .filter({ hasText: "오늘 정보를 불러오지 못했어요" })
    .waitFor();
  assert.equal(
    await page.locator(".home-inflow-review__queue-item").count(),
    count,
  );
  assert(
    await page.locator(".os-topbar__refresh").isEnabled(),
    "timeout releases the retry control",
  );
  await page.evaluate(() => {
    window.asyncFaults.home = false;
    window.asyncFaults.brief = false;
  });
  await reload();
  await page
    .getByRole("alert")
    .filter({ hasText: "오늘 정보를 불러오지 못했어요" })
    .waitFor({ state: "hidden" });
  console.log("PASS", `home-timeout-retains-data-and-recovers-${width}`);

  await page.evaluate(() => {
    window.asyncFaults.weekly = true;
    window.asyncFaults.projects = true;
  });
  await page
    .getByRole("button", { name: "프로젝트", exact: true })
    .first()
    .click();
  const firstProject = page
    .getByRole("button", { name: /예시 프로젝트/ })
    .first();
  await firstProject.waitFor();
  await firstProject.click();
  await page.waitForFunction(() => window.asyncFaults.waiting);
  console.log("PASS", `project-directory-does-not-wait-for-report-${width}`);
  await page
    .getByRole("button", { name: "프로젝트 목록으로", exact: true })
    .click();
  await page
    .getByRole("button", { name: /지연 검증 프로젝트/ })
    .first()
    .click();
  await page.getByText("최신 프로젝트 일감", { exact: true }).first().waitFor();
  await page.evaluate(() => {
    window.asyncFaults.released = true;
    window.asyncFaults.release();
  });
  await page.waitForTimeout(100);
  assert.equal(
    await page.getByText("이전 프로젝트 일감", { exact: true }).count(),
    0,
  );
  assert(
    await page
      .getByText("최신 프로젝트 일감", { exact: true })
      .first()
      .isVisible(),
  );
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  );
  console.log(
    "PASS",
    `late-project-response-cannot-replace-current-project-${width}`,
  );
}

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
  });
  try {
    for (const width of [1280, 390]) {
      for (const scenario of [verifyCalendar, verify]) {
        const context = await browser.newContext({
          viewport: { width, height: 844 },
          isMobile: width < 600,
          hasTouch: width < 600,
          reducedMotion: "reduce",
        });
        try {
          const page = await context.newPage();
          page.setDefaultTimeout(5_000);
          const errors = [];
          page.on("pageerror", (error) => errors.push(error.message));
          await page.route("**/*", (route) => {
            const url = new URL(route.request().url());
            return url.origin === base.origin &&
              !url.pathname.startsWith("/server/")
              ? route.continue()
              : route.abort();
          });
          await page.addInitScript(() =>
            localStorage.setItem("jimin-os.home-appearance.v2", "classic"),
          );
          const target = new URL(base);
          target.searchParams.set("review", "receipt");
          await page.goto(target.href);
          await page
            .locator(".home-inflow-review__queue-item")
            .first()
            .waitFor();
          await scenario(page, width);
          assert.deepEqual(errors, []);
        } finally {
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
