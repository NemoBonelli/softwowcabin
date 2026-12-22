const { chromium }=require('playwright');
const { spawn }=require('node:child_process');
const assert=require('node:assert/strict');
(async()=>{
 const admin='a'.repeat(40);
 const {mkdtempSync,rmSync}=require('node:fs');const dir=mkdtempSync('/tmp/swc-ui-');
 const server=spawn(process.execPath,['server.mjs'],{cwd:__dirname,env:{...process.env,PORT:'8789',ADMIN_KEY:admin,DB_PATH:dir+'/data.sqlite',CALENDAR_MODE:'demo',STRIPE_TEST_KEY:'',BASE_URL:'http://localhost:8789'}});
 let browser;
 try{
  await new Promise((resolve,reject)=>{server.stdout.on('data',d=>{if(d.toString().includes('listening'))resolve();});server.on('exit',c=>reject(Error('server exited '+c)));setTimeout(()=>reject(Error('server timeout')),8000).unref();});
  browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox']});
  const page=await browser.newPage({viewport:{width:1360,height:950}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://localhost:8789/');await page.locator('#calendarNote').waitFor();
  await page.waitForFunction(()=>document.querySelector('#calendarNote').textContent.includes('dimostrativi'));
  const d=await page.locator('#start').getAttribute('min');
  const end=new Date(Date.parse(d+'T00:00:00Z')+2*86400000).toISOString().slice(0,10);
  await page.locator('#start').fill(d);await page.locator('#end').fill(end);await page.locator('#name').fill('Guest Test');await page.locator('#email').fill('guest@example.com');await page.locator('#consent').check();await page.locator('#requestForm button.primary').click();await page.waitForFunction(()=>document.querySelector('#guestStatus').textContent.includes('Da valutare'));
  await page.locator('#ownerToggle').click();await page.locator('#adminKey').fill(admin);await page.locator('#adminForm button').click();await page.getByRole('button',{name:'Approva preventivo'}).waitFor();await page.getByPlaceholder('Totale soggiorno in euro').fill('1200');await page.locator('#adminList input[type=checkbox]').check();await page.getByRole('button',{name:'Approva preventivo'}).click();await page.waitForFunction(()=>document.querySelector('#adminList').textContent.includes('Approvata'));
  await page.locator('#lookupForm button').click();await page.waitForFunction(()=>document.querySelector('#guestStatus').textContent.includes('Approvata'));assert.equal(await page.locator('#payStay').isVisible(),true);await page.locator('#acceptQuote').check();
  await page.locator('#payStay').click();await page.waitForFunction(()=>document.querySelector('#guestStatus').textContent.includes('Stripe Sandbox non configurato'));
  await page.locator('#ownerToggle').click();await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:'/tmp/swc-desktop.png',fullPage:false});
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:'/tmp/swc-mobile.png',fullPage:true});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
  assert.deepEqual(errors,[]);console.log('PASS browser: request, approval, quote, Stripe unconfigured fails closed, responsive mobile, no JS errors');
 }finally{if(browser)await browser.close();server.kill();rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exit(1);});
