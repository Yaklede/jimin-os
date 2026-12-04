// Layout audit of a *loopback preview*. Capture a reproducible screen before/after, not production data.
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const engines=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const engine=process.env.LAYOUT_BROWSER||"chromium";
assert(["chromium","webkit"].includes(engine));
const out=process.argv[2];assert(out,"local evidence directory required");fs.mkdirSync(out,{recursive:true});
const base=new URL(process.env.JIMIN_PREVIEW_URL||"http://127.0.0.1:1448/");
assert(["localhost","127.0.0.1"].includes(base.hostname)&&base.protocol==="http:");
base.search="?preview=1&review=assignment-decisions&preview-home=assistant&home-urgency=ordinary";
const settle=async p=>{
  await p.evaluate(async()=>{
    // Some headless WebKit timelines suspend requestAnimationFrame while a
    // native date/select is closing. No indefinite wait on a rendering hint.
    let frame,timer;
    try {
      await Promise.race([new Promise(resolve=>{timer=setTimeout(resolve,650);}), (async()=>{
        await new Promise(resolve=>{frame=requestAnimationFrame(()=>{frame=requestAnimationFrame(resolve);});});
        await Promise.all(document.getAnimations().filter(a=>{
          const end=a.effect?.getComputedTiming().endTime;
          return a.playState==="running" && Number.isFinite(end) && end<=550;
        }).map(a=>a.finished.catch(()=>{})));
      })()]);
    }finally{clearTimeout(timer);cancelAnimationFrame(frame);}
  });
};
const name=(p,n)=>p.getByRole("button",{name:n,exact:typeof n==="string"}).first();
const dimensions=[[320,640],[390,844],[390,520],[820,640],[1024,720],[1440,900]];
// A positive root width check cannot detect the dock or an opaque sibling
// stealing hits. Probe the actual painted controls instead of their wrappers.
function clearance(key){
  const el=s=>document.querySelector(s), rect=e=>e.getBoundingClientRect();
  const number=n=>Math.round(n*10)/10;
  const out={},fail=(condition,message)=>{if(!condition)throw new Error(key+": "+message);};
  const hit=e=>{const r=rect(e);return [[.5,.5],[.2,.25],[.8,.75]].every(([x,y])=>e.contains(document.elementFromPoint(r.x+r.width*x,r.y+r.height*y)));};
  const dock=el(".os-mobile-nav"),phone=dock&&rect(dock).height>0;
  if(phone&&key==="ai"){
    const w=rect(el(".os-workspace")),n=rect(dock),mic=rect(el(".os-mobile-nav__assistant"));
    const buttons=[...dock.querySelectorAll("button")];
    fail(buttons.length===5&&buttons.every(hit),"all four destinations and voice must receive hits");
    fail(mic.width>=64&&mic.height>=64&&mic.top>=n.top&&mic.bottom<=n.bottom,"microphone outside dock");
    fail(w.bottom<=n.top+1,"content extends beneath the dock");
    out.dock={contentBottom:w.bottom,dockTop:n.top,micTop:mic.top,buttonCount:buttons.length};
  }
  if(key==="decision"||key==="decision-edit"){
    const actions=el(".assignment-decision__actions"),tabs=el(".home-page[data-mobile-report] .home-focus-bar")||el(".home-inflow-tabs");
    const reading=el(".home-page[data-mobile-report] .mobile-report-body");
    const scroll=reading|| (phone?el(".os-workspace"):el(".os-content"));
    const sr=rect(scroll),ar=rect(actions);
    out.actions=[number(ar.top),number(ar.bottom)];out.scrollport=[number(sr.top),number(sr.bottom)];
    const single=innerWidth<=1000;
    if(single&&key==="decision" || (phone&&innerWidth===390&&innerHeight===520)){
      fail(rect(tabs).top>=(reading?0:sr.top)-1&&[...tabs.querySelectorAll("button")].filter(b=>rect(b).height>0).every(hit),"tabs under chrome");
    }
    fail(ar.bottom<=sr.bottom+1&&ar.top>=sr.top-1,"approval row clipped");
    fail([...actions.querySelectorAll("button")].filter(b=>!b.disabled).every(hit),"approval row obstructed");
    if(key==="decision-edit"&&phone&&innerWidth===390&&innerHeight===520){
      const selects=[...document.querySelectorAll(".assignment-decision__editor .project-inflow-item__fields > label > select")];
      fail(selects.length>=2&&selects.slice(0,2).every(hit),"first two editing choices not fully operable");
    }
  }
  if(key==="meeting-actions"){
    const buttons=[...el(".meeting-action-card__actions").querySelectorAll("button")];
    for(const b of buttons) fail(rect(b).height>=44&&b.scrollWidth<=b.clientWidth+1&&hit(b),"wrapped or blocked meeting action "+b.textContent);
    out.panelWidth=number(rect(el(".meeting-action-card")).width);
  }
  if(key==="appearance"&&phone){
    const panel=rect(el(".appearance-panel"));fail(panel.bottom<=rect(dock).top+1,"palette over dock");out.panelBottom=number(panel.bottom);
  }
  if(key==="calendar-week-end"){
    const scroll=el(".planning-week__scroll"),last=[...scroll.querySelectorAll(".planning-week__date")].at(-1);
    fail(last&&rect(last).right<=rect(scroll).right+2,"last calendar day is unreachable");
  }
  if(key==="conversation"){
    const back=[...document.querySelectorAll(".assistant-page button")].filter(e=>(e.getAttribute("aria-label")||e.textContent).includes("대화 목록으로 돌아가기")&&rect(e).height);
    fail(back.length===1&&hit(back[0]),"back action absent, duplicated or covered");
    const tr=el(".assistant-transcript");
    if(phone&&innerHeight===520)fail(rect(tr).height>=120,"short phone transcript reduced to a single line");
    const compose=el(".assistant-page textarea");fail(hit(compose),"composer covered");
    out.transcriptHeight=number(rect(tr).height);
  }
  return out;
}
// Geometry is a diagnostic candidate, not a defect by itself. An intentionally scrollable region
// or clipped list title is not the same as permanent obstruction by a sibling.
function survey(){
  const visible=e=>e.getClientRects().length&&getComputedStyle(e).visibility!=="hidden"&&!e.closest('[hidden],[aria-hidden="true"],.sr-only');
  const modal=[...document.querySelectorAll('dialog[open],[role="dialog"]')].filter(visible).at(-1);
  const surface=modal||document.querySelector(".os-shell")||document.body;
  const label=e=>(e.getAttribute("aria-label")||e.textContent||"").trim().replace(/\s+/g," ").slice(0,52);
  const cls=e=>e.tagName.toLowerCase()+"."+[...e.classList].slice(0,3).join(".");
  const clipped=[],over=[],overlaps=[],rects=[];
  const doc=document.documentElement,w=doc.clientWidth,h=innerHeight;
  const rightmost=[...surface.querySelectorAll("*")].filter(e=>!e.closest('svg')&&visible(e)).map(e=>[e,e.getBoundingClientRect()]).filter(([e,r])=>r.width>4&&r.right>w+1).sort((a,b)=>b[1].right-a[1].right).slice(0,4).map(([e,r])=>[cls(e),Math.round(r.right),label(e)]);
  for(const el of surface.querySelectorAll('button,summary,[role="tab"],input:not([type=hidden]),textarea,select,a[href]')){
    if(!visible(el)||el.closest('.sr-only, details:not([open]) > :not(summary),[inert]'))continue;
    const r=el.getBoundingClientRect();if(r.width<2||r.height<2)continue;
    if(el.scrollWidth>el.clientWidth+2&&el.clientWidth>0&&!['INPUT','SELECT','TEXTAREA'].includes(el.tagName))
      clipped.push([cls(el),label(el),el.scrollWidth-el.clientWidth]);
    if(r.left< -2||r.right>w+2)over.push([cls(el),label(el),Math.round(r.left),Math.round(r.right)]);
    if(r.top<0||r.bottom>h||r.left<0||r.right>w||el.closest("label"))continue;
    if(!['BUTTON','SUMMARY','A'].includes(el.tagName)&&el.getAttribute("role")!=="tab")continue;
    for(const [other,b] of rects){
      if(el.contains(other)||other.contains(el))continue;
      const dx=Math.min(r.right,b.right)-Math.max(r.left,b.left),dy=Math.min(r.bottom,b.bottom)-Math.max(r.top,b.top);
      if(dx>3&&dy>5&&dx*dy>Math.min(r.width*r.height,b.width*b.height)*0.14)
        overlaps.push([cls(other),label(other),cls(el),label(el),Math.round(dx),Math.round(dy)]);
    }rects.push([el,r]);
  }
  const workspaceX=[...document.querySelectorAll(".os-workspace,.os-content")].filter(visible)
    .map(e=>Math.max(0,e.scrollWidth-e.clientWidth));
  return {docWidth:doc.scrollWidth,w,workspaceX,clipped,over,overlaps,rightmost};
}
async function run(browser,width,height){
  const id=width+"x"+height,dir=path.join(out,id);fs.mkdirSync(dir,{recursive:true});
  const ctx=await browser.newContext({viewport:{width,height},screen:{width,height},hasTouch:width<=820,isMobile:width<=540,
    deviceScaleFactor:1,reducedMotion:"reduce",timezoneId:"Asia/Seoul",locale:"ko-KR"});
  const p=await ctx.newPage();p.setDefaultTimeout(2100);
  await p.clock.setFixedTime(new Date("2026-12-02T15:00:00+09:00"));const report={},errors=[];
  p.on("pageerror",e=>errors.push(e.message));
  await p.route("**/*",r=>{const u=new URL(r.request().url());return u.origin===base.origin&&!u.pathname.startsWith("/server/")?r.continue():r.abort();});
  const open=async mode=>{const u=new URL(base);u.searchParams.set("preview-home",mode||"assistant");await p.goto(u.href);await p.locator('#mobile-assistant-new:visible, .home-inflow-review__queue-item:visible').first().waitFor();await p.evaluate(()=>document.fonts.ready);};
  const enterInbox=async()=>{const launcher=p.locator("#mobile-assistant-new");if(await launcher.isVisible()){await launcher.click();const list=name(p,"전체 목록 보기");if(await list.isVisible())await list.click();}};
  const nav=async n=>{let b=p.locator("nav:visible").getByRole("button",{name:n,exact:true}).first();if(!(await b.isVisible())&&["확인·처리 기록","설정"].includes(n)){
    const more=p.locator(".os-mobile-more:visible > summary").first();if(await more.isVisible())await more.click();
    else { const top=p.locator(".appearance-control__trigger:visible").first(); if(await top.isVisible())await top.scrollIntoViewIfNeeded();}
    b=p.locator("nav:visible").getByRole("button",{name:n,exact:true}).first();
  }await b.click();};
  const snap=async key=>{await settle(p);const s=await p.evaluate(survey);report[key]=s;
    await p.screenshot({animations:"disabled",path:path.join(dir,key+".png")});
    s.clearance=await p.evaluate(clearance,key);};
  const scene=async(key,fn)=>{if(process.env.LAYOUT_TRACE)console.log(id,key);try{await fn();await snap(key);}catch(e){report[key]={error:String(e.message).split("\n").slice(0,4).join(" ")};}};
  const close=async()=>{const dialog=p.getByRole("dialog").last();await p.keyboard.press("Escape");if(await dialog.isVisible()){const x=dialog.getByRole("button",{name:/닫기/}).first();if(await x.isVisible())await x.click();}};
  try{
    await open("classic");await snap("classic");
    await open();await snap("ai");
    await scene("history",async()=>{await name(p,"대화 목록").click();await p.locator(".conversation-workspace,.conversation-history,.assistant-workbench").filter({visible:true}).first().waitFor();});
    await scene("conversation",async()=>{await p.locator(".assistant-history__row:visible").first().click();await p.locator(".assistant-page textarea:visible").first().waitFor();
      await p.locator('.assistant-transcript .assistant-message, .assistant-transcript .assistant-thread-panel__empty').first().waitFor({timeout:5000});});
    await open();
    await scene("decision",async()=>{await enterInbox();await p.locator(".home-inflow-review__queue-item:visible").first().click();await name(p,"배정안 수정").waitFor();});
    await scene("decision-edit",async()=>{await name(p,"배정안 수정").click();await p.getByRole("combobox",{name:"담당자",exact:true}).first().waitFor();});
    await scene("decision-edit-end",async()=>{await p.locator(".assignment-decision__editor:visible").evaluate(el=>el.scrollTo(0,el.scrollHeight));});
    await open();await scene("today",async()=>{await name(p,/오늘 할 일/).click();await p.locator(".mobile-task-row__open:visible").first().waitFor();});
    await open();await scene("completion-reports",async()=>{const launch=p.locator("#mobile-assistant-completion");if(await launch.isVisible())await launch.click();else await p.getByRole("tab",{name:/완료 보고/}).click();});
    await scene("existing-updates-select",async()=>{if(await p.locator("#mobile-assistant-new").isVisible()){await enterInbox();await p.getByLabel("요청 종류").selectOption("existing");}else await p.getByRole("tab",{name:/기존 (소식|일감)/}).click();await p.locator(".home-inflow-bulk__trigger:visible").click();});
    await open();
    await scene("inbox-calendar",async()=>{await enterInbox();await name(p,"받은 날짜").click();});
    await scene("scheduled",async()=>{await name(p,/^예약 업무/).click();await p.locator(".scheduled-dialog[open],.scheduled-inline-report:visible").waitFor();});
    await scene("scheduled-edit",async()=>{const d=p.locator(".scheduled-dialog[open],.scheduled-inline-report:visible");await d.getByRole("button",{name:"수정",exact:true}).first().click();await d.getByLabel("예약 이름").waitFor();});
    await open();
    await scene("calendar",async()=>{await nav("일정");await p.locator(".planning-page:visible").waitFor();});
    await scene("calendar-week",async()=>{await name(p,"주").click();});
    await scene("calendar-week-end",async()=>{await p.locator(".planning-week__scroll").evaluate(e=>{e.scrollLeft=e.scrollWidth;});});
    await scene("calendar-day",async()=>{await name(p,"일").click();});
    for(const [tag,n] of [["create-task","할 일 추가하기"],["create-schedule","일정 추가하기"]]){
      await scene(tag,async()=>{await name(p,n).click();await p.getByRole("dialog").waitFor();});await close();
    }
    await scene("projects",async()=>{await nav("프로젝트");await p.locator(".projects-page:visible").waitFor();});
    await scene("project-create",async()=>{await name(p,"프로젝트 만들기").click();await p.getByRole("heading",{name:"새 프로젝트 만들기"}).waitFor();});await close();
    await scene("project-tasks",async()=>{await name(p,/^예시 프로젝트/).click();await p.getByRole("tab",{name:/^일감/}).first().waitFor();});
    for(const [key,tab] of [["project-report",/리포트/],["project-inflow",/대화/],["project-connections",/연결/],["project-history",/기록|완료/]]){
      await scene(key,async()=>{await p.getByRole("tablist",{name:"프로젝트에서 볼 내용"}).getByRole("tab",{name:tab}).click();});
    }
    await scene("meetings",async()=>{await nav("회의");await p.locator(".meetings-page:visible").waitFor();});
    await scene("meeting-actions",async()=>{await p.locator(".meeting-action-card__actions:visible").first().evaluate(e=>e.scrollIntoView({block:"center",behavior:"instant"}));});
    await scene("meeting-form",async()=>{const btn=p.locator(".meetings-page__heading button").first();await btn.click();await p.getByRole("dialog").waitFor();});
    await open();
    await scene("settings",async()=>{await nav("설정");await p.locator(".settings-page:visible").waitFor();});
    await scene("appearance",async()=>{await p.locator(".appearance-control__trigger:visible").first().click();await p.locator('.appearance-control [role="dialog"]:visible').waitFor();});
    await open();
    await scene("activity",async()=>{await nav("확인·처리 기록");await p.locator(".decision-page__heading:visible").waitFor();});
    if(width<=820){await open();await scene("mobile-more",async()=>{await p.locator(".os-mobile-more:visible > summary").click();});}
    report.pageErrors=errors;
    fs.writeFileSync(path.join(dir,"audit.json"),JSON.stringify(report,null,2));
    console.log(id,Object.entries(report).filter(([k,v])=>v.error).map(([k])=>k).join(" | "));
  }finally{await ctx.close();}
}
(async()=>{const b=await engines[engine].launch({headless:true});try{
  const jobs=process.env.LAYOUT_SIZES?dimensions.filter(([w,h])=>process.env.LAYOUT_SIZES.split(",").includes(w+"x"+h)):dimensions;
  const parallel=engine==="webkit"?1:2;
  for(let i=0;i<jobs.length;i+=parallel)await Promise.all(jobs.slice(i,i+parallel).map(([w,h])=>run(b,w,h)));
  for(const [w,h] of jobs){
    const report=JSON.parse(fs.readFileSync(path.join(out,w+"x"+h,"audit.json"),"utf8"));
    assert.deepEqual(report.pageErrors,[],"runtime errors "+w+"x"+h);
    for(const [key,r] of Object.entries(report)){
      if(key==="pageErrors")continue;
      assert(!r.error,w+"x"+h+" "+key+" "+r.error);
      assert.equal(r.docWidth,r.w,w+"x"+h+" "+key+" overflows document");
      assert(r.workspaceX.every(x=>x<=1),w+"x"+h+" "+key+" horizontal workspace overflow");
      assert.deepEqual(r.clipped,[],w+"x"+h+" "+key+" clipped control");
    }
  }
}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
