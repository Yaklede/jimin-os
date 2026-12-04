// Same seeded conversations and clock in the unmodified and decision-first builds.
// Requires an explicit loopback Vite design preview. Never talks to a real API.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const [phase, directory] = process.argv.slice(2);
assert(["before", "after"].includes(phase) && directory, "before|after output-directory");
const url = new URL(process.env.JIMIN_PREVIEW_URL || "http://127.0.0.1:1448/");
assert(url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname));
url.search = "?preview=1&review=assignment-decisions&preview-home=assistant";
fs.mkdirSync(directory, { recursive: true });
const sample = ["관리자 검색 필터 개선", "로그인 안내 문구 개선"];
const rect = locator => locator.evaluate(el => {
  const {x, y, height, width, bottom} = el.getBoundingClientRect();
  return {x,y,height,width,bottom};
});
(async () => {
  const browser = await chromium.launch({headless:true});
  try {
    for (const width of [1280,390]) {
      const ctx = await browser.newContext({viewport:{width,height:844}, deviceScaleFactor:1,
        hasTouch:width===390, isMobile:width===390, locale:"ko-KR", timezoneId:"Asia/Seoul",
        reducedMotion:"reduce"});
      const page = await ctx.newPage();
      await page.clock.setFixedTime(new Date("2026-12-02T15:00:00+09:00"));
      await page.route("**/*", route => {
        const target = new URL(route.request().url());
        if (target.protocol === "http:" && target.origin === url.origin && !target.pathname.startsWith("/server/")) return route.continue();
        return route.abort();
      });
      const errors=[];
      page.on("pageerror",e=>errors.push(e.message));
      const shot = name => page.screenshot({animations:"disabled",path:path.join(directory,phase+"-"+width+"-"+name+".png")});
      const list = page.locator(".home-inflow-review__queue-item:visible");
      const open = async name => {
        const row = list.filter({hasText:name}).first();
        if(width===390) await row.tap(); else await row.press("Enter");
        await page.locator(".home-inflow-review__detail:visible form.project-inflow-item__promote").waitFor();
      };
      for(const key of ["classic","assistant"]){
        const address = new URL(url); address.searchParams.set("preview-home",key);
        await page.goto(address.href);
        await list.first().waitFor();
        await page.evaluate(()=>document.fonts.ready);
        await shot(key==="classic"?"classic":"list");
        if(key==="classic" && phase==="after") assert(
          fs.readFileSync(path.join(directory,"before-"+width+"-classic.png")).equals(fs.readFileSync(path.join(directory,"after-"+width+"-classic.png"))),
          "classic home pixels changed for "+width,
        );
      }
      const rows=await list.locator(".home-inflow-review__queue-title").allTextContents();
      const first=await rect(list.first());
      const when=await list.locator("time").evaluateAll(els=>els.map(el=>el.dateTime));
      const snapshots={rows,when,first,details:{}};
      assert.deepEqual(rows.slice(0,2),sample);
      const baselinePath=path.join(directory,"before-"+width+".json");
      if(phase==="after"){
        const baseline=JSON.parse(fs.readFileSync(baselinePath,"utf8"));
        assert.deepEqual({rows,when},{rows:baseline.rows,when:baseline.when});
        assert.match(await list.nth(0).innerText(),/판단 필요/);
        assert.match(await list.nth(1).innerText(),/승인 가능/);
      }
      for(const [index,title] of sample.entries()){
        if(index){
          const back=page.getByRole("button",{name:/^(요청 목록으로|상세 닫기)$/});
          if(await back.isVisible()) await back.click();
        }
        await open(title);
        const detail=page.locator(".home-inflow-review__detail:visible");
        const form=detail.locator("form.project-inflow-item__promote");
        const edit = form.getByRole("button",{name:"배정안 수정",exact:true});
        const approve = form.locator("button[type=submit]");
        const bounds={edit:await rect(edit),approve:await rect(approve)};
        if(phase==="after"){
          const evidence=form.locator(".assignment-decision__basis");
          bounds.basis=await rect(evidence);
          bounds.proposal=await rect(form.locator(".request-plan-summary > dl"));
          const limit = await page.evaluate(()=> Math.min(innerHeight, ...Array.from(document.querySelectorAll('.os-mobile-nav, .mobile-bottom-nav, .os-bottom-nav')).filter(e=>e.getClientRects().length).map(e=>e.getBoundingClientRect().top)));
          if(width===390) for(const box of Object.values(bounds)){
            assert(box.y>=0 && box.bottom<=limit, JSON.stringify({width,title,limit,bounds}));
          }
          // Visible geometry alone is insufficient when a sticky bar overlays the target.
          for(const button of [edit,approve]) assert(await button.evaluate(el=>{
            const r=el.getBoundingClientRect();
            return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
          }));
          if(width===1280) assert((await rect(list.first())).x < (await rect(form)).x);
          if(index===1) assert(await approve.isEnabled());
          assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        }
        snapshots.details[title]=bounds;
        await shot(index?"ready":"judgment");
      }
      if(phase==="after"){
        await page.evaluate(()=>{
          const original=window.fetch;
          window.approvals=[];
          window.fetch=(path,opts)=>{
            if(String(path).endsWith("/decision") && opts?.method==="POST") window.approvals.push(JSON.parse(opts.body));
            return original(path,opts);
          };
        });
        const back=page.getByRole("button",{name:width===390?"요청 목록으로":"상세 닫기",exact:true});
        const returnToList=async()=>{if(width===390) await back.tap(); else await back.press("Enter");};
        await returnToList();
        assert(await list.nth(1).evaluate(el=>document.activeElement===el));
        await open(sample[0]);
        const form=page.locator(".home-inflow-review__detail:visible form.project-inflow-item__promote");
        await form.getByRole("button",{name:"배정안 수정"}).click();
        await form.getByRole("combobox",{name:"담당자",exact:true}).selectOption("김경주");
        await form.getByRole("switch",{name:"기한 없이 등록"}).check();
        await form.getByRole("button",{name:"수정 마치기"}).click();
        await returnToList();
        assert.match(await list.first().innerText(),/승인 가능/);
        await open(sample[0]);
        await form.getByText("기한 없음",{exact:true}).waitFor();
        const submit=form.getByRole("button",{name:"승인하고 배정하기",exact:true});
        assert.equal(await page.evaluate(()=>window.approvals.length),0);
        if(width===390) await submit.tap(); else await submit.press("Enter");
        await page.locator(".request-execution:visible").getByText("등록 완료",{exact:true}).waitFor();
        const calls=await page.evaluate(()=>window.approvals);
        assert.equal(calls.length,1);
        assert.equal(calls[0].assigneeName,"김경주"); assert.equal(calls[0].withoutDeadline,true);
      }
      assert.deepEqual(errors,[]);
      fs.writeFileSync(path.join(directory,phase+"-"+width+".json"), JSON.stringify(snapshots,null,2));
      console.log(phase,width,JSON.stringify(snapshots));
      if (phase === "after" && width === 390) {
        // Exercise the same first decision screen with a shorter visible viewport.
        await page.setViewportSize({width, height:667});
        await page.goto(url.href);
        await list.first().waitFor();
        const listCopy = await page.locator(".home-page--focused").innerText();
        await open(sample[1]);
        const sheet = page.locator("[data-decision-sheet]:visible");
        assert(!/\b(undefined|null|payload|endpoint|fetch failed)\b/i.test(listCopy + "\n" + await sheet.innerText()));
        const submit = sheet.getByRole("button", {name:"승인하고 배정하기", exact:true});
        const checkShort = async () => {
          const actual = await submit.evaluate(el => {
            const b = el.getBoundingClientRect();
            return {bottom:b.bottom, width:document.documentElement.scrollWidth,
              visible:el.contains(document.elementFromPoint(b.x+b.width/2, b.y+b.height/2))};
          });
          assert(actual.visible && actual.width === width && actual.bottom <= 667, JSON.stringify(actual));
          return actual.bottom;
        };
        const regular = await checkShort();
        // DOM-only typography stress test, not one of the before/after captures.
        await sheet.locator(":scope > .project-inflow-item__summary > strong").evaluate(el => {
          el.textContent = "실제로 길 수 있는 요청 제목과 상세 요청 번호 ABCD-123457 ".repeat(9);
        });
        await sheet.locator(".assignment-decision__quote > span").evaluateAll(els => {
          for (const el of els) el.textContent = "요청 원문이 길고 여러 문장이 이어지는 근거입니다. ".repeat(20);
        });
        console.log("390×667 visible approval, normal/long content:", regular, await checkShort());
      }
      await ctx.close();
    }
  } finally { await browser.close(); }
})().catch(e=>{ console.error(e);process.exitCode=1; });
