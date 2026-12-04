// Real rendering frames and navigation geometry on isolated localhost preview data.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const out = process.argv[2];
assert(out, "Pass a local directory for review evidence");
const url = new URL(process.env.JIMIN_PREVIEW_URL || "http://127.0.0.1:1448/");
assert.equal(url.protocol, "http:");
assert(["127.0.0.1","localhost"].includes(url.hostname));
url.search = "?preview=1&review=assignment-decisions&preview-home=assistant&home-urgency=ordinary";
fs.mkdirSync(out,{recursive:true});
const rows = p => p.locator(".home-inflow-review__queue-item:visible");
const twoFrames = p => p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
async function setup(browser, width, height, reducedMotion, record=false) {
  const viewport={width,height};
  const context=await browser.newContext({viewport,deviceScaleFactor:1,hasTouch:width<600,isMobile:width<600,
    locale:"ko-KR",timezoneId:"Asia/Seoul",reducedMotion,
    ...(record ? {recordVideo:{dir:out,size:viewport}} : {})});
  const page=await context.newPage();
  await page.clock.setFixedTime(new Date("2026-12-02T15:00:00+09:00"));
  page.setDefaultTimeout(5000);
  await page.route("**/*",r=>{const u=new URL(r.request().url());
    return u.origin===url.origin && !u.pathname.startsWith("/server/") ? r.continue():r.abort();});
  await page.goto(url.href);
  if (width<=720) await page.locator("#mobile-assistant-new").tap();
  await rows(page).first().waitFor();
  await page.evaluate(()=>document.fonts.ready);
  return {context,page};
}
async function navigation(browser,width,height) {
  const {context,page}=await setup(browser,width,height,"reduce");
  try {
    const more=page.getByRole("button",{name:/나머지.*보기/}).first();
    await more.click();
    const row=rows(page).nth(9);
    await row.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
    await twoFrames(page);
    const y1=await row.evaluate(el=>el.getBoundingClientRect().y);
    const id=await row.getAttribute("data-decision-row");
    if(width<600) await row.tap(); else await row.press("Enter");
    const detail=page.locator(".home-inflow-review__detail:visible");
    await detail.locator("[data-decision-heading]").waitFor();
    await detail.getByRole("button",{name:width<=1000?"요청 목록으로":"상세 닫기",exact:true}).click();
    await twoFrames(page);
    const y2=await row.evaluate(el=>el.getBoundingClientRect().y);
    assert.equal(await row.getAttribute("data-decision-row"),id);
    assert(await row.evaluate(el=>document.activeElement===el));
    assert(Math.abs(y2-y1)<=2,`lost reading position at ${width}×${height}: ${y1} -> ${y2}`);
    return {width,height,returnTop:y2,positionDelta:y2-y1};
  } finally { await context.close(); }
}
async function profile(summary) {
  return summary.evaluate(async el=>{
    const holder=el.parentElement, icon=el.querySelector("svg");
    const samples=[]; const t=performance.now();
    const sample=()=>samples.push({ms:Math.round(performance.now()-t),
      height:Math.round(holder.getBoundingClientRect().height),
      transform:getComputedStyle(icon).transform});
    sample(); el.click();
    await new Promise(resolve=>{const frame=()=>{sample(); if(performance.now()-t<310) requestAnimationFrame(frame);else resolve();};requestAnimationFrame(frame);});
    return samples;
  });
}
async function record(browser,width,mode) {
  const {context,page}=await setup(browser,width,844,mode,true);
  const video=page.video(),data={width,mode}; const handset=width<600;
  const press=loc=>handset?loc.tap():loc.press("Enter");
  const pause=t=>page.waitForTimeout(t); // Editorial hold for a human-readable video; never used to gate application state.
  try {
    await pause(650);
    await press(rows(page).filter({hasText:"관리자 검색 필터 개선"}).first());
    const sheet=page.locator(".home-inflow-review__detail:visible [data-decision-sheet]");
    const edit=sheet.getByRole("button",{name:"배정안 수정",exact:true});
    await edit.waitFor(); await pause(750);
    await press(edit);
    const assignee=sheet.getByRole("combobox",{name:"담당자",exact:true});
    await assignee.waitFor(); assert(await assignee.evaluate(el=>el===document.activeElement)); await pause(550);
    await assignee.selectOption("김경주"); await pause(450);
    await page.keyboard.press("Escape"); await edit.waitFor();
    assert(await edit.evaluate(el=>el===document.activeElement)); await pause(550);
    const disclosure=sheet.locator("summary[data-plan-disclosure]").filter({hasText:"Chat"}).first();
    data.open=await profile(disclosure);await pause(550);
    data.close=await profile(disclosure);await pause(350);
    for(const [direction,frames] of Object.entries({open:data.open,close:data.close})) {
      const heights=new Set(frames.map(f=>f.height)); const range=Math.abs(frames[0].height-frames.at(-1).height);
      assert(range>40,direction+" must visibly change height");
      if(mode==="reduce") assert.equal(heights.size,2,direction+" should have no intermediate movement");
      else assert(heights.size>=3,direction+" should show intermediate states");
    }
    await page.evaluate(()=>{const original=window.fetch; window.sentForReview=0;
      window.fetch=async (input,init)=>{
        if(String(input).endsWith("/decision") && init?.method==="POST"){
          window.sentForReview+=1;await new Promise(resolve=>{window.continueReview=resolve;});
        }
        return original(input,init);
      };});
    await page.evaluate(()=>{
      window.reviewAnchors=[];
      const from=performance.now();
      const take=()=>{
        const heading=document.querySelector(".home-inflow-review__detail [data-decision-heading]");
        const desk=document.querySelector("[data-assistant-state]");
        if(heading) window.reviewAnchors.push([Math.round(performance.now()-from),Math.round(heading.getBoundingClientRect().y),
          document.scrollingElement.scrollTop, document.scrollingElement.scrollHeight,desk.dataset.assistantState]);
        if(performance.now()-from<1650) requestAnimationFrame(take);
      };take();
    });
    await press(sheet.locator("form.project-inflow-item__promote button[type=submit]"));
    await page.waitForFunction(()=>!!window.continueReview);
    const receipt=sheet.locator(".request-execution");
    await receipt.waitFor(); await pause(950);
    await page.evaluate(()=>window.continueReview());
    await receipt.getByText("등록 완료",{exact:true}).waitFor();
    data.confirmed=await receipt.innerText(); data.sends=await page.evaluate(()=>window.sentForReview);
    assert.equal(data.sends,1);
    await pause(1100);
    data.anchors=await page.evaluate(()=>window.reviewAnchors);
    const baseline=data.anchors[0][1];
    const positions=[...new Set(data.anchors.map(([,top])=>top))];
    assert(data.anchors.every(([,top])=>Math.abs(top-baseline)<=2),
      `request heading jumped during registration/delivery at ${width}px: ${positions.join(" → ")}`);
    return data;
  } finally {
    await context.close(); await video.saveAs(path.join(out,`walk-${width}-${mode}.webm`)); await video.delete();
  }
}
(async()=>{
  const browser=await chromium.launch({headless:true});
  try {
    const navigationResults=[];
    for(const [w,h] of [[390,844],[390,667],[820,844],[1280,844]]) navigationResults.push(await navigation(browser,w,h));
    fs.writeFileSync(path.join(out,"reading-position.json"),JSON.stringify(navigationResults,null,2));
    for(const [w,m] of [[390,"no-preference"],[390,"reduce"],[1280,"no-preference"]]){
      const evidence=await record(browser,w,m);
      fs.writeFileSync(path.join(out,`frames-${w}-${m}.json`),JSON.stringify(evidence,null,2));
      console.log(w,m,evidence.open.map(f=>f.height),evidence.sends);
    }
    console.log(navigationResults);
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
