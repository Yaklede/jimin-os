// Compare the physical click targets across an idle → saving → failed → retry cycle.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const [phase,out]=process.argv.slice(2);
assert(["before","after"].includes(phase)&&out);
const url=new URL(process.env.JIMIN_PREVIEW_URL||"http://127.0.0.1:1448/");
assert.equal(url.protocol,"http:");assert(["127.0.0.1","localhost"].includes(url.hostname));
url.search="?preview=1&review=assignment-decisions&preview-home=assistant&home-urgency=ordinary";
const rects=loc=>loc.evaluateAll(els=>els.map(el=>{const {x,y,width,height}=el.getBoundingClientRect();return {x,y,width,height};}));
async function check(browser,width,kind,osLook=false) {
  const ctx=await browser.newContext({viewport:{width,height:844},hasTouch:width<600,isMobile:width<600,
    deviceScaleFactor:1,timezoneId:"Asia/Seoul",locale:"ko-KR"});
  try {
    const p=await ctx.newPage();p.setDefaultTimeout(5000);
    await p.clock.setFixedTime(new Date("2026-12-02T15:00:00+09:00"));
    await p.route("**/*",r=>{const u=new URL(r.request().url());return u.origin===url.origin&&!u.pathname.startsWith("/server/")?r.continue():r.abort();});
    const review=new URL(url);if(osLook){review.searchParams.set("look","os");review.searchParams.set("theme","light");}
    await p.goto(review.href);
    await p.locator("nav:visible").getByRole("button",{name:"일정",exact:true}).first().click();
    const launcher=p.getByRole("button",{name:kind==="task"?"할 일 추가하기":"일정 추가하기",exact:true}).first();
    await launcher.click();const dlg=p.getByRole("dialog");const title=dlg.locator("#planning-create-name");
    await title.fill(kind==="task"?"검수할 정산 일감":"검수할 정산 일정");await p.evaluate(()=>document.fonts.ready);
    await p.evaluate(()=>{
      const fetchOriginal=window.fetch;window.formRequests=0;
      window.fetch=async (url,init)=>{
        if(init?.method==="POST"&&/\/v1\/(?:tasks|schedule-entries)(?:[/?]|$)/.test(String(url))) {
          window.formRequests+=1;
          if(window.formRequests===1){await new Promise(resolve=>{window.releaseForm=resolve;});return Response.json({error:"test_save_unavailable"},{status:503});}
          const payload=JSON.parse(init.body);
          return Response.json({...payload,id:payload.clientMutationId,status:"open",createdAt:new Date().toISOString(),version:1},{status:201});
        }
        return fetchOriginal(url,init);
      };
    });
    await dlg.evaluate(async el=>{
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      await Promise.all(el.getAnimations({subtree:true}).filter(a=>Number.isFinite(a.effect?.getComputedTiming().endTime)).map(a=>a.finished.catch(()=>{})));
    });
    const actions=dlg.locator("footer button");const idle=await rects(actions);
    await p.screenshot({path:path.join(out,`${phase}-${width}-${kind}-dialog.png`)});
    await actions.last().click();await p.waitForFunction(()=>!!window.releaseForm);
    const busy=await rects(actions);assert(await actions.last().isDisabled());
    if(phase==="after"){
      await dlg.locator("form").evaluate(form=>form.requestSubmit());
      assert.equal(await p.evaluate(()=>window.formRequests),1,"second submit while saving");
    }
    await p.evaluate(()=>window.releaseForm());
    await dlg.getByRole("alert").waitFor();
    const failed=await rects(actions);
    assert.equal(await title.inputValue(),kind==="task"?"검수할 정산 일감":"검수할 정산 일정");
    assert(await actions.last().isEnabled());
    if(phase==="after") {
      for(const state of [busy,failed]) for(let i=0;i<idle.length;i++){
        assert(Math.abs(state[i].x-idle[i].x)<=1 && Math.abs(state[i].width-idle[i].width)<=1,JSON.stringify({width,kind,idle,state}));
        assert(state[i].height>=44);
        assert(state[i].y>=0&&state[i].y+state[i].height<=845,"footer below the viewport");
      }
      if(width===390){
        await p.setViewportSize({width,height:520});
        const body=dlg.locator(".work-dialog__body");
        await body.evaluate(el=>{el.scrollTop=el.scrollHeight;});
        await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
        const footer=await rects(actions);
        assert(footer.every(b=>b.y>=0&&b.y+b.height<=521),"save and cancel reachable in a short viewport");
      }
    }
    await actions.last().click();await dlg.waitFor({state:"hidden"});
    assert.equal(await p.evaluate(()=>window.formRequests),2);
    return {kind,width,osLook,idle,busy,failed};
  } finally {await ctx.close();}
}
(async()=>{fs.mkdirSync(out,{recursive:true});const b=await chromium.launch({headless:true});
try{const results=[];for(const w of [390,1280]) for(const k of ["schedule","task"]) results.push(await check(b,w,k));
if(phase==="after") for(const w of [390,1280]) results.push(await check(b,w,"schedule",true));
fs.writeFileSync(path.join(out,phase+"-forms.json"),JSON.stringify(results,null,2));console.log(results.map(({kind,width,idle,busy})=>({kind,width,shift:busy[1].x-idle[1].x})));
}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
