import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEngine, parseIcal, overlap, calendarProvider } from './engine.mjs';
import { makeServer } from './server.mjs';
import { createHmac } from 'node:crypto';

const fixture={start:'2027-01-03',end:'2027-01-10',guests:2,name:'Guest Test',email:'guest@example.com',testConsent:true};
const key='sandbox-webhook-test-only';
function mockStripe(){
 const sessions=new Map(),refunds=new Map(),idem=new Map();let sequence=0;let beforeSave=null,failOnce=false;
 const mock={
   checkout:{sessions:{
     async create(params,o){
       assert.equal(params.mode,'payment');assert.equal(params.ui_mode,'hosted_page');assert.equal(params.adaptive_pricing.enabled,false);
       assert.equal(params.line_items[0].price_data.currency,'eur');assert.ok(!('payment_method_types' in params));
       if(idem.has(o.idempotencyKey))return sessions.get(idem.get(o.idempotencyKey));
       const id='cs_test_'+(++sequence), s={id,livemode:false,mode:'payment',currency:'eur',amount_total:params.line_items[0].price_data.unit_amount,metadata:params.metadata,client_reference_id:params.client_reference_id,payment_status:'unpaid',status:'open',payment_intent:null,url:'https://checkout.stripe.com/c/pay/'+id};
       sessions.set(id,s);idem.set(o.idempotencyKey,id);
       if(failOnce){failOnce=false;throw Error('timeout after Stripe created session');}
       if(beforeSave)await beforeSave(s);
       return {...s};
     },async retrieve(id){assert.ok(sessions.has(id));return {...sessions.get(id)};}
   }},
   refunds:{
     async create(params,o){if(idem.has(o.idempotencyKey))return refunds.get(idem.get(o.idempotencyKey));const id='re_'+(++sequence),r={id,livemode:false,currency:'eur',...params,status:'pending'};refunds.set(id,r);idem.set(o.idempotencyKey,id);return {...r};},
     async retrieve(id){assert.ok(refunds.has(id));return {...refunds.get(id)};}
   },
   webhooks:{constructEvent(raw,sig,secret){if(createHmac('sha256',secret).update(raw).digest('hex')!==sig)throw Error('bad signature');return JSON.parse(raw);}},
   sessions,refundRecords:refunds,idem,markBeforeSave(fn){beforeSave=fn;},timeoutOnce(){failOnce=true;},
   paid(id){Object.assign(sessions.get(id),{status:'complete',payment_status:'paid',payment_intent:'pi_'+id});}
 };
 return mock;
}
function setup(calendar=async()=>[]){
 const stripe=mockStripe();let today='2027-01-01',time=Date.UTC(2027,0,1);const e=makeEngine({stripe,calendar,baseUrl:'http://localhost:8787',now:()=>today,clock:()=>time});
 return {e,stripe,setToday:x=>{today=x;},advance:n=>{time+=n;}};
}
async function event(e,id,type,object,livemode=false){
 const raw=Buffer.from(JSON.stringify({id,type,livemode,data:{object}}));
 return e.webhook(raw,createHmac('sha256',key).update(raw).digest('hex'),key);
}
async function approved(e){const b=await e.request(fixture);e.approve(b.id,{stayCents:125000,verifiedBothChannels:true});return b;}
test('iCal uses exclusive checkout, ignores transparent and rejects recurrence/timestamps',()=>{
 const cal=x=>'BEGIN:VCALENDAR\nBEGIN:VEVENT\n'+x+'\nEND:VEVENT\nEND:VCALENDAR';
 assert.deepEqual(parseIcal(cal('DTSTART;VALUE=DATE:20270103\nDTEND;VALUE=DATE:20270110')),[{start:'2027-01-03',end:'2027-01-10'}]);
 assert.equal(overlap(fixture,{start:'2027-01-10',end:'2027-01-12'}),false);
 assert.deepEqual(parseIcal(cal('STATUS:CANCELLED')),[]);
 assert.throws(()=>parseIcal(cal('DTSTART:20270103T120000Z\nDTEND:20270110')));
 assert.throws(()=>parseIcal(cal('DTSTART:20270103\nDTEND:20270110\nRRULE:FREQ=DAILY')));
});
test('calendar is fail closed when inaccessible',async()=>{const c=calendarProvider({mode:'readonly',bookingUrl:'https://ical.booking.com/v1/export?t=fake',airbnbUrl:'https://www.airbnb.it/fake',fetcher:async()=>new Response('no',{status:503})});await assert.rejects(c(),{status:503});});
test('external overlap and guest limit rejected',async()=>{const {e}=setup(async()=>[{start:'2027-01-03',end:'2027-01-05'}]);await assert.rejects(e.request(fixture),{status:409});await assert.rejects(e.request({...fixture,guests:5}),{status:400});e.close();});
test('request token is private; overlapping approval rejects; no charge before owner approval',async()=>{const {e}=setup();const a=await e.request(fixture),b=await e.request(fixture);assert.throws(()=>e.guest('a'.repeat(43)),{status:404});assert.ok(!JSON.stringify(e.list()).includes(a.code));await assert.rejects(e.checkout(a.code,'stay',true),{status:409});assert.throws(()=>e.approve(a.id,{stayCents:120000}),{status:400});e.approve(a.id,{stayCents:120000,verifiedBothChannels:true});assert.throws(()=>e.approve(b.id,{stayCents:123000,verifiedBothChannels:true}),{status:409});await assert.rejects(e.request(fixture),{status:409});e.close();});
test('checkout creation retried with same durable key after timeout; cannot cancel open session',async()=>{const {e,stripe}=setup();const b=await approved(e);stripe.timeoutOnce();await assert.rejects(e.checkout(b.code,'stay',true));const r=await e.checkout(b.code,'stay',true);assert.equal(r.state,'open');assert.equal(stripe.sessions.size,1);assert.equal((await e.checkout(b.code,'stay',true)).url,r.url);assert.throws(()=>e.cancelUnpaid(b.id,{verifiedNoPayments:true}),{status:409});e.close();});
test('duplicate, out-of-order and unpaid webhook: fresh Stripe state required; separate deposit',async()=>{const {e,stripe}=setup();const b=await approved(e);await assert.rejects(e.checkout(b.code,'deposit'),{status:409});await e.checkout(b.code,'stay',true);const [id]=stripe.sessions.keys();await event(e,'evt_1','checkout.session.completed',{id});assert.equal(e.guest(b.code).stayState,'open');stripe.paid(id);await event(e,'evt_2','checkout.session.async_payment_succeeded',{id});await event(e,'evt_2','checkout.session.completed',{id});await event(e,'evt_3','checkout.session.async_payment_failed',{id});assert.equal(e.guest(b.code).stayState,'paid');assert.equal((await e.checkout(b.code,'stay',true)).state,'paid');await e.checkout(b.code,'deposit');const dep=[...stripe.sessions.keys()][1];assert.equal(stripe.sessions.get(dep).amount_total,50000);assert.throws(()=>e.confirm(b.id,{verifiedBothChannels:true}),{status:409});stripe.paid(dep);await event(e,'evt_4','checkout.session.completed',{id:dep});assert.equal(e.guest(b.code).state,'paid');e.confirm(b.id,{verifiedBothChannels:true});assert.equal(e.guest(b.code).state,'confirmed');await assert.rejects(e.refundDeposit(b.id,{inspected:true}),{status:409});e.close();});
test('webhook can arrive before checkout create response; late response does not reverse payment',async()=>{const {e,stripe}=setup();const b=await approved(e);stripe.markBeforeSave(async s=>{stripe.paid(s.id);await event(e,'evt_early','checkout.session.completed',{id:s.id});});const r=await e.checkout(b.code,'stay',true);assert.equal(r.state,'paid');assert.equal(stripe.sessions.size,1);e.close();});
test('invalid signature, wrong amount and live event do not confirm payment',async()=>{const {e,stripe}=setup();const b=await approved(e);await e.checkout(b.code,'stay',true);const [id]=stripe.sessions.keys();await assert.rejects(e.webhook(Buffer.from('{}'),'wrong',key),{status:400});await assert.rejects(event(e,'evt_l','checkout.session.completed',{id},true),{status:400});stripe.paid(id);stripe.sessions.get(id).amount_total=1;await assert.rejects(event(e,'evt_wrong','checkout.session.completed',{id}));assert.equal(e.guest(b.code).stayState,'open');e.close();});
test('refund only after checkout date and confirmation, duplicate refund uses same ID',async()=>{const {e,stripe,setToday}=setup();const b=await approved(e);
 for(const kind of ['stay','deposit']){await e.checkout(b.code,kind,true);const id=[...stripe.sessions.keys()].at(-1);stripe.paid(id);await event(e,'evt_'+kind,'checkout.session.completed',{id});}
 e.confirm(b.id,{verifiedBothChannels:true});setToday('2027-01-10');assert.equal((await e.refundDeposit(b.id,{inspected:true})).state,'pending');assert.equal(stripe.refundRecords.size,1);
 const id=[...stripe.refundRecords.keys()][0];stripe.refundRecords.get(id).status='succeeded';await event(e,'evt_r','refund.updated',{id});await event(e,'evt_r','refund.updated',{id});assert.equal((await e.refundDeposit(b.id,{inspected:true})).state,'succeeded');assert.equal(stripe.refundRecords.size,1);e.close();});
test('expired checkout allows only explicit unpaid cancellation; approved hold stays active otherwise',async()=>{const {e,stripe}=setup();const b=await approved(e);await e.checkout(b.code,'stay',true);const [id]=stripe.sessions.keys();stripe.sessions.get(id).status='expired';await event(e,'evt_exp','checkout.session.expired',{id});assert.equal(e.guest(b.code).stayState,'expired');assert.equal((await e.availability()).occupied.length,1);e.cancelUnpaid(b.id,{verifiedNoPayments:true});assert.equal((await e.availability()).occupied.length,0);e.close();});
test('owner can block dates and unblock manually',async()=>{const {e}=setup();const b=e.block(fixture);await assert.rejects(e.request(fixture),{status:409});e.unblock(b.id);assert.equal((await e.request(fixture)).state,'requested');e.close();});
test('unknown outcome older than idempotency lifetime cannot create a duplicate',async()=>{const {e,stripe,advance}=setup();const b=await approved(e);stripe.timeoutOnce();await assert.rejects(e.checkout(b.code,'stay',true));advance(23*60*60*1000);await assert.rejects(e.checkout(b.code,'stay',true),{status:409});assert.equal(stripe.sessions.size,1);e.close();});
test('HTTP server serves UI, denies unauthorized and cross-origin owner access',async()=>{
 const {e}=setup();const admin='a'.repeat(40),server=makeServer({engine:e,adminKey:admin,origin:'http://localhost:8787',webhookSecret:key});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 try{const home=await fetch(base);assert.equal(home.status,200);assert.match(await home.text(),/Soft Wow Cabin/);assert.match(home.headers.get('content-security-policy'),/frame-ancestors 'none'/);assert.equal((await fetch(base+'/api/availability')).status,200);
 const post=(path,data,headers={})=>fetch(base+'/api/'+path,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(data)});
 assert.equal((await post('admin/list',{})).status,401);assert.equal((await post('admin/list',{}, {authorization:'Bearer '+admin,origin:'https://invalid.example'})).status,403);
 assert.equal((await post('admin/list',{}, {authorization:'Bearer '+admin})).status,200);
 const req=await post('request',fixture);assert.equal(req.status,200);const b=await req.json();assert.equal((await post('guest',{code:b.code})).status,200);
 }finally{await new Promise(resolve=>server.close(resolve));e.close();}
});

test('quote acceptance required; owner and guest outbox is test-only',async()=>{const {e}=setup();const b=await approved(e);await assert.rejects(e.checkout(b.code,'stay'),{status:400});assert.equal(e.guest(b.code).quoteAccepted,false);await e.checkout(b.code,'stay',true);assert.equal(e.guest(b.code).quoteAccepted,true);assert.equal(e.list().outbox.length,2);e.close();});
