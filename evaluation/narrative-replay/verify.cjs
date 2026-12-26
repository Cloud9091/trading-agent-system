const {chromium}=require('playwright-core'),{resolve}=require('node:path'),{pathToFileURL}=require('node:url'),assert=require('node:assert');
(async()=>{const b=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking','--disable-extensions']});
try{let p=await b.newPage(),bad=[];p.on('pageerror',x=>bad.push(x.message));
await p.route('https://**/*',r=>r.abort());await p.goto(pathToFileURL(resolve('index.html')).href);
let read=async s=>p.locator('#'+s).innerText(),go=async d=>p.locator('[data-day="2025-'+d+'"]').click();
assert((await read('counts')).includes('열세 6'));assert((await read('evidence')).includes('Bloomberg'));
await go('01-26');assert((await read('status')).includes('휴장일'));assert((await read('order')).includes('축소'));
await go('01-27');assert((await read('legend')).includes('-3.31%'));
await go('02-06');assert((await read('fill')).includes('1/3'));await go('02-24');assert((await read('order')).includes('축소'));
await go('05-08');assert((await read('fill')).includes('100%'));await go('06-06');assert((await read('legend')).includes('+7.62%'));
await p.locator('#rule').selectOption('allegation');assert((await read('legend')).includes('-8.99%'));
await p.locator('#account').selectOption('swing');assert((await read('legend')).includes('-5.07%'));
for(let width of [375,1160]){await p.setViewportSize({width,height:840});assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))}
assert.deepEqual(bad,[]);console.log('Verified 2 viewport widths, evidence, weekend decisions, fills, event-day and final NAV for account and rule switches.')
}finally{await b.close()}})()
