// Headless UI tests against a local VITE_DESIGN_PREVIEW=1 server. No real API calls.
const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");

const url = new URL(process.env.JIMIN_PREVIEW_URL || "http://127.0.0.1:1447/");
if (
  url.protocol !== "http:" ||
  !["127.0.0.1", "localhost"].includes(url.hostname)
)
  throw new Error("Use a loopback design preview server.");
url.searchParams.set("review", "receipt");
const tests = new Map();
const test = (name, verify, query = {}, browserOptions = {}) =>
  tests.set(name, { verify, query, browserOptions });
const button = (page, name) =>
  page.getByRole("button", { name, exact: typeof name === "string" }).first();

for (const width of [1280,390]) {
  test("deadline-check-in-"+width, async page => {
    // The desk opens the tasks from its 요청함 / 할 일 switch; the phone from its 오늘 할 일 button.
    const deskTasks=page.getByRole("group",{name:"업무 보기"}).getByRole("button",{name:/^할 일/});
    await (width>390 ? deskTasks : page.getByRole("button",{name:/오늘 할 일/}).first()).click();
    const row=page.locator(".mobile-task-row__open:visible").filter({hasText:"진행 확인 초안"});
    await row.waitFor(); assert.equal(await row.count(),1);
    const narrow=page.getByRole("button",{name:"진행 확인 1건만 보기"});
    await narrow.click(); assert.equal(await page.locator(".mobile-task-row__open:visible").count(),1);
    await narrow.click(); assert(await page.locator(".mobile-task-row__open:visible").count()>1);
    await page.evaluate(() => {
      const original=window.fetch; window.checkInSent=[]; window.checkInPaused=false;
      window.fetch=(url,opts)=>{
        if (window.checkInPaused && String(url).endsWith("/deadline-followups")) return Promise.resolve(new Response(JSON.stringify({items:[]}),{status:200}));
        if(String(url).endsWith("/deadline-followup") && opts?.method==="POST") {
          window.checkInSent.push(JSON.parse(opts.body));
          if(window.checkInSent.length===1) return Promise.resolve(new Response("{}",{status:503}));
        }
        return original(url,opts);
      };
    });
    if(width===1280) await row.press("Enter"); else await row.tap();
    const form=page.getByRole("form",{name:"진행 확인 초안"});
    const edit=form.getByLabel("보낼 내용"), submit=form.getByRole("button",{name:"배정 대화에 보내기"});
    await edit.waitFor();
    assert((await edit.inputValue()).includes("정산 누락 건 확인"));
    assert.equal(await page.evaluate(()=>window.checkInSent.length),0);
    await form.scrollIntoViewIfNeeded();
    if(process.env.JIMIN_TEST_SCREENSHOT_DIR) await page.screenshot({path:`${process.env.JIMIN_TEST_SCREENSHOT_DIR}/deadline-draft-${width}.png`});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await edit.fill(""); assert(await submit.isDisabled());
    await edit.fill("수정한 문구로 진행 상황을 확인해 주세요.");
    await page.evaluate(()=>{window.checkInPaused=true; document.dispatchEvent(new Event("visibilitychange"));});
    await form.getByText(/이 초안은 보내지 않아요/).waitFor(); assert(await submit.isDisabled());
    assert.equal(await edit.inputValue(),"수정한 문구로 진행 상황을 확인해 주세요.");
    await page.evaluate(()=>{window.checkInPaused=false; document.dispatchEvent(new Event("visibilitychange"));});
    await form.getByText(/아직 완료 보고가 없어요/).waitFor();
    await submit.press("Enter"); await form.getByRole("alert").waitFor();
    assert.equal(await edit.inputValue(),"수정한 문구로 진행 상황을 확인해 주세요.");
    if(width===1280) await submit.press("Enter"); else await submit.tap();
    await page.getByText("배정 대화에 전송을 요청했어요.",{exact:true}).waitFor();
    assert.equal(await row.count(),0);
    assert.equal(await page.evaluate(()=>window.checkInSent[1].message),"수정한 문구로 진행 상황을 확인해 주세요.");
  },{review:"followup","preview-home":"assistant","home-urgency":"ordinary"},{viewport:{width,height:844},hasTouch:width<500,isMobile:width<500,reducedMotion:"reduce"});
}

for (const width of [1280, 390, 320]) {
  test("request-studio-" + width, async page => {
    const capture = async name => {
      if (process.env.JIMIN_TEST_SCREENSHOT_DIR) await page.screenshot({
        path: `${process.env.JIMIN_TEST_SCREENSHOT_DIR}/studio-${width}-${name}.png`,
      });
    };
    const assertFit = async () => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("console", m => { if(m.type() === "error" && /same key|validateDOMNesting/i.test(m.text())) errors.push(m.text()); });
    if (width === 320) {
      await page.evaluate(() => sessionStorage.setItem("home-inflow-view-new", "calendar"));
      await page.reload();
    }
    const firstTitle = page.locator(".home-inflow-review__queue-title:visible").first();
    const command = page.getByRole("textbox", {name:"새 대화 입력"});
    await command.waitFor();
    assert(await command.isVisible());
    assert(await command.evaluate(el => el !== document.activeElement));
    if (width < 560) {
      assert(!(await firstTitle.isVisible()));
      await command.tap();
      await command.press("Escape");
      assert(await page.locator("#mobile-assistant-new").evaluate(el => el === document.activeElement));
      await page.locator("#mobile-assistant-new").tap();
      const list = page.getByRole("button", {name:"전체 목록 보기",exact:true});
      await list.or(firstTitle).first().waitFor();
      if (await list.isVisible()) await list.tap();
    } else {
      // The AI home is the request list, with the first request already open beside it.
      await firstTitle.waitFor();
      const decide = page.locator(".home-inflow-review__detail:visible .assignment-decision__actions button").first();
      const decideBounds = await decide.boundingBox();
      assert(decideBounds && decideBounds.y + decideBounds.height <= (await page.viewportSize()).height, "the open request's main action is on screen before any interaction");
      assert(await command.evaluate(el => el !== document.activeElement));
    }
    await firstTitle.waitFor();
    const nav = page.getByRole("group", {name:width < 560 ? "비서 바로가기" : "홈에서 할 작업"});
    const boundsByAction = await Promise.all([
      ...(width < 560 ? [nav.getByRole("button",{name:/^새 요청/})] : []), nav.getByRole("button",{name:"예약 업무"}), nav.locator("summary"),
    ].map(control => control.boundingBox()));
    if (width < 560) {
      // Phone: the destinations sit in a grid, every one on screen and 44px tall, "더 보기" spelled out.
      assert(boundsByAction.every(rect => rect && rect.height >= 44 && rect.x >= 0 && rect.x + rect.width <= width), "work actions are all on screen");
      assert(await nav.locator("summary").getByText("더 보기").isVisible());
    } else assert(boundsByAction.every(rect => rect && Math.abs(rect.y + rect.height/2 - boundsByAction[0].y - boundsByAction[0].height/2) < 4), "work actions share one row");
    const bounds = await firstTitle.boundingBox();
    assert(bounds && bounds.y >= 0 && bounds.y + bounds.height <= (await page.viewportSize()).height, "first request is on screen before any interaction");
    const homeAddress = page.url();
    assert.equal(await page.locator(".home-work-brief").count(),0);
    await assertFit(); await capture("home");
    await page.evaluate(() => {
      const mock = window.fetch;
      window.studioCalls = [];
      window.fetch = (url,opts) => { if(opts?.method === "POST") window.studioCalls.push(String(url)); return mock(url,opts); };
    });
    if (width === 1280) {
      const binding = await page.locator(".os-command-launcher").getAttribute("aria-keyshortcuts");
      await page.keyboard.press(binding);
      assert(await command.evaluate(el => el === document.activeElement));
      await command.press("Escape");
      // On the desk Escape returns to the request that is open beside the list.
      assert(await page.locator(".home-inflow-review__queue-item[aria-pressed=true]:visible").evaluate(el => el === document.activeElement));
      assert(await command.isVisible());
    } else assert(await command.isVisible(),"inline work keeps the original input");
    const originalRow = page.locator(".home-inflow-review__queue-item:visible").first();
    await originalRow.press("Enter");
    if (width < 560) {
      await page.getByRole("button",{name:"요청 목록으로",exact:true}).press("Enter");
      assert(await originalRow.evaluate(el => el === document.activeElement));
    } else assert.equal(await page.getByRole("button",{name:"요청 목록으로",exact:true}).count(),0,"beside its list a request needs no way back");
    await firstTitle.click();
    assert.equal(page.url(), homeAddress);
    const detail = page.locator(".home-inflow-review__detail:visible");
    await detail.getByRole("button",{name:"이 건에 질문"}).press("Enter");
    const input = detail.getByRole("textbox",{name:"이 요청에 질문"});
    await input.fill("이 담당자를 제안한 근거는?");
    await input.press("Enter");
    await detail.locator(".request-question__busy").waitFor();
    if(width === 320) assert.equal(await detail.locator(".request-question__busy canvas").count(),0);
    await detail.locator(".request-question__turn").waitFor();
    assert.equal(await page.evaluate(() => window.studioCalls.filter(v=>v.endsWith("/decision")).length),0);
    await detail.getByRole("button",{name:"배정안 수정"}).click();
    await detail.getByRole("combobox",{name:"담당자",exact:true}).selectOption({index:1});
    await detail.getByRole("switch",{name:"기한 없이 등록"}).check();
    await detail.getByRole("button",{name:"수정 마치기"}).click();
    assert.equal(await detail.getByRole("combobox",{name:"담당자",exact:true}).count(),0);
    assert.equal(await detail.getByRole("button",{name:"이 건에 질문"}).count(),1);
    await detail.locator(".project-inflow-item__summary").scrollIntoViewIfNeeded();
    await assertFit(); await capture("review");
    await detail.getByRole("button",{name:"승인하고 배정하기"}).press("Enter");
    const steps = page.locator(".request-execution:visible");
    await steps.getByText("등록 중",{exact:true}).waitFor();
    await steps.getByText("등록 완료",{exact:true}).waitFor();
    await steps.getByText("전송 실패 · 재시도 가능",{exact:true}).waitFor({timeout:10000});
    await steps.scrollIntoViewIfNeeded(); await assertFit(); await capture("recovery");
    await steps.getByRole("button",{name:"전송 다시 시도"}).click();
    await steps.getByText("전송 완료",{exact:true}).waitFor({timeout:10000});
    const calls = await page.evaluate(() => window.studioCalls);
    assert.equal(calls.filter(v => v.endsWith("/decision")).length,1);
    assert.equal(calls.filter(v => v.endsWith("/retry")).length,1);
    assert.deepEqual(errors,[]);
  }, {"preview-home":"assistant","home-urgency":"ordinary",scenario:"chat-failure"}, {
    viewport:{width,height:width===1280?850:844},hasTouch:width<500,isMobile:width<500,
    reducedMotion:width===320?"reduce":"no-preference",
  });
}

for (const width of [1280, 390]) {
  test("inline-home-fresh-chat-" + width, async page => {
    const input = page.getByRole("textbox", {name:"새 대화 입력"});
    const first = width < 500 ? page.locator("#mobile-assistant-new") : page.locator(".home-inflow-review__queue-item").first();
    await first.waitFor();
    assert(await input.isVisible() && await input.evaluate(el => el !== document.activeElement));
    const shortcut = await page.locator(".os-command-launcher").getAttribute("aria-keyshortcuts");
    if (width === 1280) {
      const ask = {code:"KeyJ", alt:true, shift:false};
      await page.evaluate(ask => localStorage.setItem("jimin-os.keyboard-shortcuts.v1", JSON.stringify({ask,calendar:{code:"Digit1",alt:true,shift:false},scheduled:{code:"Digit2",alt:true,shift:false}})), ask);
      await page.reload(); await first.waitFor();
      await page.keyboard.press(shortcut);
      assert(await input.evaluate(el => el !== document.activeElement));
      await page.keyboard.press(await page.locator(".os-command-launcher").getAttribute("aria-keyshortcuts"));
    } else await input.tap();
    assert(await input.evaluate(el => el === document.activeElement));
    await page.evaluate(() => {
      const original = window.fetch;
      window.homeAttempts = [];
      window.fetch = (url, init) => {
        if (init?.method === "POST") window.homeAttempts.push(new URL(url?.url ?? url, location.href).pathname);
        return original(url, init);
      };
    });
    for (const text of ["미확인 업무를 알려줘", "오늘 마감할 일을 알려줘"]) {
      await input.fill(text);
      const confirmedWithoutSubmission = await input.evaluate(el => !el.dispatchEvent(new KeyboardEvent("keydown", {key:"Enter", code:"Enter", isComposing:true, cancelable:true, bubbles:true})));
      assert(confirmedWithoutSubmission);
      assert(await first.isVisible());
      await input.press("Enter");
      // The AI home answers in place on both: the phone folds its report, the desk closes the conversation.
      const back = page.getByRole("button",{name:width < 500 ? "닫기" : "대화 닫고 브리핑 보기", exact:true});
      await back.waitFor();
      await page.getByText(text,{exact:true}).filter({visible:true}).first().waitFor();
      await back.click();
      await first.waitFor();
      assert.equal(await input.inputValue(), "");
      assert(await input.evaluate(el => el !== document.activeElement));
    }
    const calls = await page.evaluate(() => window.homeAttempts);
    assert.equal(calls.filter(p => p.endsWith("/conversations")).length, 2);
    const turns = calls.filter(p => p.endsWith("/turns"));
    assert.equal(turns.length, 2); assert.equal(new Set(turns).size, 2);
    assert.equal(calls.filter(p => p.endsWith("/decision") || p.endsWith("/review-question")).length, 0);
  }, {"preview-home":"assistant","home-urgency":"ordinary"}, {viewport:{width,height:844}, isMobile:width<500, hasTouch:width<500});
}

// On the desk AI home a question is answered in place: the question and a typing bubble show at once,
// the home never blanks into a loading page, and the answer is written into the same bubble.
test("desk-question-is-answered-in-place", async page => {
  await page.locator(".home-inflow-review__queue-item").first().waitFor();
  await page.waitForTimeout(600);
  const input = page.locator("#home-assistant-command");
  await input.fill("오늘 일정 요약해줘"); await input.press("Enter");
  const chat = page.locator(".assistant-desk__chat");
  await chat.locator(".assistant-message__content").getByText("오늘 일정 요약해줘", { exact: true }).waitFor();
  assert.equal(await page.locator(".workspace-route-fallback").count(), 0, "the home does not blank while the answer loads");
  await chat.locator(".assistant-message[data-role=assistant]").last().getByText("요청을 정리했어요").waitFor({ timeout: 8000 });
  assert.equal(await chat.locator("[data-pending]").count(), 0);
  assert.equal(new URL(page.url()).pathname, "/");
  await page.getByRole("button", { name: "대화 닫고 브리핑 보기" }).click();
  await page.locator(".home-inflow-review__queue-item").first().waitFor();
}, { "home-choice": "none" }, { viewport: { width: 1280, height: 800 } });

// While a page is still loading it shows its loading shape, never its empty state.
test("pages-do-not-show-empty-states-while-loading", async (page) => {
  await page.evaluate(() => {
    const original = window.fetch;
    window.fetch = async (...args) => { await new Promise((resolve) => setTimeout(resolve, 2000)); return original(...args); };
  });
  await button(page, "회의").click();
  await page.waitForTimeout(800);
  const meetings = page.locator(".meetings-page, .meetings-layout").first();
  assert.equal(await page.getByText("회의를 선택해 주세요", { exact: true }).filter({ visible: true }).count(), 0);
  assert.equal(await page.locator(".meetings-section-heading span").filter({ hasText: /^0개$/ }).count(), 0);
  assert(await meetings.locator('.content-skeleton[data-visible="true"]').count() > 0, "meetings show the loading shape");
  await button(page, "일정").click();
  await page.waitForTimeout(800);
  assert(await page.locator(".planning-calendar__grid .skeleton--calendar-entry").count() > 0, "the unloaded month shows placeholder lines");
});

test("inline-home-send-recovery", async page => {
  const input = page.getByRole("textbox", {name:"새 대화 입력"});
  const form = page.locator(".home-command__form");
  await input.waitFor();
  await page.evaluate(() => {
    const original = window.fetch;
    let firstCreate = true;
    const hold = new Promise(resolve => { window.releaseHomeTurn = resolve; });
    window.inlineTurns = 0;
    window.fetch = async (url, init) => {
      const path = new URL(url?.url ?? url, location.href).pathname;
      if (init?.method === "POST" && path.endsWith("/conversations") && firstCreate) {
        firstCreate = false;
        return new Response("{}",{status:503,headers:{"Content-Type":"application/json"}});
      }
      if (init?.method === "POST" && path.endsWith("/turns")) { window.inlineTurns++; await hold; }
      return original(url, init);
    };
  });
  await input.fill("재시도할 질문"); await input.press("Enter");
  await page.locator(".home-command [role=alert]").waitFor();
  assert.equal(await input.inputValue(), "재시도할 질문");
  await input.press("Enter");
  await page.waitForFunction(() => window.inlineTurns === 1);
  assert.equal(await form.getAttribute("aria-busy"), "true");
  assert(await form.getByRole("button",{name:"요청 보내기"}).isDisabled());
  await form.evaluate(el => el.requestSubmit());
  await page.evaluate(() => window.releaseHomeTurn());
  await page.getByRole("button",{name:"대화 닫고 브리핑 보기"}).waitFor();
  assert.equal(await page.evaluate(() => window.inlineTurns), 1);
}, {"preview-home":"assistant","home-urgency":"ordinary"});

test("request-studio-incident-question-recovery", async page => {
  // The incident leads the list, so it is the request already open beside it.
  const detail = page.locator(".home-inflow-review__detail:visible");
  await detail.getByText("긴급: 결제 결과 조회 불가").first().waitFor();
  await detail.getByRole("button", {name:"이 건에 질문"}).press("Enter");
  const input = page.getByRole("textbox",{name:"이 요청에 질문"});
  await input.waitFor();
  assert.equal(await input.evaluate(el => el === document.activeElement),true);
  await input.fill("운영에 어떤 영향이 있나요?");
  await input.press("Enter");
  await page.getByRole("alert").filter({hasText:"질문을 다시 보내 주세요"}).waitFor();
  assert.equal(await input.inputValue(),"운영에 어떤 영향이 있나요?");
  assert.equal(await page.locator(".request-execution:visible").count(),0);
}, {"preview-home":"assistant","inflow-states":"1",scenario:"question-error"});

test("assistant-home-preserves-drafts-and-approval", async (page) => {
  await page.evaluate(() => {
    const fetchMock = window.fetch;
    window.previewDecisionCount = 0;
    window.fetch = async (input, init) => {
      if (String(input?.url ?? input).endsWith("/decision") && init?.method === "POST") window.previewDecisionCount++;
      return fetchMock(input, init);
    };
  });
  const mode = page.getByRole("switch", { name: "AI 비서 홈" });
  const question = page.locator("#home-assistant-command");
  assert.equal(await mode.getAttribute("aria-checked"), "false");
  assert(await page.locator(".inflow-review-queues").isVisible());
  await question.fill("아직 보내지 않은 질문");
  await mode.press("Space");
  const views = page.getByRole("group", { name: "홈에서 할 작업" });
  await page.locator(".assistant-desk__summary").waitFor();
  assert(await question.isVisible());
  await page.keyboard.press(await page.locator(".os-command-launcher").getAttribute("aria-keyshortcuts"));
  assert(await question.evaluate(el => el === document.activeElement));
  assert.equal(await question.inputValue(), "아직 보내지 않은 질문");
  assert(!(await page.locator("#home-focus-today").isVisible()));
  await views.waitFor();
  const row = page.locator(".home-inflow-review__queue-item:visible").nth(1);
  const nextTitle = await row.locator(".home-inflow-review__queue-title").innerText();
  await row.press("Enter");
  const form = page.getByRole("form", { name: "AI 배정안" });
  await form.waitFor();
  const naturalScroll = el => {
    const pane = el.closest(".home-inflow-review__selection");
    return pane.scrollHeight <= pane.clientHeight + 1;
  };
  assert(await form.evaluate(naturalScroll), "the full review must occupy space in the page scroller");
  // The desk shows the list and the open proposal side by side.
  assert((await page.locator(".home-inflow-review__queue:visible").boundingBox()).x < (await form.boundingBox()).x, "the list stays beside the proposal");
  await page.locator(".request-studio-source:visible summary").first().press("Enter");
  assert(await page.locator(".request-studio-source:visible > details").evaluate(el => el.open));
  await form.getByRole("button",{name:"배정안 수정"}).press("Enter");
  await form.getByText("제목·설명 수정", { exact: true }).click();
  const title = form.getByRole("textbox", { name: "정리된 할 일" });
  assert.equal(await title.inputValue(), nextTitle);
  assert(await form.evaluate(naturalScroll), "opening the original references may not clip approval");
  await title.fill("모드를 넘나들며 검토한 업무");
  const assignee = form.getByRole("combobox", { name: "담당자" });
  await assignee.selectOption({ index: 1 });
  await form.getByRole("switch", { name: "기한 없이 등록" }).check();
  await page.getByRole("group", { name: "업무 보기" }).getByRole("button", { name: /^할 일/ }).press("Enter");
  await page.locator("#home-focus-today").waitFor();
  await page.getByRole("group", { name: "업무 보기" }).getByRole("button", { name: "요청함" }).press("Enter");
  assert.equal(await title.inputValue(), "모드를 넘나들며 검토한 업무");
  const binding = await mode.getAttribute("aria-keyshortcuts");
  await mode.press(binding);
  assert.equal(await mode.getAttribute("aria-checked"), "false");
  assert.equal(await title.inputValue(), "모드를 넘나들며 검토한 업무");
  await mode.press(binding);
  assert.equal(await question.inputValue(), "아직 보내지 않은 질문");
  assert.equal(await page.evaluate(() => window.previewDecisionCount), 0);
  await form.getByRole("button", { name: "승인하고 배정하기" }).press("Enter");
  await page.getByRole("region", { name: "배정 결과" }).getByText("배정 완료", { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.previewDecisionCount), 1);
  await page.reload();
  await page.locator('[data-home-appearance="assistant"]').waitFor();
});

test("direct-assistant-preview-keeps-device-preference", async (page) => {
  const mode = page.getByRole("switch", { name: "AI 비서 홈" });
  assert.equal(await mode.getAttribute("aria-checked"), "true");
  await page.locator(".assistant-desk__summary").waitFor();
  await mode.click();
  await mode.click();
  const base = new URL(page.url());
  base.searchParams.delete("preview-home");
  await page.goto(base.href);
  await mode.waitFor();
  assert.equal(await mode.getAttribute("aria-checked"), "false");
}, { "preview-home": "assistant", "inflow-states": "1", "home-urgency": "ordinary" });

test("fresh-install-opens-the-assistant-home", async (page) => {
  const mode = page.getByRole("switch", { name: "AI 비서 홈" });
  await page.locator('[data-home-appearance="assistant"]').waitFor();
  assert.equal(await mode.getAttribute("aria-checked"), "true");
  await page.reload();
  await page.locator('[data-home-appearance="assistant"]').waitFor();
  await mode.click();
  assert.equal(await mode.getAttribute("aria-checked"), "false");
  await page.reload();
  await mode.waitFor();
  assert.equal(await mode.getAttribute("aria-checked"), "false", "the classic home stays once chosen");
}, { "home-choice": "none" });

test("assistant-home-shortcut-customization", async (page) => {
  const mode = page.getByRole("switch", { name: "AI 비서 홈" });
  const old = await mode.getAttribute("aria-keyshortcuts");
  const custom = old.split("+")[0] + "+Shift+Y";
  await button(page, "설정").click();
  const change = page.getByRole("button", { name: /^기본 홈 · AI 비서 홈 전환 단축키 변경/ });
  await change.click();
  await change.press(custom);
  await page.getByText("단축키를 저장했어요.", { exact: true }).waitFor();
  await page.keyboard.press(custom);
  await page.locator('[data-home-appearance="assistant"]').waitFor();
  assert.equal(await mode.getAttribute("aria-keyshortcuts"), custom);
  await mode.press(old);
  assert.equal(await mode.getAttribute("aria-checked"), "true");
  await mode.press(custom);
  assert.equal(await mode.getAttribute("aria-checked"), "false");
});

test("assistant-home-mobile-views", async (page) => {
  const mode = page.getByRole("switch", { name: "AI 비서 홈" });
  await mode.tap();
  const views = page.getByRole("group", { name: "비서 바로가기" });
  // Each destination opens as a sheet over the home; the chips behind it come back once it closes.
  const closeSheet = async () => {
    await page.locator(".mobile-report-fold:visible").tap();
    await page.locator("#mobile-assistant-report").waitFor({ state: "hidden" });
  };
  await page.locator("#mobile-assistant-completion").tap();
  assert(await page.locator(".completion-reviews:visible").isVisible());
  assert(await page.locator(".mobile-assistant-dock").evaluate(el => el.inert), "the chips are inert under the sheet");
  await closeSheet();
  await page.locator("#mobile-assistant-new").tap();
  assert.equal(await page.getByLabel("요청 종류").inputValue(), "new");
  await page.getByLabel("요청 종류").selectOption("existing");
  await page.locator(".home-inflow-bulk__trigger:visible").tap();
  await page.locator(".home-inflow-bulk__toolbar:visible").waitFor();
  await closeSheet();
  await views.locator("summary").tap();
  await views.getByRole("button", { name: "일정", exact: true }).tap();
  await page.locator("#home-focus-schedule").waitFor();
  await closeSheet();
  await views.locator("summary").tap();
  await views.getByRole("button", { name: /들어온 메일/ }).tap();
  await page.locator("#home-focus-mail").waitFor();
  assert(!(await page.locator("#home-focus-schedule").isVisible()));
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await closeSheet();
  await views.getByRole("button", { name: "예약 업무" }).tap();
  await page.locator(".scheduled-inline-report:visible").waitFor();
  assert.equal(await page.locator("dialog[open]").count(),0);
  await closeSheet();
  await page.locator("#mobile-assistant-new").tap();
  const list=page.getByRole("button",{name:"전체 목록 보기",exact:true});
  const queueItem=page.locator(".home-inflow-review__queue-item:visible").first();
  // The new-request tab can show its list for a moment and then fold it behind the briefing
  // once the briefing is ready, so keep opening the list until a request can be tapped.
  for (let attempt = 0; ; attempt++) {
    await list.or(queueItem).first().waitFor();
    if (await list.isVisible()) await list.tap();
    try { await queueItem.tap({ timeout: 1_500 }); break; }
    catch (error) { if (attempt >= 3) throw error; }
  }
  const form = page.getByRole("form", { name: "AI 배정안" });
  await form.waitFor();
  assert(await form.evaluate(el => {
    const pane = el.closest(".home-inflow-review__selection");
    return pane.scrollHeight <= pane.clientHeight + 1;
  }), "narrow review must not clip the bottom of the form");
}, { theme: "light" }, { viewport: { width: 320, height: 720 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });

test("home-greeting-does-not-promote-highest-priority-improvements", async (page) => {
  const greeting = page.locator('[data-home-brief="greeting"]');
  await greeting.getByText("지민에게 말만 하면 제가 처리해둘게요.", { exact: true }).waitFor();
  await greeting.getByRole("button", { name: /예약 업무/ }).waitFor();
  await greeting.getByRole("button", { name: /오늘 할 일/ }).waitFor();
  assert.equal(await page.locator(".home-work-brief").count(), 0);
  assert.equal(await page.locator("[data-next-action=inflow]").count(), 0);
  const improvement = page.locator(".home-inflow-review__queue:visible")
    .getByRole("button", { name: /^관리자 검색 필터 개선/ });
  await improvement.locator('.home-inflow-review__priority[data-priority="3"]').waitFor();
}, { "inflow-states": "1", "home-urgency": "ordinary" });

test("home-brief-opens-the-exact-request-in-received-date-view", async (page) => {
  const brief = page.locator(".home-work-brief");
  const title = "긴급: 결제 결과 조회 불가";
  const newRequests = page.getByRole("tab", { name: /새 업무 요청/ });
  const calendar = page.getByRole("button", { name: "받은 날짜", exact: true });
  await brief.getByRole("heading", { name: title }).waitFor();
  await brief.getByText("긴급 수정 필요", { exact: true }).waitFor();
  await brief.getByText(/운영 결제 결과가 열리지 않아 거래 확인이 멈췄습니다/).waitFor();
  await calendar.press("Enter");
  await page.getByRole("tab", { name: /확인할 대화/ }).press("Enter");
  assert.equal(await newRequests.getAttribute("aria-selected"), "false");
  await brief.getByRole("button", { name: "배정안 보기", exact: true }).press("Enter");
  const detail = page.locator(".home-inflow-review__detail:visible");
  const focusedTarget = detail.locator("[data-workspace-action-target]");
  await detail.getByRole("form", { name: "AI 배정안" }).waitFor();
  await detail.locator(".project-inflow-item__summary").getByText(title, { exact: true }).waitFor();
  assert.equal(await detail.locator(".project-inflow-item").getAttribute("id"), "project-inflow-item-preview-inflow-3");
  assert.equal(await newRequests.getAttribute("aria-selected"), "true");
  assert.equal(await calendar.getAttribute("aria-pressed"), "true");
  assert(await focusedTarget.evaluate((element) => element === document.activeElement));
  assert.equal(await detail.getByRole("region", { name: "배정 결과" }).count(), 0);
}, { "inflow-states": "1" });

// The desk AI home is the request list: the first request is open beside it on arrival, without taking
// focus; picking a row opens that one in its place, and the views switch the work area without losing it.
test("desk-opens-first-request-beside-list", async (page) => {
  const canvas = page.locator(".assistant-desk__canvas");
  const detail = canvas.locator(".home-inflow-review__detail:visible");
  await detail.getByText("긴급: 결제 결과 조회 불가").first().waitFor();
  assert.equal(await page.evaluate(() => document.activeElement === document.body), true, "arrival does not move focus");
  assert.equal(await canvas.getByRole("button", { name: "요청 목록으로", exact: true }).count(), 0);
  assert.equal(await canvas.getByRole("button", { name: "상세 닫기", exact: true }).count(), 0);
  assert.equal(await canvas.getByText(/나머지 \d+건 보기/).filter({ visible: true }).count(), 0, "beside its request the list is never cut short");
  const rows = canvas.locator(".home-inflow-review__queue-item:visible");
  await rows.nth(1).click();
  await detail.getByText("로그인 안내 문구 개선").first().waitFor();
  assert(await canvas.locator("[data-decision-heading]").first().evaluate(el => el === document.activeElement), "a pick moves focus to the request title");
  // The tasks take the desk from its switch; switching back returns to the list as it was.
  assert.equal(await page.locator(".today-strip").getByRole("button", { name: /오늘 할 일/ }).count(), 0, "one way in to the tasks");
  await page.getByRole("group", { name: "업무 보기" }).getByRole("button", { name: /^할 일/ }).click();
  await page.locator("#home-focus-today").waitFor();
  assert.equal(await detail.count(), 0);
  await page.getByRole("group", { name: "업무 보기" }).getByRole("button", { name: "요청함" }).click();
  await detail.getByText("로그인 안내 문구 개선").first().waitFor();
  assert((await canvas.getByRole("tab").count()) > 0, "the request list keeps its own tabs");
  await page.locator(".today-strip").getByRole("button", { name: "일정 전체" }).waitFor();
}, { review: "receipt", "preview-home": "assistant" }, { viewport: { width: 1440, height: 900 } });

test("desk-switch-swaps-requests-for-tasks-in-place", async (page) => {
  const switcher = page.getByRole("group", { name: "업무 보기" });
  const requests = switcher.getByRole("button", { name: /^요청함/ });
  const tasks = switcher.getByRole("button", { name: /^할 일/ });
  await requests.waitFor();
  await page.locator(".home-inflow-review__queue-item:visible").first().waitFor();
  await page.waitForTimeout(400);
  assert.equal(await requests.getAttribute("aria-pressed"), "true");
  const frame = async () => page.evaluate(() => {
    const box = (selector) => [...document.querySelectorAll(selector)].find((el) => el.offsetParent)?.getBoundingClientRect();
    const head = box(".assistant-desk__head"), canvas = box(".assistant-desk__canvas");
    const row = box(".home-inflow-tabbar") ?? box(".home-direct-tasks__tools");
    return { head: Math.round(head.height), canvasTop: Math.round(canvas.top), rowTop: Math.round(row.top), rowHeight: Math.round(row.height) };
  });
  const before = await frame();
  await tasks.click();
  await page.locator("#home-today-task-list").waitFor();
  await page.waitForTimeout(400);
  assert.equal(await tasks.getAttribute("aria-pressed"), "true");
  assert.equal(await page.locator("#home-focus-requests").isVisible(), false, "the tasks take the requests' place");
  assert.equal(await page.locator(".assistant-desk__back").count(), 0, "a peer view needs no back button");
  assert.deepEqual(await frame(), before, "the header, surface and toolbar row stay where they were");
  await page.locator(".home-direct-tasks__tools").getByRole("button", { name: /예약 업무/ }).waitFor();
  assert(await tasks.evaluate((el) => el === document.activeElement), "focus stays on the switch");
  await requests.click();
  await page.locator(".home-inflow-review__queue-item:visible").first().waitFor();
  assert.deepEqual(await frame(), before);
}, { review: "receipt", "preview-home": "assistant" }, { viewport: { width: 1280, height: 800 } });

test("home-brief-drafts-a-question-without-sending-or-overwriting", async (page) => {
  const brief = page.locator(".home-work-brief");
  const entry = page.locator("#home-assistant-command");
  await brief.getByRole("button", { name: "이 요청에 대해 질문 쓰기" }).press("Enter");
  assert.match(await entry.inputValue(), /긴급: 결제 결과 조회 불가/);
  assert.match(await entry.inputValue(), /조회만/);
  assert(await entry.evaluate((element) => element === document.activeElement));
  await entry.fill("아직 보내지 않은 내 질문");
  await brief.getByRole("button", { name: "작성 중인 질문 보기" }).press("Enter");
  assert.equal(await entry.inputValue(), "아직 보내지 않은 내 질문");
  assert.equal(new URL(page.url()).pathname, "/");
}, { "inflow-states": "1" });

test("home-brief-keeps-compact-shortcuts-readable-and-tappable", async (page) => {
  const brief = page.locator(".home-work-brief");
  for (const name of [/예약 업무/, /오늘 할 일/, /^배정안 보기$/]) {
    const control = brief.getByRole("button", { name });
    assert((await control.boundingBox()).height >= 44);
    assert(await control.evaluate((element) => element.scrollWidth <= element.clientWidth + 1));
  }
  const scheduleTitle = brief.locator(".scheduled-summary strong");
  assert(await scheduleTitle.evaluate((element) => (
    element.scrollWidth <= element.clientWidth + 1 && getComputedStyle(element).whiteSpace !== "nowrap"
  )));
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await brief.getByRole("button", { name: /^배정안 보기$/ }).tap();
  await page.getByRole("form", { name: "AI 배정안" }).waitFor();
}, { "inflow-states": "1", theme: "light" }, {
  viewport: { width: 320, height: 700 }, hasTouch: true, isMobile: true, reducedMotion: "reduce",
});

async function openAssignment(page) {
  await button(page, /배정안 보기/).click();
  await button(page, "승인하고 배정하기").click();
  await page.getByText("배정 완료", { exact: true }).waitFor();
}

test("late-delivery-failure", async (page) => {
  await page.clock.install();
  await page.evaluate(() => {
    const fetchPreview = window.fetch;
    let accepted;
    window.fetch = async (input, init) => {
      const path = new URL(
        typeof input === "string" ? input : input.url,
        location.href,
      ).pathname;
      const response = await fetchPreview(input, init);
      if (!response.ok) return response;
      if (
        path.endsWith("/decision") &&
        init?.method === "POST" &&
        JSON.parse(init.body).decision === "promote"
      ) {
        const task = await response.clone().json();
        accepted = { id: task.id, time: Date.now() };
      } else if (accepted && path.endsWith("/receipt")) {
        const receipt = await response.json();
        const itsm = receipt.deliveries.find(({ kind }) => kind === "itsm");
        if (itsm)
          itsm.status =
            Date.now() - accepted.time >= 45_000 ? "failed" : "queued";
        return Response.json(receipt);
      } else if (
        accepted &&
        path.endsWith("/v1/home") &&
        Date.now() - accepted.time >= 45_000
      ) {
        const home = await response.json();
        home.deliveryRecovery.push({
          ...home.deliveryRecovery[0],
          id: "preview-receipt-itsm-" + accepted.id,
          kind: "itsm",
          status: "failed",
          canRetry: true,
        });
        return Response.json(home);
      }
      return response;
    };
  });
  await openAssignment(page);
  await page.clock.runFor(86_000);
  await button(page, /반영 실패 7건/).waitFor();
  await page
    .getByRole("alert")
    .filter({ hasText: /아직 반영되지 않은|반영하지 못한|실패/ })
    .first()
    .waitFor();
});

test("home-queue-shows-who-acts-next-before-opening-a-request", async (page) => {
  const overview = page.getByRole("group", { name: "지민의 요청 정리 현황" });
  await overview.getByText("정리 중 1건", { exact: true }).waitFor();
  await overview.getByText("정리 대기 1건", { exact: true }).waitFor();
  await overview.getByText("조치 필요 1건", { exact: true }).waitFor();
  const queue = page.locator(".home-inflow-review__queue:visible");
  const reading = queue.getByRole("button", { name: /^거래내역 조회 오류 수정/ }).first();
  await reading.getByText("지민이 정리 중", { exact: true }).waitFor();
  assert.equal(await reading.getByText("배정안 보기", { exact: true }).count(), 0);
  const ready = queue.getByRole("button", { name: /^로그인 안내 문구 개선/ }).first();
  await ready.getByText("배정안 보기", { exact: true }).waitFor();
  await ready.press("Enter");
  await page.getByRole("form", { name: "AI 배정안" }).waitFor();
  const uncertainty = page.getByRole("tab", { name: /확인할 대화/ });
  await uncertainty.press("Enter");
  const failed = queue.getByRole("button", { name: /^보고서 내보내기 요청/ });
  await failed.getByText("정리 실패 · 이유 확인", { exact: true }).waitFor();
  await failed.press("Enter");
  const retry = page.getByRole("button", { name: "다시 정리하기", exact: true });
  await retry.waitFor();
  assert.equal(await page.getByRole("form", { name: "AI 배정안" }).count(), 0);
  await retry.press("Enter");
  await failed.waitFor({ state: "hidden" });
  await page.getByRole("tab", { name: /새 업무 요청/ }).press("Enter");
  await queue.getByRole("button", { name: /^보고서 내보내기 요청/ })
    .getByText("배정안 보기", { exact: true }).waitFor();
}, { "inflow-states": "1" });

test("home-queue-analysis-update-keeps-the-row-and-keyboard-focus", async (page) => {
  const row = page.locator(".home-inflow-review__queue:visible").getByRole("button", {
    name: /^긴급: 결제 결과 조회 불가/,
  }).first();
  await row.getByText("지민이 정리 중", { exact: true }).waitFor();
  const before = await row.evaluate((element) =>
    Array.from(element.closest("ol").children).indexOf(element.closest("li")),
  );
  await row.focus();
  await row.getByText("배정안 보기", { exact: true }).waitFor({ timeout: 10_000 });
  assert(await row.evaluate((element) => document.activeElement === element));
  const after = await row.evaluate((element) =>
    Array.from(element.closest("ol").children).indexOf(element.closest("li")),
  );
  assert.equal(after, before);
  await page.keyboard.press("Enter");
  await page.getByRole("form", { name: "AI 배정안" }).waitFor();
}, { review: "home-flow" });

test("home-approval-keeps-result-in-the-selected-request", async (page) => {
  await button(page, /배정안 보기/).click();
  const detail = page.locator(".home-inflow-review__detail").filter({
    has: page.getByRole("form", { name: "AI 배정안" }),
  });
  await detail.waitFor();
  const chosen = await detail.locator("header strong").first().innerText();
  await button(page, "승인하고 배정하기").press("Enter");
  const anchoredResult = page.locator(".home-inflow-review__detail").getByRole("region", { name: "배정 결과" });
  await anchoredResult.getByText("배정하는 중", { exact: true }).waitFor({ timeout: 900 });
  await anchoredResult.getByText("배정 완료", { exact: true }).waitFor();
  await page.locator('[data-home-brief="greeting"]').waitFor();
  assert.equal(await anchoredResult.evaluate((el) => el.closest(".home-inflow-review__detail").querySelector("header strong").textContent.trim()), chosen);
  await anchoredResult.getByRole("button", { name: "반영 상태" }).click();
  await anchoredResult.getByText("ITSM 반영", { exact: true }).waitFor();
  // Receipt polling is intentionally independent of registration and can take multiple ticks.
  await anchoredResult.getByRole("button", { name: "ITSM에 다시 반영" }).waitFor({ timeout: 10_000 });
  assert.equal(await page.getByRole("region", { name: "배정 결과" }).count(), 1);
}, { scenario: "failure" });

test("home-shows-registered-task-first-before-delivery-or-list-refresh", async (page) => {
  await page.evaluate(() => {
    const fetchPreview = window.fetch;
    let waitingForDelivery = false;
    const release = new Promise((resolve) => {
      window.releaseHomeAssignmentForTest = resolve;
    });
    window.fetch = async (input, init) => {
      const path = new URL(
        typeof input === "string" ? input : input.url,
        location.href,
      ).pathname;
      if (
        path.endsWith("/decision") &&
        init?.method === "POST" &&
        JSON.parse(init.body).decision === "promote"
      ) {
        waitingForDelivery = true;
        const response = await fetchPreview(input, init);
        await release;
        return response;
      }
      if (!waitingForDelivery || !/\/v1\/(home|tasks)$/.test(path))
        return fetchPreview(input, init);
      await release;
      const response = await fetchPreview(input, init);
      if (path.endsWith("/tasks")) {
        const { items } = await response.clone().json();
        window.homeTaskListObservedRegistration = items?.some(
          ({ title }) => title === "검수: 방금 등록한 일감",
        );
      }
      return response;
    };
  });
  const tasks = page.getByRole("region", { name: /^할 일/ });
  const rows = tasks.locator(".mobile-task-row__open");
  await rows.first().waitFor();
  await button(page, /배정안 보기/).click();
  const form = page.getByRole("form", { name: "AI 배정안" });
  await form.getByText("제목·설명 수정", { exact: true }).click();
  await form.getByRole("textbox", { name: "정리된 할 일" }).fill("검수: 방금 등록한 일감");
  // A newly registered task must be visible even when it has no due date.
  await form.getByRole("switch", { name: "기한 없이 등록" }).check();
  await form.getByRole("button", { name: "승인하고 배정하기" }).press("Enter");
  await page.getByRole("region", { name: "배정 결과" })
    .getByText("배정 완료", { exact: true }).waitFor({ timeout: 7_000 });
  await rows.first().getByText("검수: 방금 등록한 일감", { exact: true }).waitFor();
  await page.evaluate(() => window.releaseHomeAssignmentForTest());
  await page.waitForFunction(() => window.homeTaskListObservedRegistration);
  await rows.first().getByText("검수: 방금 등록한 일감", { exact: true }).waitFor();
  assert.equal(await rows.filter({ hasText: "검수: 방금 등록한 일감" }).count(), 1);
  const today = tasks.getByRole("button", { name: "오늘", exact: true });
  await today.press("Enter");
  assert.equal(await today.getAttribute("aria-pressed"), "true");
  assert.equal(await rows.filter({ hasText: "검수: 방금 등록한 일감" }).count(), 0);
});

test("home-failed-save-preserves-edits-for-a-new-approval", async (page) => {
  await page.evaluate(() => {
    const fetchPreview = window.fetch;
    let firstApproval = true;
    window.fetch = async (input, init) => {
      const path = new URL(
        typeof input === "string" ? input : input.url,
        location.href,
      ).pathname;
      if (
        firstApproval &&
        path.endsWith("/decision") &&
        init?.method === "POST" &&
        JSON.parse(init.body).decision === "promote"
      ) {
        firstApproval = false;
        return Response.json({ error: "preview_save_unavailable" }, { status: 503 });
      }
      return fetchPreview(input, init);
    };
  });
  await button(page, /배정안 보기/).click();
  const detail = page.locator(".home-inflow-review__detail:visible");
  const form = detail.getByRole("form", { name: "AI 배정안" });
  const edit = form.getByText("제목·설명 수정", { exact: true });
  const title = form.getByRole("textbox", { name: "정리된 할 일" });
  const approve = form.getByRole("button", { name: "승인하고 배정하기" });
  await edit.click();
  await title.fill("검수: 새 제목으로 거래 조회 오류 수정");
  const assignee = form.getByRole("combobox", { name: "담당자" });
  const chosen = await assignee.inputValue();
  await approve.press("Enter");
  await form.getByRole("alert").getByText(/처리하지 못했어요/).waitFor();
  assert.equal(await detail.getByText("배정 완료", { exact: true }).count(), 0);
  if (!(await title.isVisible())) await edit.click();
  assert.equal(await title.inputValue(), "검수: 새 제목으로 거래 조회 오류 수정");
  assert.equal(await assignee.inputValue(), chosen);
  await approve.press("Enter");
  const receipt = detail.getByRole("region", { name: "배정 결과" });
  await receipt.getByText("배정 완료", { exact: true }).waitFor();
  await receipt.getByRole("button", { name: "반영 상태" }).click();
  await receipt.getByText("반영 완료", { exact: true }).waitFor({ timeout: 6500 });
  await receipt.getByText("검수: 새 제목으로 거래 조회 오류 수정", { exact: true }).waitFor();
});

test("home-analysis-and-approval-share-the-request-on-mobile", async (page) => {
  const request = button(page, /^긴급: 결제 결과 조회 불가/);
  await request.getByText("지민이 정리 중", { exact: true }).waitFor();
  await request.tap();
  const detail = page.locator(".home-inflow-review__detail:visible");
  const phase = detail.getByRole("list", { name: "업무 처리 단계" });
  await detail.getByText("지민이 요청을 정리하고 있어요", { exact: true }).waitFor();
  assert.equal(await phase.locator('[aria-current="step"]').innerText(), "내용 파악");
  assert.equal(await phase.locator('[aria-current="step"] span').evaluate((el) => getComputedStyle(el, '::after').animationName), "none");
  assert.equal(await detail.getByRole("button", { name: "승인하고 배정하기" }).count(), 0);
  await detail.getByText("배정안을 확인해 주세요", { exact: true }).waitFor({ timeout: 10_000 });
  assert.equal(await phase.locator('[aria-current="step"]').innerText(), "배정안 검토");
  await detail.getByRole("button", { name: "승인하고 배정하기" }).tap();
  const receipt = detail.getByRole("region", { name: "배정 결과" });
  await receipt.getByText("배정 완료", { exact: true }).waitFor();
  const queue = page.getByRole("region", { name: /^할 일/ });
  const registered = queue.locator(".mobile-task-row__open");
  const title = "긴급: 결제 결과 조회 불가";
  await registered.first().getByText(title, { exact: true }).waitFor();
  await receipt.getByRole("button", { name: "반영 상태" }).tap();
  const retry = receipt.getByRole("button", { name: "아직 안 된 원문 반영 재시도" });
  await retry.tap({ timeout: 6500 });
  await receipt.getByText("반영 완료", { exact: true }).waitFor({ timeout: 6500 });
  assert.equal(await phase.locator('[aria-current="step"]').innerText(), "등록·반영");
  assert(await detail.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  assert.equal(await registered.filter({ hasText: title }).count(), 1);
  for (const label of ["담당자별", "일자별", "등록 최신순"]) {
    const view = queue.getByRole("button", { name: label, exact: true });
    assert((await view.boundingBox()).height >= 44);
    await view.tap();
    assert.equal(await view.getAttribute("aria-pressed"), "true");
  }
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}, { review: "home-flow", scenario: "source-failure", theme: "light" }, {
  viewport: { width: 320, height: 700 }, hasTouch: true, isMobile: true, reducedMotion: "reduce",
});

test("delivery-failure-is-not-lost-when-leaving-inbox", async (page) => {
  await page.evaluate(() => {
    const fetchPreview = window.fetch;
    let failure;
    window.fetch = async (input, init) => {
      const path = new URL(
        typeof input === "string" ? input : input.url,
        location.href,
      ).pathname;
      const response = await fetchPreview(input, init);
      if (!response.ok) return response;
      if (
        path.endsWith("/decision") &&
        init?.method === "POST" &&
        JSON.parse(init.body).decision === "promote"
      ) {
        failure = await response.json();
        failure.completionStatus = "failed";
        failure.completionReactionCompleted = true;
        failure.completionReplyCompleted = false;
        failure.completionErrorCode =
          "google_chat.completion_reply_provider_unavailable";
        return Response.json(failure);
      }
      if (path.endsWith("/v1/home") && failure) {
        const home = await response.json();
        home.recentInflow = home.recentInflow.filter(
          ({ id }) => id !== failure.id,
        );
        home.recentInflow.push(failure);
        return Response.json(home);
      }
      return response;
    };
  });
  await button(page, /배정안 보기/).click();
  await button(page, "승인하고 배정하기").click();
  await page.getByText("배정하는 중", { exact: true }).waitFor();
  await button(page, "일정").click();
  await page.getByRole("group", { name: "달력 날짜 선택" }).waitFor();
  await page
    .getByRole("alert")
    .filter({ hasText: "외부에 반영하지 못한 건이 있어요" })
    .waitFor();
});

test("calendar-edge-focus", async (page) => {
  await button(page, "일정").click();
  const days = page
    .getByRole("group", { name: "달력 날짜 선택" })
    .locator("button:not(:disabled)");
  const first = days.first();
  const last = days.last();
  await first.focus();
  await first.press("ArrowLeft");
  assert(await first.evaluate((element) => element === document.activeElement));
  await first.press("ArrowRight");
  assert(
    await days.nth(1).evaluate((element) => element === document.activeElement),
  );
  await last.focus();
  await last.press("ArrowRight");
  assert(await last.evaluate((element) => element === document.activeElement));
});

test("quick-command-shortcut-inside-dialog", async (page) => {
  await button(page, "빠른 작업").click();
  const dialog = page.getByRole("dialog", { name: "빠른 작업" });
  const schedule = dialog.getByRole("button", { name: /일정 열기/ });
  const binding = await schedule.getAttribute("aria-keyshortcuts");
  assert(binding, "the command advertises a shortcut");
  await schedule.press(binding);
  await dialog.waitFor({ state: "hidden" });
  await page.getByRole("group", { name: "달력 날짜 선택" }).waitFor();
});

async function openProject(page) {
  await button(page, "프로젝트").click();
  await button(page, /예시 프로젝트/).click();
  await page.getByRole("tab", { name: /^일감/ }).waitFor();
}

test("project-schedule-is-reachable", async (page) => {
  await openProject(page);
  await button(page, /^예약 업무(?: ·| )/).click();
  await page.getByRole("dialog", { name: /예약 업무/ }).waitFor();
});

test("normal-priority-is-readable-in-both-themes", async (page) => {
  for (const theme of ["dark", "light"]) {
    const themed = new URL(page.url());
    themed.searchParams.set("theme", theme);
    await page.goto(themed.href);
    const badge = page
      .locator(".home-inflow-review__priority")
      .filter({ hasText: "보통" })
      .first();
    const ratio = await badge.evaluate((element) => {
      const ctx = document
        .createElement("canvas")
        .getContext("2d", { willReadFrequently: true });
      function luminance(color) {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 1, 1);
        const linear = Array.from(ctx.getImageData(0, 0, 1, 1).data)
          .slice(0, 3)
          .map((n) => n / 255)
          .map((n) =>
            n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4,
          );
        return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
      }
      const style = getComputedStyle(element);
      const colors = [style.color, style.backgroundColor]
        .map(luminance)
        .sort((a, b) => a - b);
      return (colors[1] + 0.05) / (colors[0] + 0.05);
    });
    assert(
      ratio >= 4.5,
      theme + " normal priority contrast: " + ratio.toFixed(2),
    );
  }
});

test(
  "assignment-retry-retains-keyboard-focus",
  async (page) => {
    await openAssignment(page);
    await page
      .getByText("반영 확인 필요", { exact: true })
      .waitFor({ timeout: 7_000 });
    await button(page, "반영 상태").click();
    const retry = button(page, "ITSM에 다시 반영");
    await retry.press("Enter");
    await retry.waitFor({ state: "hidden" });
    const focus = button(page, "접기");
    assert(
      await focus.evaluate((element) => document.activeElement === element),
    );
  },
  { scenario: "failure" },
);

test(
  "project-inbox-offers-reconnect-for-affected-room",
  async (page) => {
    await openProject(page);
    await page.getByRole("tab", { name: /확인할 대화/ }).click();
    const notice = page.getByRole("region", {
      name: "Google Chat 계정 연결이 끊겼어요",
    });
    await notice.getByRole("button", { name: "다시 연결하기" }).waitFor();
    assert.match(await notice.innerText(), /company@example\.test/);
  },
  { "chat-connection": "reauth" },
);

test(
  "chat-reconnect-does-not-start-duplicate-login",
  async (page) => {
    await page.evaluate(() => {
      window.qaLoginClosed = false;
      window.open = () => ({
        opener: null,
        closed: false,
        close() {
          window.qaLoginClosed = true;
        },
        location: { replace() {} },
      });
      const fetchPreview = window.fetch;
      window.fetch = (input, init) => {
        const path = new URL(
          typeof input === "string" ? input : input.url,
          location.href,
        ).pathname;
        return path.endsWith("/google-chat/connections/authorizations") &&
          init?.method === "POST"
          ? Promise.resolve(
              Response.json({
                authorizationUrl: "https://example.test/authorize",
                expiresAt: new Date(Date.now() + 60_000).toISOString(),
              }),
            )
          : fetchPreview(input, init);
      };
    });
    const reconnect = button(page, "다시 연결하기");
    await reconnect.click();
    await page
      .getByText("로그인 창에서 Google 계정 연결을 마쳐 주세요.")
      .waitFor();
    assert.equal(
      await reconnect.count(),
      0,
      "a pending attempt must not open another login",
    );
    await button(page, "연결 대기 취소").click();
    assert(await page.evaluate(() => window.qaLoginClosed));
    await reconnect.waitFor();
  },
  { "chat-connection": "reauth" },
);

test(
  "recovery-controls-stay-clear-of-other-feedback",
  async (page) => {
    await openAssignment(page);
    await page
      .getByText("반영 확인 필요", { exact: true })
      .waitFor({ timeout: 7_000 });
    await button(page, "반영 상태").click();
    await button(page, /로그인 안내 문구 개선/).click();
    await button(page, "확인 처리").click();
    await button(page, "ITSM에 다시 반영").waitFor();
    const backgroundResult = page.getByText("대화를 확인했어요", {
      exact: true,
    });
    await backgroundResult.waitFor({ state: "attached" });
    assert.equal(await backgroundResult.isVisible(), false);

    await button(page, /예약 업무 · 켜진 예약/).click();
    const dialog = page.getByRole("dialog", { name: /예약 업무/ });
    await dialog
      .getByRole("button", { name: "수정", exact: true })
      .first()
      .click();
    await dialog.getByLabel("예약 이름").fill("알림 우선순위 검수");
    await dialog
      .getByRole("button", { name: "초안으로 저장", exact: true })
      .click();
    await page.getByText("예약 업무를 저장했어요", { exact: true }).waitFor();
  },
  { scenario: "failure" },
);

async function verifyProjectRegistrationFocus(page, beforeDialogCloses) {
  await openProject(page);
  await page.getByRole("tab", { name: /확인할 대화/ }).click();
  await button(page, "일감으로 등록하기").click();
  const dialog = page.getByRole("dialog", { name: "일감으로 등록하기" });
  await dialog.getByRole("switch", { name: "기한 없이 등록" }).check();
  await dialog
    .getByLabel("함께 반영할 ITSM 티켓")
    .selectOption({ label: "42 · 예시 ITSM 티켓 42" });
  await dialog
    .getByRole("button", { name: "승인하고 등록하기" })
    .press("Enter");
  await beforeDialogCloses?.(dialog);
  await dialog.waitFor({ state: "hidden", timeout: 8_000 });
  const result = page.getByRole("region", { name: "등록 결과" });
  await result
    .getByText("등록 완료", { exact: true })
    .waitFor({ timeout: 8_000 });
  try {
    await page.waitForFunction(
      () => document.activeElement?.textContent?.trim() === "반영 상태",
    );
  } catch (error) {
    console.error(
      await page.evaluate(() => ({
        focused: document.activeElement?.outerHTML.slice(0, 240),
        modal: document
          .querySelector("dialog[open]")
          ?.getAttribute("aria-label"),
        receipt: document.querySelector(".assignment-receipt")?.dataset.state,
      })),
    );
    throw error;
  }
  await page.keyboard.press("Enter");
  await result.getByText("원문 Chat 답글", { exact: true }).waitFor();
}
test(
  "keyboard-project-registration-hands-focus-to-result",
  verifyProjectRegistrationFocus,
);
test("project-registration-focus-survives-early-receipt", async (page) => {
  await page.evaluate(() => {
    const fetchPreview = window.fetch;
    const saveAcknowledgedByDialog = new Promise((resolve) => {
      window.releaseProjectRegistrationForTest = resolve;
    });
    window.fetch = async (input, init) => {
      const path = new URL(
        typeof input === "string" ? input : input.url,
        location.href,
      ).pathname;
      const response = await fetchPreview(input, init);
      if (
        path.endsWith("/decision") &&
        init?.method === "POST" &&
        JSON.parse(init.body).decision === "promote"
      )
        await saveAcknowledgedByDialog;
      return response;
    };
  });
  await verifyProjectRegistrationFocus(page, async (dialog) => {
    // Wait for the result read to arrive before releasing the original save.
    // It can finish while the native modal still owns keyboard input.
    await page.getByText("등록 완료", { exact: true }).waitFor({
      timeout: 8_000,
    });
    assert(await dialog.isVisible());
    await page.evaluate(() => window.releaseProjectRegistrationForTest());
  });
});

test(
  "mobile-project-schedule-and-recovery-fit",
  async (page) => {
    await openProject(page);
    const scheduled = button(page, /^예약 업무(?: ·| )/);
    assert((await scheduled.boundingBox()).height >= 44);
    await scheduled.tap();
    const dialog = page.getByRole("dialog", { name: /예약 업무/ });
    await dialog.waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await page.getByRole("tab", { name: /대화/ }).tap();
    const recovery = button(page, "다시 연결하기");
    assert((await recovery.boundingBox()).height >= 44);
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    );
  },
  { theme: "light", "chat-connection": "reauth" },
  {
    viewport: { width: 320, height: 700 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: "reduce",
  },
);

test(
  "mobile-command-label-is-readable",
  async (page) => {
    const command = page.locator(".os-command-launcher");
    await command.getByText("질문", { exact: true }).waitFor();
    await command.tap();
    await page.locator("#agent-message").waitFor();
  },
  { theme: "light" },
  {
    viewport: { width: 320, height: 700 },
    hasTouch: true,
    isMobile: true,
  },
);

test("existing-work-save-and-completion-still-work", async (page) => {
  await button(page, /거래 확인 결과 공유 완료하기/).click();
  const dialog = page
    .locator('dialog[open], [role="dialog"][aria-modal="true"]')
    .last();
  await dialog.getByRole("button", { name: "취소", exact: true }).click();
  assert.equal(
    await page.getByText("할 일을 완료했어요", { exact: true }).count(),
    0,
  );
  await button(page, /거래 확인 결과 공유 완료하기/).click();
  await dialog
    .getByRole("button", { name: /완료하기|완료 처리/ })
    .last()
    .click();
  await page.getByText("할 일을 완료했어요", { exact: true }).waitFor();
  await button(page, /예약 업무 · 켜진 예약/).click();
  const scheduled = page.getByRole("dialog", { name: /예약 업무/ });
  await scheduled
    .getByRole("button", { name: "수정", exact: true })
    .first()
    .click();
  await scheduled.getByLabel("예약 이름").fill("회귀 검수용 예약");
  await scheduled
    .getByRole("button", { name: "초안으로 저장", exact: true })
    .click();
  await scheduled.getByText("회귀 검수용 예약", { exact: true }).waitFor();
});

async function retainsWorkspaceSwitch(page) {
  const scopes = page.getByRole("tablist", { name: "업무 범위 선택" });
  await button(page, "프로젝트").click();
  await scopes.getByRole("tab", { selected: true }).waitFor();
  await button(page, /^예시 프로젝트/).click();
  await page.getByRole("heading", { name: "예시 프로젝트", exact: true }).waitFor();
  await scopes.getByRole("tab", { selected: true }).waitFor({ timeout: 1200 });
}

test("project-detail-retains-workspace-switch", retainsWorkspaceSwitch);
test("mobile-project-detail-retains-workspace-switch", retainsWorkspaceSwitch, {}, {
  viewport: { width: 320, height: 700 },
  isMobile: true,
  hasTouch: true,
});

async function companyProjectParity(page, byTouch = false) {
  const scopes = page.getByRole("tablist", { name: "업무 범위 선택" });
  const personal = scopes.getByRole("tab", { name: "개인" });
  const company = scopes.getByRole("tab", { name: "회사" });
  const operations = button(page, /^(비스킷링크|예시 운영 프로젝트)/);
  await button(page, "프로젝트").click();
  await page.getByRole("heading", { name: "아직 프로젝트가 없어요" }).waitFor();
  assert.equal(await personal.getAttribute("aria-selected"), "true");
  if (byTouch) await company.tap();
  else await company.press("Enter");
  await operations.waitFor();
  assert.equal(await page.locator(".project-list > li").count(), 6);
  await button(page, /예약 업무 · 켜진 예약 1개/).waitFor();
  await page.getByText("이번 주 운영 리포트", { exact: true }).waitFor();
  const goals = page.locator("summary").filter({ hasText: "목표를 추가하거나 연결해요." });
  await goals.click();
  await button(page, "목표 추가").waitFor();
  await goals.click();
  await button(page, "프로젝트 만들기").click();
  await page.getByRole("heading", { name: "새 프로젝트 만들기" }).waitFor();
  await button(page, "취소").click();
  await operations.click();
  const detail = page.getByRole("tablist", { name: "프로젝트에서 볼 내용" });
  await detail.getByRole("tab", { name: /일감\s*27/ }).waitFor();
  const visibleCompanyScope = await company.evaluate((element) => {
    const { top, bottom } = element.getBoundingClientRect();
    return top >= 0 && bottom <= window.innerHeight;
  });
  assert(visibleCompanyScope, "workspace tabs remain in the viewport on project entry");
  const contrast = await page.locator(
    '.workspace-tabs__button[aria-selected="true"], .project-detail-tabs__button[aria-selected="true"], .project-detail-tabs__button[aria-selected="true"] small',
  ).evaluateAll((elements) => {
    const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    const luminance = (color) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
      const linear = [red, green, blue].map((channel) => {
        const v = channel / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      });
      return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
    };
    return elements.map((element) => {
      const style = getComputedStyle(element);
      const [dark, light] = [luminance(style.color), luminance(style.backgroundColor)].sort((a, b) => a - b);
      return (light + 0.05) / (dark + 0.05);
    });
  });
  assert(contrast.length === 3 && contrast.every((ratio) => ratio >= 4.5), `selected tab and count contrast: ${contrast}`);
  if (process.env.JIMIN_TEST_SCREENSHOT_DIR) {
    await page.screenshot({ path: `${process.env.JIMIN_TEST_SCREENSHOT_DIR}/project-entry-${byTouch ? "mobile" : "desktop"}.png` });
  }
  if (!byTouch) {
    await button(page, /내용 수정$/).click();
    await page.getByLabel("일 이름", { exact: true }).fill("검수에서만 수정한 일감");
    await button(page, "저장").click();
    await button(page, "검수에서만 수정한 일감 내용 수정").waitFor();
  }
  await detail.getByRole("tab", { name: /주간 리포트/ }).click();
  await page.getByRole("tabpanel", { name: "주간 리포트" }).waitFor();
  await detail.getByRole("tab", { name: /확인할 대화/ }).click();
  await page.getByRole("tabpanel", { name: "확인할 대화" }).waitFor();
  await detail.getByRole("tab", { name: /연결 관리\s*4/ }).click();
  const connections = page.getByRole("tabpanel", { name: "연결 관리" });
  await connections.getByText(/예시 운영방|PAYMENTS CS\(가맹\)/).first().waitFor();
  await connections.getByText(/예시 개발자방|BXPM_비스킷링크/).first().waitFor();
  await connections.getByText("ITSM·웹훅·알림 설정", { exact: true }).click();
  await connections.getByRole("heading", { name: "업무 자료 가져오기" }).waitFor();
  await connections.getByRole("heading", { name: "연결된 웹훅" }).waitFor();
  await detail.getByRole("tab", { name: /완료 기록\s*425/ }).click();
  await page.getByText("1 / 15 페이지", { exact: true }).waitFor();
  await button(page, "다음").click();
  await page.getByText("2 / 15 페이지", { exact: true }).waitFor();
  await page.getByRole("searchbox", { name: "제목·ITSM 번호" }).fill("#90425");
  await button(page, "검색하기").click();
  await page.getByText("검색 결과 1건", { exact: true }).waitFor();
  const geometry = await scopes.evaluate((element) => ({
    overflow: document.documentElement.scrollWidth > window.innerWidth,
    targets: [...element.querySelectorAll("button")].map((tab) => tab.getBoundingClientRect().height),
  }));
  assert(!geometry.overflow, "project history has no horizontal overflow");
  assert(geometry.targets.every((target) => target >= 44));
  if (byTouch) await personal.tap();
  else await personal.press("Enter");
  await page.getByRole("heading", { name: "아직 프로젝트가 없어요" }).waitFor();
  assert.equal(await operations.count(), 0);
  assert.equal(await detail.count(), 0);
  if (!byTouch) assert(await personal.evaluate((tab) => tab === document.activeElement));
}

test("company-project-functional-parity", companyProjectParity, { review: "project-parity" });
test("mobile-company-project-functional-parity", (page) => companyProjectParity(page, true),
  { review: "project-parity", theme: "light" },
  { viewport: { width: 320, height: 700 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" },
);

test("late-company-directory-does-not-overwrite-personal", async (page) => {
  await page.evaluate(() => {
    const previewFetch = window.fetch;
    window.waitingForCompanyDirectory = false;
    window.finishedCompanyDirectory = false;
    window.fetch = async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input.url ?? input.href, location.href);
      if (url.pathname.endsWith("/v1/projects") && url.searchParams.get("workspaceId") === "preview-company") {
        window.waitingForCompanyDirectory = true;
        await new Promise((resolve) => { window.releaseCompanyDirectory = resolve; });
        window.finishedCompanyDirectory = true;
      }
      return previewFetch(input, init);
    };
  });
  const personal = page.getByRole("tab", { name: "개인", exact: true });
  await button(page, "프로젝트").click();
  await page.getByRole("tab", { name: "회사", exact: true }).click();
  await page.waitForFunction(() => window.waitingForCompanyDirectory);
  await personal.click();
  await page.getByRole("heading", { name: "아직 프로젝트가 없어요" }).waitFor();
  await page.evaluate(() => window.releaseCompanyDirectory());
  await page.waitForFunction(() => window.finishedCompanyDirectory);
  await page.getByRole("heading", { name: "아직 프로젝트가 없어요" }).waitFor();
  assert.equal(await personal.getAttribute("aria-selected"), "true");
  assert.equal(await page.locator(".project-list > li").count(), 0);
}, { review: "project-parity" });

// Opening a plan shows its approve button without scrolling, on a desktop and on a phone.
for (const [width, height] of [[1280, 800], [390, 844]]) {
  test(`plan-approve-is-on-screen-${width}`, async (page) => {
    const open = page.getByRole("button", { name: "배정안 보기" }).first();
    if (width < 500) await open.tap(); else await open.click();
    const form = page.getByRole("form", { name: "AI 배정안" });
    await form.waitFor();
    const approve = form.locator("button[type=submit]").last();
    await approve.waitFor();
    await page.waitForTimeout(200);
    const box = await approve.boundingBox();
    const nav = await page.locator(".os-mobile-nav").boundingBox().catch(() => null);
    const bottom = nav && nav.height ? nav.y : height;
    assert(box && box.y >= 0 && box.y + box.height <= bottom, `approve is on screen (${box && Math.round(box.y)}–${box && Math.round(box.y + box.height)} of ${bottom})`);
  }, { review: "receipt" }, { viewport: { width, height }, isMobile: width < 500, hasTouch: width < 500 });
}

// The AI home's first card can be approved without scrolling: nothing above the composer covers its button.
for (const [width, height] of [[1280, 800], [1100, 800], [390, 844]]) {
  test(`assistant-first-card-approve-is-on-screen-${width}`, async (page) => {
    await page.locator('[data-home-appearance="assistant"]').waitFor();
    const approve = width < 500
      ? page.locator(".assistant-card").first().locator(".primary-button").first()
      : page.locator(".home-inflow-review__detail:visible").getByRole("button", { name: "승인하고 배정하기" });
    await approve.waitFor();
    await page.waitForTimeout(600);
    const clear = await approve.evaluate((button) => {
      const box = button.getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height - 4);
      return box.top >= 0 && box.bottom <= innerHeight && Boolean(hit && button.contains(hit));
    });
    assert(clear, "the first card's approve button is visible and not covered");
  }, { "home-choice": "none" }, { viewport: { width, height }, isMobile: width < 500, hasTouch: width < 500 });
}

// An approval waits on screen before anything is written: it can be taken back, or sent right away.
test("approval-waits-and-can-be-undone", async (page) => {
  const detail = page.locator(".home-inflow-review__detail:visible");
  const title = detail.getByText("긴급: 결제 결과 조회 불가").first();
  await title.waitFor();
  await detail.getByRole("button", { name: "승인하고 배정하기" }).click();
  const hold = page.getByRole("region", { name: "배정 결과" });
  await hold.getByText(/초 뒤에 반영해요/).waitFor();
  await hold.getByRole("button", { name: "되돌리기" }).click();
  await page.getByText("배정을 되돌렸어요. 내용은 그대로 남아 있어요.").waitFor();
  await title.waitFor();
  await detail.getByRole("button", { name: "승인하고 배정하기" }).click();
  await hold.getByRole("button", { name: "지금 반영하기" }).click();
  await page.locator(".assignment-receipt--holding").waitFor({ state: "detached" });
}, { review: "receipt", "preview-home": "assistant", "approval-hold": "on" });

// Each must-not-miss item can be muted on its own: it leaves no "show again" notice behind, stays off
// after a reload, and focus moves to the next item.
test("home-attention-mutes-one-kind", async (page) => {
  const notice = page.getByRole("region", { name: "놓치면 안 되는 일" });
  await notice.locator(".home-attention__row").first().waitFor();
  const rows = await notice.locator(".home-attention__row").count();
  const first = await notice.locator(".home-attention__row strong").first().innerText();
  await notice.getByRole("button", { name: `${first} 알림 끄기` }).click();
  await page.waitForTimeout(100);
  assert.equal(await notice.locator(".home-attention__row").count(), rows - 1);
  assert.equal(await page.getByText(/다시 보기/).count(), 0, "muting leaves nothing behind");
  assert(await notice.locator(".home-attention__row").first().evaluate(el => el === document.activeElement), "focus moves to the next item");
  await page.reload();
  await notice.locator(".home-attention__row").first().waitFor();
  assert.equal(await notice.locator(".home-attention__row").count(), rows - 1);
  assert.equal(await notice.getByText(first, { exact: true }).count(), 0);
}, { review: "receipt" });

// On the desk the alerts fold into one button that names every kind; they open beneath it, mute from there,
// and Escape returns focus to the button.
test("desk-attention-folds-into-one-button", async (page) => {
  const fold = page.locator(".assistant-desk__head .home-attention__fold");
  await fold.waitFor();
  assert.match(await fold.getAttribute("aria-label"), /^확인 필요 3가지: 반영 실패 \d+건, 끊긴 연결 \d+곳, 기한 지난 할 일 \d+개$/);
  const panel = page.locator(".home-attention__popover");
  const rows = panel.locator(".home-attention__row");
  assert.equal(await rows.first().isVisible(), false, "the alerts wait behind the button");
  await fold.press("Enter");
  await rows.first().waitFor();
  const box = await fold.boundingBox(), opened = await panel.boundingBox();
  assert(opened.y >= box.y + box.height && Math.abs(opened.x - box.x) < 2, "opens beneath its button");
  const first = await rows.first().locator("strong").innerText();
  await panel.getByRole("button", { name: `${first} 알림 끄기` }).click();
  await page.waitForTimeout(100);
  assert.equal(await rows.count(), 2);
  assert(await rows.first().evaluate((el) => el === document.activeElement), "focus moves to the next alert");
  assert.match(await fold.getAttribute("aria-label"), /^확인 필요 2가지/);
  await page.keyboard.press("Escape");
  assert.equal(await panel.evaluate((el) => el.matches(":popover-open")), false);
  assert(await fold.evaluate((el) => el === document.activeElement), "Escape returns to the button");
}, { review: "receipt", "preview-home": "assistant" }, { viewport: { width: 1280, height: 800 } });

// Keyboard and screen-reader basics: a skip link to the content, one page heading, and text blue that reads at AA.
test("skip-link-heading-and-text-contrast", async (page) => {
  await page.getByRole("region", { name: "놓치면 안 되는 일" }).waitFor();
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "본문으로 건너뛰기" });
  assert(await skip.evaluate(el => el === document.activeElement), "the first Tab lands on the skip link");
  assert((await skip.boundingBox()).y >= 0, "the skip link shows when focused");
  await page.keyboard.press("Enter");
  assert(await page.evaluate(() => document.activeElement?.id === "workspace-main"), "Enter moves focus to the content");
  const h1 = await page.locator("h1").evaluateAll(list => list.map(h => h.textContent.trim()));
  assert.deepEqual(h1, ["나의 하루"], "the page heading is 나의 하루");
  const ratio = await page.evaluate(() => {
    const lum = (value) => value.match(/[\d.]+/g).slice(0, 3).map(Number).map(c => c / 255)
      .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
    const probe = document.createElement("span");
    probe.style.color = "var(--accent-text)";
    document.body.append(probe);
    const text = lum(getComputedStyle(probe).color);
    probe.remove();
    return 1.05 / (text + 0.05);
  });
  assert(ratio >= 4.5, `blue text on white reads at AA (${ratio.toFixed(2)}:1)`);
}, { review: "receipt", theme: "light" });

// Phone touch targets on the AI home are at least 44px tall, counting a chip's invisible hit area.
test("phone-touch-targets-reach-44px", async (page) => {
  await page.locator(".assistant-card").first().waitFor();
  const small = await page.evaluate(() => [...document.querySelectorAll("button, a[href], [role=tab], [role=switch], summary")]
    .filter(el => {
      const box = el.getBoundingClientRect();
      if (!box.width || !box.height || getComputedStyle(el).visibility === "hidden") return false;
      const after = getComputedStyle(el, "::after");
      const extra = after.content !== "none" && after.position === "absolute" ? Math.max(0, -parseFloat(after.top) * 2) : 0;
      return box.height + extra < 44 || box.width < 44;
    })
    .map(el => `${(el.getAttribute("aria-label") || el.textContent).trim().slice(0, 20)} ${Math.round(el.getBoundingClientRect().height)}px`));
  assert.deepEqual(small, [], "no target below 44px");
}, { review: "receipt", "preview-home": "assistant" }, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });

// Phone AI home: the new-request chip opens the whole list, the chip row folds while scrolling
// down and returns on the way up, and the conversation button says what it opens.
test("phone-home-list-and-folding-chips", async (page) => {
  await page.getByRole("button", { name: "대화 목록" }).getByText("대화", { exact: true }).waitFor();
  const feed = page.locator(".mobile-assistant-feed");
  await page.locator(".assistant-card").first().waitFor();
  await feed.evaluate(el => { el.scrollTop = 120; });
  const before = await feed.evaluate(el => el.scrollTop);
  await page.locator("#mobile-assistant-new").tap();
  const rows = page.locator(".home-inflow-review__queue-item:visible");
  await rows.nth(2).waitFor();
  // The list is a sheet over the home: the home stays mounted, dimmed and out of reach behind it.
  const sheet = await page.locator("#mobile-assistant-report").boundingBox();
  assert(sheet.x <= 0 && sheet.width >= 389, `the sheet spans the screen (${JSON.stringify(sheet)})`);
  assert(await page.locator(".mobile-assistant-feed").evaluate(el => el.inert), "the home is inert under the sheet");
  await page.locator(".mobile-report-fold:visible").tap();
  await page.locator("#mobile-assistant-report").waitFor({ state: "hidden" });
  assert.equal(await feed.evaluate(el => el.scrollTop), before, "closing the sheet returns to the same place in the briefing");
  // Every destination is visible at once, 44px tall, with nothing floating over the row.
  const chips = await page.locator(".home-page .home-focus-bar :is(.mobile-assistant-shortcut, .home-focus-bar__more > summary)").evaluateAll(els => els.map(el => { const r = el.getBoundingClientRect(); return { x: r.x, right: r.right, h: r.height }; }));
  assert(chips.length === 5 && chips.every(c => c.h >= 44 && c.x >= 0 && c.right <= 390), `all destinations fit, 44px tall (${JSON.stringify(chips)})`);
  // The list can be put away, but an urgent bug stays; the destinations become larger buttons, and it stays so after a reload.
  const toggle = page.locator(".assistant-feed__section-toggle");
  await toggle.tap();
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  assert.equal(await page.locator(".assistant-card").count(), 1, "only the urgent bug stays");
  await page.locator(".assistant-card").getByText("급한 버그").waitFor();
  const tile = await page.locator("#mobile-assistant-today").boundingBox();
  assert(tile.height >= 48 && tile.width >= 150, `destinations become larger buttons (${JSON.stringify(tile)})`);
  const composer = await page.locator("#home-focus-assistant").boundingBox();
  assert(composer.y + composer.height <= 844, `the composer stays on screen (${JSON.stringify(composer)})`);
  await page.reload();
  await page.locator(".assistant-feed[data-list=hidden]").waitFor();
  await page.locator("#mobile-assistant-today").tap();
  await page.locator("#mobile-assistant-report").waitFor();
  await page.locator(".mobile-report-fold:visible").tap();
  await page.locator(".assistant-feed__section-toggle").tap();
  await page.locator(".assistant-card").nth(1).waitFor();
}, { review: "receipt", "preview-home": "assistant" }, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });

// Phone sheets close with a downward drag, not only with ✕; a small drag springs back, and a drag on a
// scrolled list scrolls it. "More" opens as an action sheet, and the completion confirm bar appears only
// once something is picked.
test("phone-sheet-drag-and-action-sheet", async (page) => {
  const cdp = await page.context().newCDPSession(page);
  const drag = async (y0, y1, steps) => {
    const at = y => [{ x: 195, y, id: 1 }];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(y0) });
    for (let i = 1; i <= steps; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(y0 + (y1 - y0) * i / steps) });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(350);
  };
  const sheet = page.locator("#mobile-assistant-report");
  await page.locator(".assistant-card").first().waitFor();
  await page.locator("#mobile-assistant-completion").tap();
  await sheet.waitFor();
  const top = (await sheet.boundingBox()).y;
  await drag(top + 10, top + 70, 6);
  assert(await sheet.isVisible(), "a short drag springs back");
  assert.equal(await sheet.evaluate(el => el.style.transform), "", "the sheet returns to its place");
  assert.equal(await page.locator(".completion-reviews__selection .primary-button:visible").count(), 0, "no confirm bar before a pick");
  await page.locator(".completion-review .completion-reviews__pick").first().tap();
  const bar = await page.locator(".completion-reviews__selection .primary-button").boundingBox();
  assert(bar.y + bar.height > 844 - 40 && bar.width >= 340, `the confirm bar sits at the bottom edge (${JSON.stringify(bar)})`);
  await drag(top + 10, top + 420, 10);
  await sheet.waitFor({ state: "hidden" });
  await page.locator(".home-focus-bar__more > summary").tap();
  const menu = await page.locator(".home-focus-bar__more-items").boundingBox();
  assert(menu.width >= 370 && menu.y + menu.height >= 844 - 48, `"more" is an action sheet at the bottom (${JSON.stringify(menu)})`);
  await page.mouse.click(195, 120);
  assert.equal(await page.locator(".home-focus-bar__more").evaluate(el => el.open), false, "a tap on the scrim closes it");
}, { review: "receipt", "preview-home": "assistant" }, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });

// On a wide window the to-do list sits below the requests, not beside them, and every view stays readable.
test("wide-rails-keep-every-view-readable", async (page) => {
  const tasks = page.locator(".home-board__rail .home-direct-tasks");
  await tasks.waitFor();
  const [inbox, list] = await Promise.all([page.locator(".home-board__main").boundingBox(), tasks.boundingBox()]);
  assert(list.y >= inbox.y + inbox.height - 1, "the to-do list starts below the requests");
  assert(list.width >= inbox.width - 1, "the to-do list takes the full width");
  for (const view of ["담당자별", "일자별"]) {
    await tasks.getByRole("button", { name: view, exact: true }).click();
    const widths = await tasks.locator(".mobile-task-group").evaluateAll(groups => groups.map(g => g.getBoundingClientRect().width));
    assert(widths.length > 1, `${view}: groups shown`);
    assert(Math.min(...widths) >= 300, `${view}: each group keeps the rail's width (${widths.map(Math.round)})`);
  }
  await button(page, "일정").click();
  await page.locator(".planning-page [class*=range-tabs] button").nth(1).click();
  const week = page.locator(".planning-week__scroll");
  await week.waitFor();
  assert(await week.evaluate(el => el.scrollWidth <= el.clientWidth + 1), "the week view shows all seven days without scrolling");
  await button(page, "프로젝트").click();
  await page.locator(".project-weekly-overview--disclosure > summary").click();
  const name = page.locator(".project-weekly-overview__projects button strong").first();
  await name.waitFor();
  assert((await name.boundingBox()).width >= 80, "the project name stays readable in the weekly report");
  await page.locator(".project-goals-drawer > summary").click();
  const offsets = await page.locator(".project-goals-drawer").evaluate(drawer => {
    const left = el => el.getBoundingClientRect().left;
    return [left(drawer.querySelector("summary strong")), left(drawer.querySelector(".goals-panel h2, .goals-panel h3"))];
  });
  assert(Math.abs(offsets[0] - offsets[1]) <= 2, `goal content lines up with its summary (${offsets})`);
}, {}, { viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
  });
  try {
    for (const [name, { verify, query, browserOptions }] of tests) {
      if (process.argv[2] && !process.argv[2].split(",").includes(name))
        continue;
      const target = new URL(url);
      // "home-choice: none" opens like a fresh install; every other test starts from a device that chose the classic home.
      const { "home-choice": homeChoice, ...pageQuery } = query;
      // Approvals wait 5 seconds before writing; older flows skip the wait, one test below covers it.
      for (const [key, value] of Object.entries({ "approval-hold": "0", ...pageQuery }))
        target.searchParams.set(key, value);
      const page = await browser.newPage({
        viewport: { width: 1280, height: 850 },
        ...browserOptions,
        ...(process.env.JIMIN_TEST_VIDEO_DIR && {
          recordVideo: {
            dir: process.env.JIMIN_TEST_VIDEO_DIR,
            size: browserOptions.viewport || { width: 1280, height: 850 },
          },
        }),
      });
      page.setDefaultTimeout(4_000);
      await page.route("**/*", (route) => {
        const request = new URL(route.request().url());
        return request.origin === url.origin &&
          !request.pathname.startsWith("/server/")
          ? route.continue()
          : route.abort();
      });
      try {
        // Some fixture tasks are due two hours from "now"; don't turn them into tomorrow's
        // tasks just because the regression runner happens to start after 22:00 in Seoul.
        if (query.review === "followup") await page.clock.setFixedTime(new Date("2026-12-02T14:00:00+09:00"));
        if (homeChoice !== "none") await page.addInitScript(() => {
          if (!localStorage.getItem("jimin-os.home-appearance.v2")) localStorage.setItem("jimin-os.home-appearance.v2", "classic");
        });
        await page.goto(target.href);
        await button(page, "일정").waitFor();
        await verify(page);
        console.log("PASS", name);
        if (process.env.JIMIN_TEST_SCREENSHOT_DIR)
          await page.screenshot({
            path: `${process.env.JIMIN_TEST_SCREENSHOT_DIR}/${name}.png`,
          });
      } catch (error) {
        console.error("FAIL", name, error.stack || error.message);
        process.exitCode = 1;
      } finally {
        const video = page.video();
        await page.close();
        if (video && process.env.JIMIN_TEST_VIDEO_DIR) {
          await video.saveAs(`${process.env.JIMIN_TEST_VIDEO_DIR}/${name}.webm`);
          await video.delete();
        }
      }
    }
  } finally {
    await browser.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
