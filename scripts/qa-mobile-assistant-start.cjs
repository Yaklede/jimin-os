// Headless-only, fixture-only. Blocks anything outside the development preview.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const engine = process.env.LAYOUT_BROWSER === "webkit" ? webkit : chromium;
const [out] = process.argv.slice(2);
assert(out);
fs.mkdirSync(out, { recursive: true });
const base = new URL(process.env.JIMIN_PREVIEW_URL || "http://127.0.0.1:1448/");
assert.equal(base.protocol, "http:");
assert(["localhost", "127.0.0.1"].includes(base.hostname));
function preview(mode = "assistant", review = "assignment-decisions", theme) {
  const url = new URL(base);
  url.search = new URLSearchParams({ preview: "1", review, "preview-home": mode, ...(review === "assignment-decisions" && {"home-urgency":"ordinary"}), ...(theme && {theme}) });
  return url.href;
}
async function newPage(browser, width, height, touch = false) {
  const p = await browser.newPage({ viewport:{width,height}, deviceScaleFactor:1, hasTouch:touch,
    reducedMotion:"reduce", timezoneId:"Asia/Seoul", locale:"ko-KR" });
  p.setDefaultTimeout(6000);
  await p.clock.setFixedTime(new Date("2026-12-02T15:00:00+09:00"));
  await p.route("**/*", route => {
    const u = new URL(route.request().url());
    return u.origin === base.origin && !u.pathname.startsWith("/server/") ? route.continue() : route.abort();
  });
  // Check the real sheet and its permission-free fallback without opening a live microphone.
  await p.addInitScript(() => {
    window.SpeechRecognition = undefined;
    window.webkitSpeechRecognition = undefined;
  });
  return p;
}
const shot = (p, name) => p.screenshot({path:path.join(out, name+".png"),animations:"disabled"});
async function settle(p) {
  await p.waitForFunction(()=> (document.querySelector("#mobile-assistant-completion .mobile-assistant-shortcut__count") ?? document.querySelector("#home-inflow-tab-completion .home-inflow-tabs__count"))?.textContent==="3");
  await p.evaluate(async () => {await document.fonts.ready; await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
}
async function compare(browser) {
  for(const [w,h,mode,name] of [[390,844,"assistant","phone"],[390,844,"classic","classic-phone"],[1280,850,"assistant","pc"],[1280,850,"classic","classic-pc"]]){
    const p = await newPage(browser,w,h);
    try {
      await p.goto(preview(mode)); await settle(p); await shot(p,"after-"+name);
      const before=process.env.MOBILE_QA_BASELINE ? path.join(process.env.MOBILE_QA_BASELINE,"after-"+name+".png") : path.join(out,"before-"+name+".png");
      if(name!=="phone" && fs.existsSync(before)) assert(fs.readFileSync(before).equals(fs.readFileSync(path.join(out,"after-"+name+".png"))),name+" changed");
      if(name==="phone") assert(await p.locator("#mobile-assistant-new").isVisible());
      else assert.equal(await p.locator("[data-mobile-assistant]").count(),0);
    } finally { await p.close(); }
  }
  const files=["before-phone.png","after-phone.png"].map(f=>path.join(out,f));
  if(files.every(f=>fs.existsSync(f))) {
    const pair=await browser.newPage({viewport:{width:820,height:902},deviceScaleFactor:1});
    try {
      const images=files.map(f=>"data:image/png;base64,"+fs.readFileSync(f).toString("base64"));
      await pair.setContent(`<!doctype html><html lang="ko"><meta charset="utf-8"><style>
        *{box-sizing:border-box}body{background:#18191b;color:#f5f5f5;display:flex;gap:16px;margin:0;padding:12px;font:600 16px system-ui}
        figure{margin:0}figcaption{padding:0 2px 12px}img{display:block;width:390px;height:844px;border-radius:8px}
      </style><figure><figcaption>변경 전 · 모바일 AI 홈</figcaption><img src="${images[0]}"></figure>
      <figure><figcaption>변경 후 · 모바일 AI 홈</figcaption><img src="${images[1]}"></figure></html>`);
      await pair.evaluate(()=>Promise.all(Array.from(document.images,img=>img.decode())));
      await shot(pair,"mobile-before-after");
    } finally {await pair.close();}
  }
}
async function exercise(browser,w,h,theme) {
  const p = await newPage(browser,w,h,true);
  try {
    await p.goto(preview("assistant","assignment-decisions",theme)); await settle(p);
    const start = p.locator('[data-mobile-assistant="start"]');
    const input = p.locator("#home-assistant-command");
    const shortcut = key => p.locator("#mobile-assistant-"+key);
    const back = p.getByRole("button",{name:"보고 접기"});
    const tap = btn => btn.tap();
    const title = p.locator("#mobile-assistant-nudge strong");
    const history = p.getByRole("button",{name:"대화 목록",exact:true});
    assert.equal(await history.count(),1,"one history entry, in the toolbar");
    assert(await history.evaluate(b=>Boolean(b.closest(".os-topbar"))));
    assert.equal(await input.getAttribute("enterkeyhint"),"send");
    assert(await input.evaluate(e=>[e,e.closest(".home-command")].every(node=>getComputedStyle(node).backgroundColor==="rgba(0, 0, 0, 0)")),
      "one input surface, without rectangular layers behind its rounded corners");
    assert.equal(await start.locator("button[type=submit]").first().isDisabled(),true);
    assert.equal(await start.locator(".home-focus-bar button:visible").count(),4);
    assert.equal(await p.locator(".os-mobile-nav button:visible").count(),5);
    assert.equal(await p.locator(".home-inflow-tabs:visible,.os-command-launcher:visible").count(),0);
    for(const [key,expected] of [["new","22"],["completion","3"]]){
      assert.equal(await shortcut(key).locator(".mobile-assistant-shortcut__count").textContent(),
        expected);
    }
    const metrics = await p.evaluate(() => {
      const el = s => document.querySelector(s), rect = e => e.getBoundingClientRect();
      const actions = [...el(".home-focus-bar__views").querySelectorAll("button")].filter(b => b.getClientRects().length);
      const hit = e => { const r=rect(e); return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)); };
      const luminance = rgb => {
        const [r,g,b]=rgb.match(/[\d.]+/g).map(Number).map(v=>v/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);
        return r*0.2126+g*0.7152+b*0.0722;
      };
      function textContrast(e,pseudo) {
        let node=e; while(node && getComputedStyle(node).backgroundColor==="rgba(0, 0, 0, 0)") node=node.parentElement;
        const bg=luminance(getComputedStyle(node||document.body).backgroundColor), fg=luminance(getComputedStyle(e,pseudo).color);
        return (Math.max(bg,fg)+0.05)/(Math.min(bg,fg)+0.05);
      }
      return { w:document.documentElement.scrollWidth, doc:innerWidth, scroll:el(".os-workspace").scrollHeight-el(".os-workspace").clientHeight,
        contrast:Math.min(textContrast(el(".mobile-assistant-greeting h1")),textContrast(actions[0]),textContrast(el("#home-assistant-command"),"::placeholder")),
        composer:rect(el("#home-focus-assistant")).bottom,dock:rect(el(".os-mobile-nav")).top,
        portraitClear:!el(".mobile-assistant-greeting__portrait").getClientRects().length || rect(el(".mobile-assistant-greeting__portrait img")).bottom<=rect(el(".mobile-assistant-greeting h1")).top,
        reach:[...actions,el("#home-assistant-command"),el(".os-mobile-nav__assistant")].every(e=>rect(e).height>=44 && hit(e)) };
    });
    assert(metrics.w<=metrics.doc && metrics.scroll<=1 && metrics.reach && metrics.portraitClear,JSON.stringify(metrics));
    assert(metrics.contrast>=4.5,"home text contrast "+metrics.contrast);
    assert(metrics.dock-metrics.composer>=0 && metrics.dock-metrics.composer<=24,JSON.stringify(metrics));
    const more=p.locator(".os-mobile-more summary");
    const palette=p.locator(".appearance-control__trigger:visible");
    await palette.tap();
    await p.locator('.appearance-panel:popover-open .appearance-panel__color').first().waitFor();
    await p.locator(".appearance-panel__close:visible").tap();
    await more.tap();
    await p.locator(".os-mobile-more__items").getByRole("button",{name:"빠른 작업",exact:true}).tap();
    await p.getByRole("dialog",{name:/빠른 작업/}).waitFor();
    await p.keyboard.press("Escape");
    await p.waitForFunction(()=>document.activeElement?.matches(".os-mobile-more summary"));
    await history.press("Enter");
    await p.locator(".assistant-history__list:visible").waitFor();
    assert.equal(await p.locator(".mobile-assistant-header:visible").count(),0);
    assert(await p.evaluate(()=>window.__JIMIN_OS_ANDROID_BACK__()));
    await start.waitFor();
    await p.waitForFunction(()=>document.activeElement?.id==="home-chat-history");
    const mode=p.getByRole("switch",{name:"AI 비서 홈"});
    await mode.tap();
    await p.locator('.home-page[data-home-appearance="classic"]').waitFor();
    assert.equal(await history.count(),1,"classic keeps its original history control");
    await mode.tap();
    await start.waitFor();
    if(theme==="light") await shot(p,"phone-light");
    await input.fill("보내지 않은 초안");
    assert.equal(await start.locator("button[type=submit]").first().isEnabled(),true);
    await tap(shortcut("new"));
    assert.equal(await p.getByLabel("요청 종류").inputValue(),"new");
    const allRequests=p.getByRole("button",{name:"전체 목록 보기",exact:true});if(await allRequests.isVisible())await allRequests.tap();
    await p.getByRole("button",{name:"받은 날짜",exact:true}).tap();
    await p.getByRole("button",{name:"목록",exact:true}).tap();
    await tap(back);
    assert.equal(await p.evaluate(()=>document.activeElement.id),"mobile-assistant-new");
    assert.equal(await input.inputValue(),"보내지 않은 초안");
    const ownerTitle=await title.textContent();
    await tap(shortcut("nudge"));
    await p.getByRole("form",{name:"AI 배정안"}).waitFor();
    assert((await p.locator(".home-inflow-review__detail:visible").innerText()).includes(ownerTitle));
    assert(await p.evaluate(()=>window.__JIMIN_OS_ANDROID_BACK__()));
    await p.locator(".home-inflow-review__queue-item:visible").first().waitFor();
    assert(await p.evaluate(()=>window.__JIMIN_OS_ANDROID_BACK__()));
    await start.waitFor();
    await shortcut("completion").press("Enter");
    assert(await p.locator(".completion-reviews:visible").isVisible());
    await tap(back);
    const todayCount=Number(await shortcut("today").locator(".mobile-assistant-shortcut__count").textContent());
    await tap(shortcut("today"));
    assert.equal(await p.locator("#home-today-task-list").getByRole("button",{name:"오늘",exact:true}).getAttribute("aria-pressed"),"true");
    assert.equal(await p.locator("#mobile-task-queue-title small").textContent(),todayCount+"개");
    await tap(back);
    await tap(shortcut("scheduled"));
    await p.locator(".scheduled-inline-report .scheduled-rule:visible").first().waitFor();
    assert.equal(await p.locator("dialog[open]").count(),0);
    await tap(back);
    await tap(p.locator(".os-mobile-nav__assistant"));
    await p.locator("#voice-sheet-title").waitFor();
    await tap(p.locator(".voice-sheet__close"));
    await p.waitForFunction(()=>document.activeElement?.matches(".os-mobile-nav__assistant"));
    await tap(p.locator(".os-mobile-nav__assistant"));
    await p.getByRole("button",{name:"입력으로 이어가기"}).tap();
    await p.locator(".voice-sheet").waitFor({state:"hidden"});
    await p.waitForFunction(()=>document.activeElement?.id==="home-assistant-command");
    // Visual viewport change only, as with a keyboard over an Android WebView.
    await input.focus();
    const vh = Math.max(300,h-320);
    await p.evaluate(height=>{Object.defineProperty(visualViewport,"height",{configurable:true,value:height});visualViewport.dispatchEvent(new Event("resize"));},vh);
    await p.waitForFunction(()=>document.documentElement.dataset.mobileKeyboard==="open");
    await p.waitForFunction(height=>{const e=document.querySelector("#home-assistant-command"),r=e.getBoundingClientRect();
      return r.bottom<=height+1 && r.top>=0 && e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));},vh);
    assert.equal(await input.inputValue(),"보내지 않은 초안");
    if(w===390 && h===844) await p.screenshot({path:path.join(out,"keyboard-"+theme+".png"),clip:{x:0,y:0,width:w,height:vh}});
    console.log("PASS",w,h,theme,JSON.stringify(metrics));
  } finally { await p.close(); }
}

async function verifyAttention(browser) {
  const p = await newPage(browser,390,844,true);
  try {
    await p.goto(preview("assistant","receipt")); await settle(p);
    const nudge=p.locator("#mobile-assistant-nudge");
    await p.waitForFunction(()=>document.querySelector("#mobile-assistant-nudge span")?.textContent==="긴급 오류 확인");
    const title=await nudge.locator("strong").textContent();
    await nudge.tap();
    const form=p.getByRole("form",{name:"AI 배정안"});
    await form.waitFor();
    assert.equal((await p.locator(".home-inflow-review__detail:visible [data-decision-heading]").textContent()).trim(),title);
    await p.evaluate(()=>window.__JIMIN_OS_ANDROID_BACK__());
    await p.getByRole("button",{name:"보고 접기"}).tap();
    // A real refresh after completion should remove the nudge. Supply an
    // approved ordinary high-priority item and the reviewed incident, not an empty inbox.
    await p.evaluate(()=>{
      const original=window.fetch;
      window.fetch=async(u,init)=>{
        const result=await original(u,init);
        if(new URL(u?.url ?? u,location.href).pathname.endsWith("/v1/home") && (!init?.method || init.method==="GET")){
          const data=await result.json(), incident=data.inflow.find(i=>i.urgentBugEvidence);
          if(!incident) throw new Error("expected a verified fixture incident");
          data.inflow=[{...incident,reviewed:true},{...incident,id:"ordinary-urgent-priority",conversationId:"ordinary-urgent-priority",
            suggestedTaskTitle:"로그인 안내 개선",suggestedPriority:3,urgentBugEvidence:null}];
          return Response.json(data);
        }
        return result;
      };
    });
    await p.locator(".os-mobile-more summary").tap();
    await p.locator(".os-mobile-more__items").getByRole("button",{name:"새로고침",exact:true}).tap();
    await p.waitForFunction(()=>document.querySelector("#mobile-assistant-new .mobile-assistant-shortcut__count")?.textContent==="1");
    assert.equal(await nudge.count(),0,"priority alone or a reviewed incident must not interrupt the user");
    await shot(p,"quiet-start");
    console.log("PASS verified urgent → exact detail → reviewed, priority alone stays quiet");
  } finally {await p.close();}
}
(async()=>{
  const b=await engine.launch();
  try {
    await compare(b);
    for(const [w,h,theme] of [[390,844,"dark"],[320,640,"light"],[390,520,"dark"],[320,520,"dark"]]) await exercise(b,w,h,theme);
    await verifyAttention(b);
    const p=await newPage(b,1024,900);
    try {
      await p.goto(new URL("/mobile-assistant-preview.html",base).href);
      await p.frameLocator("iframe").locator("#mobile-assistant-new").waitFor();
    } finally { await p.close(); }
  } finally { await b.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
