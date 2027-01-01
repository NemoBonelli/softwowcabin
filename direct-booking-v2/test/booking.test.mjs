import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store, pricedOffer, isoDay, romeDay } from '../core.mjs';
import { paymentService, checkoutParams, snapshotPayment } from '../payments.mjs';
import { createServer } from '../server.mjs';
import { createServer as createNodeServer } from 'node:http';
const DAY=86400000;
function stay(days=60,nights=7){
  const start=isoDay(Date.parse(romeDay(Date.now()))+days*DAY),end=isoDay(Date.parse(start)+nights*DAY);
  return {requestId:'request-example-1',start,end,guests:2,taxable:2,email:'guest@example.invalid',guestName:'Example guest',stayCents:120000,taxCents:nights*400,calendarReviewed:true,sheetBlocked:true};
}
function signed(store,input=stay()){
  const o=store.create(input);store.ack(o.id);store.sign(o.id,'a'.repeat(64),'dummy test audit reference');return o;
}
function fakeStripe(){
  const sessions=new Map(),keys=new Map();
  let creates=0;
  return {sessions,stats:()=>creates,checkout:{sessions:{
    create:async(p,opt)=>{
      if(keys.has(opt.idempotencyKey))return sessions.get(keys.get(opt.idempotencyKey));
      creates++;
      const id='cs_test_'+creates, amount=p.line_items.reduce((a,x)=>a+x.price_data.unit_amount,0);
      const obj={id,url:'https://checkout.stripe.com/c/pay/'+id,livemode:false,mode:'payment',currency:'eur',amount_total:amount,metadata:p.metadata,status:'open',payment_status:'unpaid',payment_intent:null};
      sessions.set(id,obj);keys.set(opt.idempotencyKey,id);
      return obj;
    },
    retrieve:async id=>structuredClone(sessions.get(id))
  }},webhooks:{constructEvent:(raw,sig)=>{if(sig!=='mock-valid')throw Error('signature');return JSON.parse(raw);}}};
}
function finish(stripe,sid,status='succeeded'){
  const s=stripe.sessions.get(sid);
  s.status='complete';s.payment_status=status==='succeeded'?'paid':'unpaid';
  s.payment_intent={id:'pi_'+sid,livemode:false,currency:'eur',amount:s.amount_total,amount_received:status==='succeeded'?s.amount_total:0,status,metadata:s.metadata,latest_charge:{payment_method_details:{card:{capture_before:Math.floor(Date.now()/1000)+14*86400}}}};
}
const evt=(sid,meta,type='checkout.session.completed',id='evt_1')=>({id,livemode:false,type,data:{object:{id:sid,metadata:meta}}});
test('pricing: cleaning 150, separate municipal tax, balance and short lead',()=>{
  let p=pricedOffer(stay());assert.equal(p.cleaning,15000);assert.equal(p.total,137800);assert.equal(p.advance,40500);assert.equal(p.balance,97300);
  p=pricedOffer(stay(5));assert.equal(p.advance,137800);assert.equal(p.balance,0);
  assert.throws(()=>pricedOffer({...stay(),taxCents:1}),/municipal/);
});
test('cannot create overlapping offers or accept unsigned agreement',()=>{
  const s=new Store(':memory:'),o=s.create(stay());
  assert.throws(()=>s.create({...stay(),requestId:'different-request'}),/reserves/);
  assert.throws(()=>s.stage(o.id,'advance'),/signature/);
  s.ack(o.id);assert.throws(()=>s.stage(o.id,'advance'),/signature/);
  assert.equal(s.token('invalid'),null);assert.equal(s.token(o.token).id,o.id);
});
test('checkout is idempotent and only webhook proves payment; stale/duplicate events do not revert',async()=>{
  const s=new Store(':memory:'),o=signed(s),stripe=fakeStripe(),p=paymentService(s,stripe,'https://sandbox.example.invalid');
  const r=await p.start(o.id,'advance');assert.equal(r.state,'open');assert.equal(s.public(o.id).confirmed,false);
  await p.start(o.id,'advance');assert.equal(stripe.stats(),1);
  const op=s.last(o.id,'advance');finish(stripe,op.session_id);
  await p.event(evt(op.session_id,JSON.parse(op.params).metadata));assert.equal(s.public(o.id).confirmed,true);
  await p.event(evt(op.session_id,JSON.parse(op.params).metadata));assert.equal(s.public(o.id).confirmed,true);
  await p.event(evt(op.session_id,JSON.parse(op.params).metadata,'checkout.session.async_payment_failed','evt_older'));assert.equal(s.public(o.id).confirmed,true);
  await p.start(o.id,'advance');assert.equal(stripe.stats(),1);
});
test('unpaid event never confirms and mismatched money is rejected',async()=>{
  const s=new Store(':memory:'),o=signed(s),stripe=fakeStripe(),p=paymentService(s,stripe,'https://sandbox.example.invalid');
  await p.start(o.id,'advance');const op=s.last(o.id,'advance'),m=JSON.parse(op.params).metadata;
  stripe.sessions.get(op.session_id).status='complete';
  await p.event(evt(op.session_id,m));assert.equal(s.public(o.id).confirmed,false);
  stripe.sessions.get(op.session_id).amount_total=10;
  await assert.rejects(p.event(evt(op.session_id,m,'checkout.session.async_payment_succeeded','evt_2')),/mismatch/);
});
test('webhook before attachment and unknown outcomes use durable operation reference',async()=>{
  const s=new Store(':memory:'),o=signed(s),stripe=fakeStripe(),p=paymentService(s,stripe,'https://sandbox.example.invalid');
  const op=s.reserve(o.id,'advance','stripe',(offer,k,id,a,now)=>checkoutParams('https://sandbox.example.invalid',offer,k,id,a,now));
  const session=await stripe.checkout.sessions.create(JSON.parse(op.params),{idempotencyKey:op.id});
  finish(stripe,session.id);await p.event(evt(session.id,JSON.parse(op.params).metadata));
  assert.equal(s.last(o.id,'advance').state,'paid');s.attach(op.id,session);assert.equal(s.last(o.id,'advance').state,'paid');assert.equal(stripe.stats(),1);
});
test('bank transfer prevents double route and verifies exact amount',async()=>{
  const s=new Store(':memory:'),o=signed(s),p=paymentService(s,fakeStripe(),'https://sandbox.example.invalid');
  const op=s.reserve(o.id,'advance','bank',()=>null);assert.equal(op.state,'bank_pending');await assert.rejects(p.start(o.id,'advance'),/pending/);
  assert.throws(()=>s.bankPaid(o.id,'advance',100,'test-ref'),/exact/);
  s.bankPaid(o.id,'advance',op.amount,'test-ref');assert.equal(s.public(o.id).confirmed,true);
});
test('security uses manual capture only, and reports authorisation distinct from rental payment',async()=>{
  const s=new Store(':memory:'),o=signed(s,stay(0,2)),stripe=fakeStripe(),p=paymentService(s,stripe,'https://sandbox.example.invalid');
  await assert.rejects(p.start(o.id,'security'),/Advance/);
  const advance=s.reserve(o.id,'advance','bank',()=>null);s.bankPaid(o.id,'advance',advance.amount,'test-ref');
  await p.start(o.id,'security');const op=s.last(o.id,'security'),params=JSON.parse(op.params);
  assert.equal(params.payment_intent_data.capture_method,'manual');
  assert.deepEqual(params.allowed_payment_method_types,['card']);assert.equal(params.payment_method_options,undefined);assert.equal(params.line_items[0].price_data.unit_amount,30000);
  finish(stripe,op.session_id,'requires_capture');await p.event(evt(op.session_id,params.metadata));
  assert.equal(s.last(o.id,'security').state,'held');assert.equal(s.public(o.id).fullyPaid,true);
  finish(stripe,op.session_id,'canceled');await p.event(evt(op.session_id,params.metadata,'checkout.session.completed','evt_2'));assert.equal(s.last(o.id,'security').state,'released');
});
test('weekly hold disabled until extended authorisation capability verified',async()=>{
  const s=new Store(':memory:'),o=signed(s,stay(1)),stripe=fakeStripe();
  const advance=s.reserve(o.id,'advance','bank',()=>null);s.bankPaid(o.id,'advance',advance.amount,'test-ref');
  const standard=paymentService(s,stripe,'https://sandbox.example.invalid');
  await assert.rejects(standard.start(o.id,'security'),/cannot safely cover/);
  assert.equal(s.last(o.id,'security'),undefined);
  assert.equal(s.public(o.id).steps.find(x=>x.kind==='security').needsAlternative,true);
  const extended=paymentService(s,stripe,'https://sandbox.example.invalid',{extendedAuthorization:true});
  await extended.start(o.id,'security');
  const op=s.last(o.id,'security'),params=JSON.parse(op.params);
  assert.equal(params.payment_method_options.card.request_extended_authorization,'if_available');
  assert.equal(s.public(o.id,Date.now(),true).steps.find(x=>x.kind==='security').needsAlternative,false);
});
test('rental Checkout permits selected eligible methods, never automatic capture of security',()=>{
  const s=new Store(':memory:'),o=signed(s);
  const params=checkoutParams('https://sandbox.example.invalid',o,'advance','test-id',o.data.advance,Date.now());
  assert.deepEqual(params.allowed_payment_method_types,['card','link','bancontact','ideal','wero','p24']);
  assert.equal(params.payment_intent_data.capture_method,undefined);
});
test('HTTP: private offer session, CSRF, invalid signatures and static guest page',async()=>{
  const store=new Store(':memory:'),o=signed(store),stripe=fakeStripe();
  let port;const placeholder=createNodeServer();await new Promise(r=>placeholder.listen(0,'127.0.0.1',r));port=placeholder.address().port;await new Promise(r=>placeholder.close(r));
  const base='http://127.0.0.1:'+port,server=createServer({store,stripe,webhookSecret:'mock',base,secure:false});
  await new Promise(r=>server.listen(port,'127.0.0.1',r));
  try{
    assert.equal((await fetch(base+'/guest')).status,200);
    assert.equal((await fetch(base+'/api/offer')).status,401);
    assert.equal((await fetch(base+'/api/session',{method:'POST',headers:{origin:'https://evil.invalid','content-type':'application/json'},body:JSON.stringify({token:o.token})})).status,403);
    const auth=await fetch(base+'/api/session',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({token:o.token})});
    assert.equal(auth.status,200);const cookie=auth.headers.get('set-cookie').split(';')[0];
    const offer=await (await fetch(base+'/api/offer',{headers:{cookie}})).json();assert.equal(offer.cleaning,15000);assert.equal(offer.signed,true);
    assert.equal((await fetch(base+'/webhook',{method:'POST',body:'{}'})).status,400);
  }finally{await new Promise(r=>server.close(r));}
});

test('simple test flow: fictional guest only, 14 day balance and frozen agreement; no real signature claimed',async()=>{
 const s=new Store(':memory:',{simpleSandbox:true});
 assert.throws(()=>s.create({...stay(20),email:'actual@example.com'}),/fictional/);
 const o=s.create({...stay(20),partner:'ELECTRICTRIPS'});
 assert.equal(o.data.balanceDue,isoDay(Date.parse(o.data.start)-14*DAY));
 assert.equal(o.data.advance,40500);
 assert.throws(()=>s.stage(o.id,'advance'),/signature/);
 const agreement=s.demoAgreement(o.id);
 assert.throws(()=>s.acceptDemo(o.id,'wrong'),/changed terms/);
 s.acceptDemo(o.id,agreement.digest);
 assert.equal(s.public(o.id).signed,false);
 assert.equal(s.public(o.id).demoAccepted,true);
 assert.equal(s.public(o.id).steps[0].allowed,true);
 const stripe=fakeStripe(),p=paymentService(s,stripe,'https://sandbox.example.invalid');
 await p.start(o.id,'advance');await p.start(o.id,'advance');
 const op=s.last(o.id,'advance');
 assert.equal(JSON.parse(op.params).metadata.partner_code,'ELECTRICTRIPS');
 assert.equal(stripe.stats(),1);assert.equal(s.public(o.id).confirmed,false);
 finish(stripe,op.session_id);await p.event(evt(op.session_id,JSON.parse(op.params).metadata));
 assert.equal(s.public(o.id).confirmed,true);
 s.simpleSandbox=false;assert.throws(()=>s.stage(o.id,'balance'),/signature/);
});

test('HTTP simple checkout requires private cookie, exact agreement consent and signed webhook',async()=>{
 const store=new Store(':memory:',{simpleSandbox:true}),o=store.create(stay(20)),stripe=fakeStripe();
 const socket=createNodeServer();await new Promise(r=>socket.listen(0,'127.0.0.1',r));const port=socket.address().port;await new Promise(r=>socket.close(r));
 const base='http://127.0.0.1:'+port,server=createServer({store,stripe,webhookSecret:'mock',base,secure:false});
 await new Promise(r=>server.listen(port,'127.0.0.1',r));
 try{
  assert.equal((await fetch(base+'/api/demo-agreement')).status,401);
  const a=await fetch(base+'/api/session',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({token:o.token})});
  const cookie=a.headers.get('set-cookie').split(';')[0];
  const terms=await (await fetch(base+'/api/demo-agreement',{headers:{cookie}})).json();
  const post=payload=>fetch(base+'/api/accept-and-checkout',{method:'POST',headers:{origin:base,cookie,'content-type':'application/json'},body:JSON.stringify(payload)});
  assert.equal((await post({accepted:false,digest:terms.digest})).status,400);
  assert.equal((await post({accepted:true,digest:'stale'})).status,409);
  assert.equal(stripe.stats(),0);
  assert.equal((await post({accepted:true,digest:terms.digest})).status,200);
  assert.equal((await post({accepted:true,digest:terms.digest})).status,200);
  assert.equal(stripe.stats(),1);assert.equal(store.public(o.id).confirmed,false);
  const op=store.last(o.id,'advance');finish(stripe,op.session_id);
  const e=evt(op.session_id,JSON.parse(op.params).metadata);
  const hook=()=>fetch(base+'/webhook',{method:'POST',headers:{'stripe-signature':'mock-valid'},body:JSON.stringify(e)});
  assert.equal((await hook()).status,200);assert.equal((await hook()).status,200);assert.equal(store.public(o.id).confirmed,true);
 }finally{await new Promise(r=>server.close(r));}
});


test('owner console sandbox: protected quote, offer creation, no overlap or real guest data',async()=>{
 const store=new Store(':memory:',{simpleSandbox:true}),stripe=fakeStripe();
 const socket=createNodeServer();await new Promise(r=>socket.listen(0,'127.0.0.1',r));const port=socket.address().port;await new Promise(r=>socket.close(r));
 const base='http://127.0.0.1:'+port,token='sandbox-owner-token-for-testing-only-123',server=createServer({store,stripe,webhookSecret:'mock',base,secure:false,adminToken:token});
 await new Promise(r=>server.listen(port,'127.0.0.1',r));
 try{
  assert.equal((await fetch(base+'/owner')).status,200);
  assert.equal((await fetch(base+'/api/owner/offers')).status,401);
  const headers={authorization:'Bearer '+token,origin:base,'content-type':'application/json'};
  const post=(path,input,h=headers)=>fetch(base+'/api/owner/'+path,{method:'POST',headers:h,body:JSON.stringify(input)});
  assert.equal((await post('quote',stay(20),{...headers,origin:'https://evil.invalid'})).status,403);
  assert.equal((await post('quote',{...stay(20),email:'actual@example.com'})).status,400);
  const q=await (await post('quote',stay(20))).json();
  assert.equal(q.advance,40500);assert.equal(q.balance,97300);assert.equal(q.cleaning,15000);
  assert.equal((await post('offers',{...stay(20),sheetBlocked:false})).status,409);
  const response=await post('offers',{...stay(20),partner:'EXAMPLE'});
  assert.equal(response.status,201);const created=await response.json();
  assert.equal(created.offer.partner,'EXAMPLE');assert.match(created.guestLink,/\/guest#[a-zA-Z0-9_-]{43}$/);
  assert.equal((await post('offers',{...stay(20),requestId:'another-example'})).status,409);
  const list=await (await fetch(base+'/api/owner/offers',{headers})).json();
  assert.equal(list.length,1);assert.equal(list[0].confirmed,false);assert.equal(list[0].email,undefined);assert.equal(list[0].token,undefined);assert.equal(stripe.stats(),0);
  const guest=await fetch(base+'/api/session',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({token:created.guestLink.split('#')[1]})});
  assert.equal(guest.status,200);
  const privateOffer=await (await fetch(base+'/api/offer',{headers:{cookie:guest.headers.get('set-cookie').split(';')[0]}})).json();
  assert.equal(privateOffer.advance,40500);assert.equal(privateOffer.simpleDemo,true);
 }finally{await new Promise(r=>server.close(r));}
});

test('tourist rental limit is 28 nights',()=>{
 assert.throws(()=>pricedOffer({...stay(60,29),taxCents:4800}),/Invalid stay/);
 assert.equal(pricedOffer({...stay(60,28),taxCents:4800}).nights,28);
});
