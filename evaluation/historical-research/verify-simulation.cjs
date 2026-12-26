const assert = require("node:assert/strict");
const {resolve} = require("node:path");
const {pathToFileURL} = require("node:url");
const {chromium} = require("playwright-core");
(async()=>{
  const browser=await chromium.launch({headless:true,channel:"chrome",args:["--disable-background-networking","--disable-extensions"]});
  try {
    const page=await browser.newPage({viewport:{width:1240,height:965}});
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.on("console",m=>{if(m.type()==="error")errors.push(m.text())});
    await page.goto(process.argv[2]||pathToFileURL(resolve("simulation.html")).href);
    await page.waitForSelector("#hero h2",{timeout:7000});
    if(process.env.CAPTURE)await page.screenshot({path:"simulation-wide.png"});
    const count=await page.evaluate(()=>{
      let checks=0;
      for(const field of $("group").children) {
        field.click();
        for(const cap of $("count").children) {
          cap.click();
          for(const period of $("horizon").children) {
            period.click();
            const {group,count,horizon}=cfg;
            data[group][count+"-"+horizon].forEach((s,k)=>{
              const actual=points.map(p=>state(p,k));
              if(actual.filter(x=>x===0).length!==s.hit || actual.filter(comparable).length!==s.mature-s.unknown || actual.filter(x=>x===3).length!==s.pending)throw Error(JSON.stringify(cfg));
              checks++;
            });
          }
        }
      }
      return checks;
    });
    assert.equal(count,60);
    await page.locator("#timeline button").last().click();
    assert.equal(await page.inputValue("#point"),"100");
    assert.match(await page.innerText("#case"),/기간 미완료/);
    await page.click("#prev");
    assert.equal(await page.inputValue("#point"),"99");
    await page.setViewportSize({width:375,height:820});
    await page.reload();
    await page.waitForSelector("#hero h2");
    if(process.env.CAPTURE)await page.screenshot({path:"simulation-mobile.png"});
    await page.click("#diff");
    await page.locator("summary").first().click();
    assert.equal(await page.locator("#fields tbody tr").count(),3);
    for(const w of [320,375,768,1120]){
      await page.setViewportSize({width:w,height:800});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"overflow "+w);
    }
    assert.deepEqual(errors,[]);
    console.log(count,"series, day selection, four widths and field report OK");
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
