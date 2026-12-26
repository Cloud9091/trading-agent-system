const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
(async () => {
  const browser = await chromium.launch({
    headless:true, channel:"chrome",args:["--disable-background-networking","--disable-extensions"]
  });
  try {
    const page=await browser.newPage({viewport:{width:1280,height:920}});
    const outbound=[], errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    await page.route(/^https?:/i,r=>{outbound.push(r.request().url());return r.abort()});
    await page.goto(pathToFileURL(resolve("review.html")).href);
    assert.equal(await page.inputValue("#date"),"2024-12-25");
    const count=await page.evaluate(()=>{
      const fail=[];
      let n=0;
      for (const d of dates){
        jump(d);
        if($('date').value!==d||!$('list').childElementCount||!$('case').hidden)fail.push(d);
        $('scrub').value=490;render();
        if([...$('list').children].some(x=>+x.dataset.t>490*60+59))fail.push("time-"+d);
        n++;
      }
      return {n,fail};
    });
    assert.deepEqual(count,{n:730,fail:[]});
    assert(await page.isDisabled("#next"));
    await page.evaluate(()=>jump("2025-01-29"));
    await page.selectOption('#tier','2');
    await page.evaluate(()=>{$("scrub").value=839;render()});
    assert.doesNotMatch(await page.innerText("#list"),/Reserve issues FOMC statement/i);
    await page.evaluate(()=>{$("scrub").value=840;render()});
    assert.match(await page.innerText("#list"),/Reserve issues FOMC statement/i);
    await page.click("#root");
    assert.equal(await page.evaluate(()=>seeds.length),50);
    assert(await page.isHidden("#normal"));
    await page.click("#nextseed");
    await page.click("#audit");
    assert.equal(await page.evaluate(()=>threads.length),25);
    await page.selectOption("#thread","3");
    assert(await page.isVisible("#chainDates"));
    await page.evaluate(()=>jump("2025-01-27"));
    await page.screenshot({path:"data/preview.png"});
    await page.setViewportSize({width:390,height:844});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
    await page.click("#audit");
    await page.fill('#search','deepseek');
    assert.match(await page.innerText("#list"),/deepseek/i);
    assert.deepEqual(errors,[]);
    assert.deepEqual(outbound,[]);
    console.log('730 dates, cuts, FOMC, roots, audit, local filtering, mobile width, offline OK');
  } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1});
