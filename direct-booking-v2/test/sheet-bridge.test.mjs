import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {createHmac,createHash} from 'node:crypto';
import {sheetBridge,matchesRequest} from '../sheet-bridge.mjs';
import {Store,isoDay,romeDay} from '../core.mjs';
import {createServer} from '../server.mjs';
import {createServer as createNodeServer} from 'node:http';
const source=readFileSync(new URL('../apps-script/BookingBridge.gs',import.meta.url),'utf8');
const secret='test-only-sandbox-bridge-secret-0123456789';
const endpoint='https://script.google.com/macros/s/TEST_ONLY_SCRIPT/exec';
const day=86400000;
function dates(offset=35,nights=7){
 const start=isoDay(Date.parse(romeDay(Date.now()))+offset*day);
 return [start,isoDay(Date.parse(start)+nights*day)];
}
const [start,end]=dates();
const requestId='fictional-request-01';
const header=['ID','Ricevuta','Arrivo','Partenza','Ospiti','Nome','Email','Stato','Notti','Ospiti imponibili','Booking riferimento EUR','Airbnb riferimento EUR','Soggiorno diretto EUR','Pulizie EUR','Imposta soggiorno EUR','Contanti in loco EUR','Totale EUR','Risparmio vs media EUR','Stato preventivo','Codice partner'];
const row=(id=requestId, email='guest@example.invalid')=>[id,'',start,end,2,'Demo Guest',email,'DA VALUTARE',7,2,1600,1550,1200,150,28,178,1378,197,'STIMATO','EXAMPLE'];
function mockSheet(rows){
 return {
  rows,getLastColumn:()=>rows[0].length,getLastRow:()=>rows.length,
  getRange(r,c,n=1,m=1){
   return {getValues:()=>Array.from({length:n},(_,i)=>Array.from({length:m},(_,j)=>rows[r-1+i]?.[c-1+j]??'')),
    setNumberFormat(){return this;},
    setValues(v){for(let i=0;i<n;i++){rows[r-1+i]??=[];for(let j=0;j<m;j++)rows[r-1+i][c-1+j]=v[i][j];}return this;},
    setValue(v){rows[r-1]??=[];rows[r-1][c-1]=v;return this;}
   };
  }
 };
}
function gas({name='Soft Wow Cabin - Booking Direct SANDBOX',requestRows=[header,row()],blockRows=[['Arrivo (YYYY-MM-DD)','Partenza (YYYY-MM-DD)','Motivo privato']]}={}){
 const tabs={Richieste:mockSheet(requestRows),Blocchi:mockSheet(blockRows)};
 const props={SW_BRIDGE_MODE:'fictional-sandbox',SW_BRIDGE_TEST_SHEET_ID:'dummy',SW_BRIDGE_HMAC_SECRET:secret};
 const cache=new Map(),output={setMimeType(){return this;}};
 const context={Date,PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k]})},
  SpreadsheetApp:{openById:id=>({getName:()=>name,getSheetByName:n=>tabs[n]}),flush(){}},
  LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},
  CacheService:{getScriptCache:()=>({get:k=>cache.get(k),put:(k,v)=>cache.set(k,v)})},
  Utilities:{DigestAlgorithm:{SHA_256:'sha256'},computeDigest:(alg,s)=>Array.from(createHash(alg).update(s).digest()),computeHmacSha256Signature:(s,k)=>Array.from(createHmac('sha256',k).update(s).digest())},
  ContentService:{MimeType:{JSON:'json'},createTextOutput:t=>({...output,text:t})}};
 runInNewContext(source,context);
 const post=body=>JSON.parse(context.doPost({postData:{contents:body}}).text);
 const bridge=sheetBridge({url:endpoint,secret,fetchImpl:async(url,init)=>({ok:true,url,json:async()=>post(init.body)})});
 return {bridge,post,tabs};
}
test('signed bridge imports the exact priced request, holds idempotently and confirms once',async()=>{
 const {bridge,tabs}=gas();const q=await bridge.read(requestId);
 assert.equal(q.input.stayCents,120000);assert.equal(q.input.taxCents,2800);assert.equal(q.input.partner,'EXAMPLE');
 assert.ok(matchesRequest(q.input,q));assert.equal(matchesRequest({...q.input,stayCents:10000},q),false);
 await bridge.reserve(requestId,q.version);await bridge.reserve(requestId,q.version);
 assert.equal(tabs.Blocchi.rows.length,2);
 await bridge.confirm(requestId,q.version);await bridge.confirm(requestId,q.version);
 assert.equal(tabs.Richieste.rows[1][7],'CONFERMATA');assert.equal(tabs.Blocchi.rows.length,2);
});
test('bridge rejects bad signatures, replay, real sheet, actual emails, changed quote and calendar overlap',async()=>{
 const {bridge,post,tabs}=gas();assert.equal(post('{}').code,'AUTH');
 const ts=Date.now(),nonce='a'.repeat(32),payload=JSON.stringify({action:'read',requestId});
 const sig=createHmac('sha256',secret).update(ts+'\n'+nonce+'\n'+payload).digest('hex');
 const body=JSON.stringify({ts,nonce,payload,sig});
 assert.equal(post(body).ok,true);assert.equal(post(body).code,'REPLAY');
 await assert.rejects(gas({name:'Soft Wow Cabin - Booking Direct'}).bridge.read(requestId),/NOT_SANDBOX/);
 await assert.rejects(gas({requestRows:[header,row(requestId,'actual@example.com')]}).bridge.read(requestId),/FICTIONAL_ONLY/);
 assert.throws(()=>sheetBridge({url:'https://evil.example/exec',secret}),/Invalid/);
 const q=await bridge.read(requestId);await assert.rejects(bridge.confirm(requestId,q.version),/HOLD_MISSING/);
 await assert.rejects(bridge.reserve(requestId,'a'.repeat(64)),/QUOTE_CHANGED/);
 tabs.Blocchi.rows.push([start,end,'manual test block']);
 await assert.rejects(bridge.reserve(requestId,q.version),/OCCUPIED/);
 assert.equal(tabs.Blocchi.rows.length,2);
});
test('owner console reads the sheet, refuses edited prices and cannot confirm before verified payment',async()=>{
 const {bridge,tabs}=gas(),store=new Store(':memory:',{simpleSandbox:true});
 const socket=createNodeServer();await new Promise(r=>socket.listen(0,'127.0.0.1',r));const port=socket.address().port;await new Promise(r=>socket.close(r));
 const base='http://127.0.0.1:'+port,token='sandbox-owner-token-for-testing-only-123';
 const server=createServer({store,stripe:{},webhookSecret:'dummy',base,secure:false,adminToken:token,bridge});
 await new Promise(r=>server.listen(port,'127.0.0.1',r));
 try{
  const headers={authorization:'Bearer '+token,origin:base,'content-type':'application/json'};
  const api=(path,data)=>fetch(base+'/api/owner/'+path,{method:data?'POST':'GET',headers,body:data?JSON.stringify(data):undefined});
  assert.equal((await (await api('config')).json()).bridgeEnabled,true);
  const imp=await (await api('import',{requestId})).json();
  const input={...imp.input,calendarReviewed:true,sheetBlocked:true};
  assert.equal((await api('offers',{...input,stayCents:55555})).status,409);
  assert.equal(tabs.Blocchi.rows.length,1);
  const response=await api('offers',input);assert.equal(response.status,201);
  const {offer}=await response.json();assert.equal(offer.bridgeLinked,true);
  assert.equal((await api('reconcile',{offerId:offer.id})).status,409);
  assert.equal(tabs.Richieste.rows[1][7],'DA VALUTARE');
  // Simulate an already-cleared and reconciled sandbox bank transfer;
  // the existing Stripe webhook tests independently establish the other settlement route.
  const agreement=store.demoAgreement(offer.id);store.acceptDemo(offer.id,agreement.digest);
  const op=store.reserve(offer.id,'advance','bank',()=>null);store.bankPaid(offer.id,'advance',op.amount,'TEST-VERIFIED-BANK');
  assert.equal((await api('reconcile',{offerId:offer.id})).status,200);
  assert.equal((await api('reconcile',{offerId:offer.id})).status,200);
  assert.equal(tabs.Richieste.rows[1][7],'CONFERMATA');
  const results=await (await api('offers')).json();assert.equal(results[0].sheetConfirmed,true);
 }finally{await new Promise(r=>server.close(r));}
});
