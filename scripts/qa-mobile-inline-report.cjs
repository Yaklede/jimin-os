// Real mounted app, local example data only; never touches a connected device.
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const engine = process.env.LAYOUT_BROWSER === "webkit" ? webkit : chromium;
const out = process.argv[2];
assert(out); fs.mkdirSync(out, { recursive: true });
const url = new URL(process.env.JIMIN_PREVIEW_URL || "http://127.0.0.1:1448/");
assert(url.protocol === "http:" && ["127.0.0.1","localhost"].includes(url.hostname));
url.search = "preview=1&review=assignment-decisions&home-urgency=ordinary&preview-home=assistant";
const capture = (p, name) => p.screenshot({path:path.join(out, name+".png"),animations:"disabled"});

async function inspect(p, key) {
  await p.locator("#mobile-assistant-"+key).click();
  await p.locator('[data-mobile-report="'+key+'"]').waitFor();
  assert.equal(await p.locator(".mobile-report-intro:visible").count(),1);
  assert(await p.evaluate(() => {
    const app=document.querySelector(".home-page"),input=document.querySelector("#home-assistant-command");
    const visible = el => el && el.getBoundingClientRect().height > 0;
    const r=input.getBoundingClientRect(),dock=document.querySelector(".os-mobile-nav").getBoundingClientRect();
    return window.fixtureHome === app && window.fixtureComposer === input &&
      window.fixtureHeader === document.querySelector(".mobile-assistant-header") &&
      window.fixtureHistory === history.length && window.fixtureUrl === location.href &&
      visible(input) && r.bottom<=dock.top+1 && document.documentElement.scrollWidth===innerWidth &&
      document.querySelector(".mobile-report-body").getBoundingClientRect().height>44;
  }), "same shell, same input and no page navigation: "+key);
}

async function run() {
  const b = await engine.launch();
  const record = process.env.INLINE_VIDEO === "1";
  const ctx = await b.newContext({viewport:{width:390,height:844}, hasTouch:true, deviceScaleFactor:1,
    reducedMotion:"no-preference", timezoneId:"Asia/Seoul",locale:"ko-KR",
    ...(record?{recordVideo:{dir:out,size:{width:390,height:844}}}:{})});
  const errors=[];
  try {
    const p=await ctx.newPage();
    p.setDefaultTimeout(7000);
    p.on("pageerror",e=>errors.push(e.message));
    await p.route("**/*", r=>new URL(r.request().url()).origin===url.origin &&
      !new URL(r.request().url()).pathname.startsWith("/server/") ? r.continue():r.abort());
    await p.clock.setFixedTime(new Date("2026-12-02T15:00:00+09:00"));
    await p.goto(url.href);
    await p.waitForFunction(()=>document.querySelector("#mobile-assistant-completion .mobile-assistant-shortcut__count")?.textContent==="3");
    await p.evaluate(async()=>{await document.fonts.ready;
      window.fixtureHome=document.querySelector(".home-page");
      window.fixtureHeader=document.querySelector(".mobile-assistant-header");
      window.fixtureComposer=document.querySelector("#home-assistant-command");
      window.fixtureHistory=history.length;window.fixtureUrl=location.href;
    });
    const pause=()=>record?p.waitForTimeout(820):Promise.resolve();
    await pause();await inspect(p,"new");await pause();await capture(p,"after-selected");
    assert.equal(await p.locator(".mobile-report-picks button:visible").count(),2);
    assert.equal(await p.locator(".home-inflow-review__queue-item:visible").count(),0);
    await p.getByRole("button",{name:/요청 검토하기$/}).click();
    const needsInput=p.getByRole("form",{name:"AI 배정안"});
    await needsInput.getByRole("button",{name:"배정안 수정"}).waitFor();
    assert.equal(await needsInput.getByRole("button",{name:"승인하고 배정하기",exact:true}).count(),0);
    await needsInput.getByRole("button",{name:"담당자 없이 등록",exact:true}).waitFor();
    await needsInput.getByRole("button",{name:"배정안 수정"}).click();
    await needsInput.getByRole("combobox",{name:"담당자",exact:true}).waitFor();
    await needsInput.getByRole("button",{name:"수정 마치기"}).click();
    await inspect(p,"new");
    const toggleList=p.locator("#mobile-report-toggle-list");await toggleList.press("Enter");
    assert((await p.locator(".home-inflow-review__queue-item:visible").count())>0);
    await p.getByRole("button",{name:"받은 날짜",exact:true}).click();await p.getByRole("button",{name:"목록",exact:true}).click();
    await toggleList.click();await p.getByRole("button",{name:/로그인 안내 문구 개선.*배정안 보기/}).click();
    const form=p.getByRole("form",{name:"AI 배정안"});
    await form.getByRole("button",{name:"승인하고 배정하기"}).waitFor();await pause();
    await capture(p,"after-assignment");
    await p.locator("#home-assistant-command").fill("작성 중인 질문");
    await inspect(p,"today");await p.locator(".mobile-task-row__open:visible").first().tap();await pause();
    await capture(p,"after-today");
    await inspect(p,"completion");const reviews=p.locator(".completion-reviews:visible");
    await reviews.locator('input[type="checkbox"]').first().check();
    assert(await reviews.getByRole("button",{name:/[1-9].*완료 확인/}).isEnabled());await pause();
    await inspect(p,"scheduled");
    const scheduled=p.locator(".scheduled-inline-report:visible");
    await scheduled.getByRole("button",{name:"수정",exact:true}).first().click();
    const field=scheduled.getByLabel("예약 이름");await field.fill("검수 중인 예약");
    assert.equal(await p.locator("dialog[open]").count(),0);await pause();await capture(p,"after-scheduled-edit");
    await inspect(p,"today");await inspect(p,"scheduled");assert.equal(await field.inputValue(),"검수 중인 예약");
    assert(await p.evaluate(()=>window.__JIMIN_OS_ANDROID_BACK__()));
    await scheduled.getByText("저장하지 않고 닫기",{exact:true}).click();
    assert.equal(await p.locator("#home-assistant-command").inputValue(),"작성 중인 질문");
    await inspect(p,"completion");
    // Stall only the existing fixture's GET, then return an error and really retry.
    await p.evaluate(()=>{
      const old=window.fetch;window.fetch=async(u,init)=>{
        const req=new URL(u?.url??u,location.href);
        if(req.pathname.endsWith("/v1/task-completion-reviews") && (!init?.method||init.method==="GET") && !window.fixtureHeld){
          window.fixtureHeld=true;
          return await new Promise(res=>{window.releaseFixture=()=>res(new Response("{}",{status:503}));});
        }
        return old(u,init);
      };
    });
    await reviews.locator("header button").click();
    await reviews.locator(".assistant-working[role=status]").waitFor();
    await reviews.locator(".assistant-working .assistant-activity__marker > *").first().waitFor();await pause();
    await capture(p,"after-loading");
    await p.evaluate(()=>window.releaseFixture());
    await reviews.getByRole("alert").waitFor();
    await reviews.locator("header button").click();await reviews.getByRole("alert").waitFor({state:"hidden"});
    await reviews.locator(".assistant-working").waitFor({state:"hidden"});
    await p.locator("#home-assistant-command").fill("오늘 마감할 일을 정리해 줘");
    await p.locator("#home-assistant-command").press("Enter");
    await p.locator('[data-mobile-report="chat"] #agent-message').waitFor();await pause();
    assert.equal(await p.locator(".mobile-assistant-header:visible").count(),1);
    await p.locator(".assistant-transcript").getByText("오늘 마감할 일을 정리해 줘",{exact:true}).waitFor();
    await capture(p,"after-chat");
    await inspect(p,"new");
    await p.locator(".home-focus-bar__more summary").click();
    await p.getByRole("button",{name:"대화 이어보기"}).click();
    await p.locator(".assistant-transcript").getByText("오늘 마감할 일을 정리해 줘",{exact:true}).waitFor();
    await inspect(p,"new");
    await p.evaluate(()=>{const old=window.fetch;window.assignWrites=0;window.fetch=(u,init)=>{
      if(new URL(u?.url??u,location.href).pathname.endsWith("/decision")&&init?.method==="POST")window.assignWrites++;
      return old(u,init);
    };});
    await toggleList.click();
    await p.locator(".home-inflow-review__queue-item:visible").filter({hasText:"로그인 안내 문구 개선"}).click();
    await form.getByRole("button",{name:"승인하고 배정하기"}).press("Enter");
    try { await p.locator(".request-execution:visible").getByText("등록 완료",{exact:true}).waitFor(); }
    catch(e){console.error("fixture approval state",await p.evaluate(()=>({report:document.querySelector(".home-page").dataset.mobileReport,writes:window.assignWrites,drawer:document.querySelector(".mobile-report-body").innerText.slice(0,600),alerts:[...document.querySelectorAll('[role="alert"]')].map(x=>x.textContent).filter(Boolean)})));throw e;}
    await pause();await capture(p,"after-receipt");
    assert.equal(await p.evaluate(()=>window.assignWrites),1);
    assert.equal(await p.locator(".os-shell").getAttribute("data-destination"),"home");
    assert.deepEqual(errors,[]);
    console.log("PASS same DOM/input/route, four inline reports, draft retention, native back, live meter/error/retry, conversation, single assignment.");
    if(record){const v=p.video();await ctx.close();await v.saveAs(path.join(out,"inline-flow.webm"));await v.delete();}
  } finally {await ctx.close();await b.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
