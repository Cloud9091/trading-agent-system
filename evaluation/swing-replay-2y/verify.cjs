const {chromium} = require('playwright-core'), {pathToFileURL} = require('node:url'), {resolve}=require('node:path'), assert=require('node:assert');
(async()=>{const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking']});
try{
 const p=await browser.newPage(); const errors=[];
 await p.route('https://**/*',r=>r.abort());
 p.on('pageerror',e=>errors.push(e.message));
 await p.goto(pathToFileURL(resolve('index.html')).href);
 assert.equal(await p.locator('#table tr').count(),13);
 assert((await p.locator('#kpi').innerText()).includes('154.6'));
 console.log(await p.locator('#what').innerText(),await p.locator('#move').innerText());
 await p.locator('#mode').selectOption('early');
 assert((await p.locator('#kpi').innerText()).includes('135.5'));
 await p.locator('[data-day="2025-04-03"]').click();
 assert((await p.locator('#move').innerText()).includes('시장 경보 발생'));
 await p.locator('[data-day="2026-12-24"]').click();
 await p.locator('#next').click();
 assert.equal(await p.locator('#date').inputValue(),'2026-12-24');
 await p.locator('#date').fill('2024-12-25');await p.keyboard.press('Tab');
 console.log('day0',await p.locator('#what').innerText());
 for(const width of [1260,390]){await p.setViewportSize({width,height:840});assert(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));}
 assert.equal(errors.length,0);console.log('offline UI OK');}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
