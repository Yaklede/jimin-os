// Inspect the painted controls after the *visual* viewport shrinks, without opening
// the user's keyboard or a native app. No messages, recordings or real writes.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const out=process.argv[2];assert(out);fs.mkdirSync(out,{recursive:true});
const origin=new URL(process.env.JIMIN_PREVIEW_URL || "http://127.0.0.1:1448/");
assert(origin.protocol==="http:" && ["127.0.0.1","localhost"].includes(origin.hostname));
async function hit(locator) {
  return locator.evaluate(e=>{const r=e.getBoundingClientRect();return r.height>0&&e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));});
}
async function run(browser,theme) {
  const c=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce",locale:"ko-KR"});
  try {
    const p=await c.newPage();p.setDefaultTimeout(4000);
    p.on("dialog",d=>d.dismiss());
    await p.route("**/*",r=>{const u=new URL(r.request().url());return u.origin===origin.origin&&!u.pathname.startsWith("/server/")?r.continue():r.abort();});
    const url=new URL(origin);url.search="?preview=1&review=assignment-decisions&preview-home=assistant&home-urgency=ordinary&theme="+theme;
    await p.goto(url.href);
    assert.equal(await p.locator("html").getAttribute("data-preview-theme"),theme);
    // Emulate a cutout and gesture inset without changing the emulator or system settings.
    await p.addStyleTag({content:":root {--safe-area-top:24px;--safe-area-bottom:20px}"});
    await p.locator("#mobile-assistant-new").tap();
    await p.locator(".home-inflow-review__queue-item:visible").first().tap();
    const tabs=p.locator(".home-inflow-tabs:visible");
    const bounds=await tabs.boundingBox();assert(bounds.y>=24);
    for(const b of await tabs.getByRole("tab").all())assert(await hit(b));
    await p.getByRole("button",{name:"요청 목록으로",exact:true}).click();
    await p.locator(".mobile-assistant-back").tap();
    await p.getByRole("button",{name:"대화 목록",exact:true}).click();
    await p.locator(".assistant-history__row:visible").first().press("Enter");
    const input=p.locator(".assistant-page textarea:visible");
    await input.fill("보내지 않는 검수 초안");
    // Some WebViews keep innerHeight unchanged: dispatch visualViewport.resize only.
    await p.evaluate(()=>{Object.defineProperty(visualViewport,"height",{configurable:true,value:474});
      visualViewport.dispatchEvent(new Event("resize"));});
    await p.locator('html[data-mobile-keyboard="open"][data-mobile-height="compact"]').waitFor();
    const measure=await p.evaluate(()=>{const r=s=>document.querySelector(s).getBoundingClientRect();
      return {inner:innerHeight,visual:visualViewport.height,shell:r(".os-shell").bottom,transcript:r(".assistant-transcript").height,
        composerBottom:r(".assistant-page textarea").bottom,dockHeight:r(".os-mobile-nav").height};
    });
    assert.equal(measure.inner,844);assert.equal(measure.visual,474);
    assert(measure.shell<=474&&measure.composerBottom<=474&&measure.transcript>=120);
    assert.equal(measure.dockHeight,0);assert(await hit(input));
    const back=p.getByRole("button",{name:"대화 목록으로 돌아가기",exact:true});
    assert.equal(await back.count(),1);assert(await hit(back));
    assert.equal(await input.inputValue(),"보내지 않는 검수 초안");
    await p.screenshot({path:path.join(out,theme+"-keyboard.png"),clip:{x:0,y:0,width:390,height:474}});
    await p.evaluate(()=>{delete visualViewport.height;visualViewport.dispatchEvent(new Event("resize"));});
    await p.locator('html[data-mobile-keyboard="closed"][data-mobile-height="regular"]').waitFor();
    assert(await hit(input));assert(await hit(p.locator(".os-mobile-nav__assistant")));
    await back.press("Enter");await p.locator(".assistant-history__list:visible").waitFor();
    return {theme,...measure};
  } finally {await c.close();}
}
(async()=>{const b=await chromium.launch({headless:true});try{const evidence=[];
  for(const theme of ["dark","light"])evidence.push(await run(b,theme));
  fs.writeFileSync(path.join(out,"visual-viewport.json"),JSON.stringify(evidence,null,2));console.log(evidence);
}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
