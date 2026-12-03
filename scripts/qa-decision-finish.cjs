// Headless, preview-only walkthrough: no production accounts, HTTP mutations or external assets.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const [phase, output] = process.argv.slice(2);
assert(["before", "after"].includes(phase) && output);
const url = new URL(process.env.JIMIN_PREVIEW_URL || "http://127.0.0.1:1448/");
assert(url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname));
url.search = "?preview=1&review=assignment-decisions&preview-home=assistant&home-urgency=ordinary";
fs.mkdirSync(output, { recursive:true });
const box = el => el.getBoundingClientRect().toJSON();
const label = el => el?.getAttribute("aria-label") ?? el?.textContent?.trim().slice(0,45);
const row = (p, text) => p.locator(".home-inflow-review__queue-item:visible").filter({hasText:text}).first();
const readyTitle = "로그인 안내 문구 개선", missingTitle = "관리자 검색 필터 개선";
async function walk(browser, width) {
  const mobile = width < 600;
  const ctx = await browser.newContext({viewport:{width,height:844}, deviceScaleFactor:1, hasTouch:mobile,
    isMobile:mobile, locale:"ko-KR", timezoneId:"Asia/Seoul", reducedMotion:"no-preference"});
  try {
    const p = await ctx.newPage(); p.setDefaultTimeout(4500);
    await p.clock.setFixedTime(new Date("2026-12-02T15:00:00+09:00"));
    const errors = []; p.on("pageerror",e=>errors.push(e.message));
    await p.route("**/*", r => {
      const u = new URL(r.request().url());
      return u.origin === url.origin && !u.pathname.startsWith("/server/") ? r.continue() : r.abort();
    });
    const shot = scene => p.screenshot({path:path.join(output,phase+"-"+width+"-"+scene+".png"),animations:"disabled"});
    const go = async loc => { if(mobile) await loc.tap(); else await loc.press("Enter"); };
    const active = () => p.locator(":focus").first().evaluate(label);
    const results = {};
    await p.goto(url.href);
    await row(p,readyTitle).waitFor(); await p.evaluate(()=>document.fonts.ready);
    await shot("list");
    const detail = p.locator(".home-inflow-review__detail:visible");
    const sheet = detail.locator("[data-decision-sheet]");
    const edit = sheet.getByRole("button",{name:"배정안 수정",exact:true});
    await go(row(p,missingTitle)); await edit.waitFor();
    await shot("missing");
    results.row = await edit.evaluate(box);
    const approve = sheet.locator("form.project-inflow-item__promote button[type=submit]");
    results.missingApprove = await approve.evaluate(box);
    await go(edit);
    const assignee = sheet.getByRole("combobox",{name:"담당자",exact:true});
    await assignee.waitFor(); results.editFocus = await active();results.editField = await assignee.evaluate(box);
    await shot("edit"); await assignee.selectOption("김경주");
    const collapse = sheet.getByRole("button",{name:/^수정 (접기|마치기)$/});
    await go(collapse); await edit.waitFor(); results.afterEditFocus=await active();
    await go(detail.getByRole("button",{name:mobile || phase==="before"?"요청 목록으로":"상세 닫기",exact:true}));
    results.afterBack = await row(p,missingTitle).evaluate(el=>document.activeElement===el);
    await go(row(p,readyTitle)); await edit.waitFor(); await shot("ready");
    results.readyApprove = await approve.evaluate(box);
    if(phase==="after") {
      assert(results.afterBack,"focus returned to the chosen row");
      assert.equal(results.editFocus,"담당자","editing targets the missing field");
      assert.equal(results.afterEditFocus,"배정안 수정","closing the editor restores its trigger");
      assert(Math.abs(results.readyApprove.x-results.missingApprove.x)<1,"approval lane did not move");
      // Both the header and footer links are native, consistently directed, touch-sized controls.
      const disclosure=sheet.locator("summary[data-plan-disclosure]");
      assert.equal(await disclosure.count(),3);
      const edges=await disclosure.evaluateAll(els=>els.map(el=>{
        const r=el.getBoundingClientRect();const x=el.querySelector('svg').getBoundingClientRect();
        return {height:r.height,edge:x.right};
      }));
      assert(edges.every(e=>e.height>=44 && Math.abs(e.edge-edges[0].edge)<1),JSON.stringify(edges));
    }
    const mock = () => {
      const original=window.fetch;window.demoCalls=[];
      window.fetch=async (address,opts)=>{
        if(String(address).endsWith("/decision") && opts?.method==="POST"){
          window.demoCalls.push(JSON.parse(opts.body));
          await new Promise(resolve=>{window.releaseDemo=resolve;});
        }
        return original(address,opts);
      };
    };
    await p.evaluate(mock); await go(approve);
    const receipt=detail.locator(".request-execution");
    await receipt.waitFor(); await p.waitForFunction(()=>!!window.releaseDemo); await shot("sending");
    await p.evaluate(()=>window.releaseDemo());
    await receipt.getByText("등록 완료",{exact:true}).waitFor();
    await shot("receipt"); assert.equal(await p.evaluate(()=>window.demoCalls.length),1);
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.deepEqual(errors,[]);
    fs.writeFileSync(path.join(output,phase+"-"+width+".json"),JSON.stringify(results,null,2));
    console.log(phase, width, JSON.stringify(results));
  } finally { await ctx.close(); }
}
(async()=>{const browser=await chromium.launch({headless:true});try{
  for(const width of [1280,390]) await walk(browser,width);
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
