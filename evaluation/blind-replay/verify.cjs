const {chromium}=require('playwright-core'),{resolve}=require('node:path'),{pathToFileURL}=require('node:url'),assert=require('node:assert');
(async()=>{let b=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking','--disable-extensions']})
try{let p=await b.newPage();let errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.route('https://**/*',r=>r.abort());
 await p.goto(pathToFileURL(resolve('index.html')).href);
 const t=id=>p.locator('#'+id).innerText();
 assert((await t('positions')).includes('MU'));assert((await t('order')).includes('매도'));
 await p.locator('#next').click();assert.equal(await t('positions'),'현금');assert((await t('legend')).includes('-2.82%'));
 await p.getByText('05/07',{exact:true}).click();assert((await t('order')).includes('복귀'));
 await p.locator('#next').click();assert.equal(await p.locator('#positions span').count(),10);
 await p.locator('#kind').selectOption('2');await p.getByText('06/06',{exact:true}).click();assert((await t('legend')).includes('+7.86%'));
 for(const width of [375,1280]){await p.setViewportSize({width,height:855});assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))}
 await p.getByText('마지막 날',{exact:true}).click();assert(await p.locator('#next').isDisabled());
 await p.locator('#day').fill('2024-12-25');await p.keyboard.press('Tab');assert(await p.locator('#prev').isDisabled());
 assert.deepEqual(errors,[]);console.log('weekend, gap, recovery, chart, desktop/mobile widths, endpoints passed')
}finally{await b.close()}})()
