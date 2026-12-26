const {chromium}=require('playwright-core'),{resolve}=require('node:path'),{pathToFileURL}=require('node:url'),assert=require('node:assert');
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking','--disable-extensions']})
 try {
 const p=await b.newPage(),bad=[]
 p.on('pageerror',x=>bad.push(x.message))
 await p.route('https://**/*',r=>r.abort())
 await p.goto(pathToFileURL(resolve('index.html')).href)
 let read=s=>p.locator('#'+s).innerText()
 assert((await read('stats')).includes('-7.97%'))
 assert.equal(await read('stamp'),'2025-04-08')
 assert((await read('phase')).includes('방어'))
 assert(!await p.locator('#after').isVisible())
 await p.locator('[data-d="2025-12-26"]').click()
 assert((await read('names')).includes('AMD'))
 await p.locator('#details summary').click()
 assert((await read('after')).includes('AMD'))
 for(let w of [375,1200]) {
  await p.setViewportSize({width:w,height:840})
  for (let k of ['hard','hold','hardFixed','market','trend','probe','hardLocal','event','combined']) {
   await p.locator('#rule').selectOption(k)
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
   assert(!/undefined|NaN/.test(await p.locator('body').innerText()))
  }
 }
 await p.locator('#slider').press('End')
 assert((await read('after')).includes('21거래일 미만'))
 await p.locator('#slider').press('Home')
 assert.equal(await read('stamp'),'2024-12-26')
 assert.deepEqual(bad,[])
 console.log('OK: 375px, 1200px, all nine policies, as-of forecast and hidden outcome, timeline endpoints.')
 }finally{await b.close()}
})()
