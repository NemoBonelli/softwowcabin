// Standalone Apps Script WEB APP for the isolated fictional sandbox only.
// Never append to the currently deployed production script. No real guest data.
const SW_BRIDGE = 'sw-booking-bridge-test-v1';
const SW_REQUEST_HEADERS = ['ID','Ricevuta','Arrivo','Partenza','Ospiti','Nome','Email','Stato','Notti','Ospiti imponibili','Booking riferimento EUR','Airbnb riferimento EUR','Soggiorno diretto EUR','Pulizie EUR','Imposta soggiorno EUR','Contanti in loco EUR','Totale EUR','Risparmio vs media EUR','Stato preventivo','Codice partner'];
const SW_BLOCK_HEADERS = ['Arrivo (YYYY-MM-DD)','Partenza (YYYY-MM-DD)','Motivo privato'];
function swHex_(bytes){return bytes.map(b=>('0'+((b+256)%256).toString(16)).slice(-2)).join('');}
function swEqual_(a,b){if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;}
function swError_(s){throw Error(s);}
function swRequire_(ok,s){if(!ok)swError_(s);}
function swDate_(v){const s=v instanceof Date?Utilities.formatDate(v,'Europe/Rome','yyyy-MM-dd'):String(v).trim();swRequire_(/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(Date.parse(s)).toISOString().slice(0,10)===s,'DATE');return s;}
function swCents_(v){swRequire_(v!==''&&v!==null&&v!==undefined,'PRICE');const n=typeof v==='number'?v:Number(String(v).trim().replace(',','.'));swRequire_(Number.isFinite(n)&&n>=0&&n<=100000&&Math.abs(n*100-Math.round(n*100))<0.00001,'PRICE');return Math.round(n*100);}
function swRows_(tab,headers){
 swRequire_(tab&&tab.getLastColumn()>=headers.length,'SCHEMA');
 const n=tab.getLastRow();swRequire_(n>=1&&n<=5001,'SCHEMA');
 const rows=tab.getRange(1,1,n,headers.length).getValues();
 swRequire_(headers.every((h,i)=>rows[0][i]===h),'SCHEMA');return rows.slice(1);
}
function swBook_(){
 const p=PropertiesService.getScriptProperties();
 swRequire_(p.getProperty('SW_BRIDGE_MODE')==='fictional-sandbox','DISABLED');
 const id=p.getProperty('SW_BRIDGE_TEST_SHEET_ID');swRequire_(id,'CONFIG');
 const book=SpreadsheetApp.openById(id);
 // A separate spreadsheet with an explicit sandbox marker is mandatory.
 swRequire_(book.getName()==='Soft Wow Cabin - Booking Direct SANDBOX','NOT_SANDBOX');
 return book;
}
function swFind_(book,requestId){
 swRequire_(typeof requestId==='string'&&/^[A-Za-z0-9_-]{5,100}$/.test(requestId),'REQUEST_ID');
 const tab=book.getSheetByName('Richieste'),rows=swRows_(tab,SW_REQUEST_HEADERS);
 const ids=rows.map((r,i)=>[r,i+2]).filter(x=>String(x[0][0])===requestId);
 swRequire_(ids.length===1,'REQUEST_NOT_FOUND');
 const [r,row]=ids[0],start=swDate_(r[2]),end=swDate_(r[3]),nights=(Date.parse(end)-Date.parse(start))/86400000;
 const guests=Number(r[4]),taxable=Number(r[9]),name=String(r[5]),email=String(r[6]).trim().toLowerCase();
 swRequire_(/@example\.invalid$/.test(email)&&name.length>=2&&name.length<=100,'FICTIONAL_ONLY');
 swRequire_(['DA VALUTARE','CONFERMATA'].includes(String(r[7]).trim().toUpperCase()),'REQUEST_STATUS');
 swRequire_(r[18]==='STIMATO'&&nights>=1&&nights<=28&&Number(r[8])===nights&&Number.isInteger(guests)&&guests>=1&&guests<=4&&Number.isInteger(taxable)&&taxable>=0&&taxable<=guests,'QUOTE');
 const stayCents=swCents_(r[12]),clean=swCents_(r[13]),taxCents=swCents_(r[14]),total=swCents_(r[16]);
 swRequire_(stayCents>0&&clean===15000&&taxCents===Math.min(nights,12)*taxable*200&&total===stayCents+clean+taxCents,'QUOTE_TOTAL');
 const partner=String(r[19]||'').trim().toUpperCase();
 swRequire_(!partner||/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(partner),'PARTNER');
 const input={requestId,start,end,guests,taxable,guestName:name,email,stayCents,taxCents,partner};
 const version=swHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(input)));
 return {tab,rows,row,input,version,status:String(r[7]).trim().toUpperCase()};
}
function swOverlap_(a,b){return a.start<b.end&&b.start<a.end;}
function swBlocks_(book){const tab=book.getSheetByName('Blocchi');return {tab,rows:swRows_(tab,SW_BLOCK_HEADERS).filter(r=>r.some(v=>v!==''&&v!==null)).map(r=>{const start=swDate_(r[0]),end=swDate_(r[1]);swRequire_(start<end,'BLOCK');return {start,end,reason:String(r[2])};})};}
function swProcess_(book,payload){
 swRequire_(payload&&['read','reserve','confirm'].includes(payload.action),'ACTION');
 const q=swFind_(book,payload.requestId),range=q.input,marker='SW-DIRECT-SANDBOX:'+q.input.requestId;
 if(payload.action==='read')return {input:q.input,version:q.version,status:q.status};
 swRequire_(swEqual_(payload.version,q.version),'QUOTE_CHANGED');
 const blocks=swBlocks_(book);
 const own=blocks.rows.filter(x=>x.reason===marker);
 swRequire_(own.length<=1&&(!own.length||(own[0].start===range.start&&own[0].end===range.end)),'BLOCK_MISMATCH');
 if(payload.action==='reserve'){
  swRequire_(q.status==='DA VALUTARE','REQUEST_STATUS');
  // No real iCal call in the isolated sandbox. For live deployment: refresh
  // all OTA calendars under the lock, and require manual OTA reconciliation.
  swRequire_(payload.calendarReviewed===true&&payload.sheetBlocked===true,'OWNER_CHECK');
  swRequire_(!blocks.rows.some(x=>x.reason!==marker&&swOverlap_(x,range)),'OCCUPIED');
  for(const r of q.rows){
   if(String(r[0])===q.input.requestId||String(r[7]).trim().toUpperCase()!=='CONFERMATA')continue;
   swRequire_(!swOverlap_({start:swDate_(r[2]),end:swDate_(r[3])},range),'OCCUPIED');
  }
  if(!own.length){
   const next=blocks.tab.getLastRow()+1;
   blocks.tab.getRange(next,1,1,3).setNumberFormat('@').setValues([[range.start,range.end,marker]]);
   SpreadsheetApp.flush();
  }
  return {requestId:range.requestId,version:q.version,held:true};
 }
 // Confirm only through an authenticated backend after verified Stripe settlement.
 // Leave the hold in place, avoiding any gap in availability; dedupe by same dates.
 swRequire_(own.length===1,'HOLD_MISSING');
 if(q.status!=='CONFERMATA'){q.tab.getRange(q.row,8).setValue('CONFERMATA');SpreadsheetApp.flush();}
 return {requestId:range.requestId,version:q.version,confirmed:true};
}
function swReply_(v){return ContentService.createTextOutput(JSON.stringify(v)).setMimeType(ContentService.MimeType.JSON);}
function doPost(e){
 let lock=null,locked=false;
 try{
  const raw=e&&e.postData&&e.postData.contents;swRequire_(typeof raw==='string'&&raw.length<=10000,'INVALID');
  const msg=JSON.parse(raw),secret=PropertiesService.getScriptProperties().getProperty('SW_BRIDGE_HMAC_SECRET');
  swRequire_(typeof secret==='string'&&secret.length>=32,'DISABLED');
  swRequire_(Number.isSafeInteger(msg.ts)&&Math.abs(Date.now()-msg.ts)<120000&&typeof msg.nonce==='string'&&/^[a-f0-9]{32}$/.test(msg.nonce)&&typeof msg.payload==='string'&&typeof msg.sig==='string','AUTH');
  const expected=swHex_(Utilities.computeHmacSha256Signature(msg.ts+'\n'+msg.nonce+'\n'+msg.payload,secret));
  swRequire_(swEqual_(expected,msg.sig),'AUTH');
  lock=LockService.getScriptLock();locked=lock.tryLock(10000);swRequire_(locked,'BUSY');
  const cache=CacheService.getScriptCache(),key='swb:'+msg.nonce;
  swRequire_(!cache.get(key),'REPLAY');cache.put(key,'1',300);
  const book=swBook_(),result=swProcess_(book,JSON.parse(msg.payload));return swReply_({ok:true,result});
 }catch(err){
  // Never echo secrets, raw request bodies, guest data or stack traces.
  const allowed=['DATE','PRICE','SCHEMA','DISABLED','CONFIG','NOT_SANDBOX','REQUEST_ID','REQUEST_NOT_FOUND','FICTIONAL_ONLY','REQUEST_STATUS','QUOTE','QUOTE_TOTAL','PARTNER','BLOCK','ACTION','QUOTE_CHANGED','BLOCK_MISMATCH','OWNER_CHECK','OCCUPIED','HOLD_MISSING','INVALID','AUTH','BUSY','REPLAY'];
  return swReply_({ok:false,code:allowed.includes(err.message)?err.message:'UNAVAILABLE'});
 }finally{if(locked)lock.releaseLock();}
}

// Editor-only bootstrap. Run once in a NEW standalone sandbox Apps Script
// after setting SW_BRIDGE_MODE to fictional-sandbox. Does not read original data.
function setupBridgeSandbox_(){
 const p=PropertiesService.getScriptProperties();
 swRequire_(p.getProperty('SW_BRIDGE_MODE')==='fictional-sandbox','DISABLED');
 swRequire_(!p.getProperty('SW_BRIDGE_TEST_SHEET_ID'),'CONFIG');
 const book=SpreadsheetApp.create('Soft Wow Cabin - Booking Direct SANDBOX');
 // Save the identity immediately; don't create another workbook on a retry.
 p.setProperty('SW_BRIDGE_TEST_SHEET_ID',book.getId());
 book.setSpreadsheetTimeZone('Europe/Rome');
 const rq=book.getSheets()[0];rq.setName('Richieste');
 const extra=['Origine attribuzione','Commissione %','Soggiorno incassato EUR','Stato commissione','Commissione maturata EUR','Data liquidazione'];
 const headers=SW_REQUEST_HEADERS.concat(extra);
 rq.getRange(1,1,1,headers.length).setValues([headers]);rq.setFrozenRows(1);
 const now=Date.now(),date=days=>Utilities.formatDate(new Date(now+days*86400000),'Europe/Rome','yyyy-MM-dd');
 rq.getRange(2,1,1,8).setNumberFormat('@');
 rq.getRange(2,1,1,headers.length).setValues([['fictional-request-01',new Date(now).toISOString(),date(35),date(42),2,'Ospite di prova','guest@example.invalid','DA VALUTARE',7,2,1600,1550,1200,150,28,178,1378,197,'STIMATO','EXAMPLE','CODICE','','','DA VERIFICARE','','']]);
 const blocks=book.insertSheet('Blocchi');
 blocks.getRange(1,1,1,3).setValues([SW_BLOCK_HEADERS]);blocks.setFrozenRows(1);
 // The bridge only consumes the exact request and block schema, no live rate
 // or OTA feeds; this sample is a prepriced fictional quote.
 [rq,blocks].forEach(t=>{t.getRange(1,1,1,t.getLastColumn()).setBackground('#294438').setFontColor('#ffffff').setFontWeight('bold').setWrap(true);t.setRowHeight(1,50);t.setColumnWidths(1,t.getLastColumn(),150);});
 SpreadsheetApp.flush();
 console.log('Sandbox workbook created: '+book.getUrl());
}

// Manual editor runner; only fictional sandbox, never production.
function setupBridgeSandbox(){
  setupBridgeSandbox_();
  const result=swProcess_(swBook_(),{action:"read",requestId:"fictional-request-01"});
  swRequire_(result.input.stayCents===120000 && result.status==="DA VALUTARE","SMOKE_TEST_FAILED");
  console.log("Fictional sandbox read verified: OK");
}

// Manual end-to-end in-process smoke test: no network or Stripe charge.
function runBridgeSandboxSmoke(){
  const props=PropertiesService.getScriptProperties(), book=swBook_();
  const id='fictional-request-01', quote=swFind_(book,id), marker='SW-DIRECT-SANDBOX:'+id;
  swRequire_(quote.status==='DA VALUTARE' && !swBlocks_(book).rows.some(b=>b.reason===marker),'TEST_NOT_INITIAL');
  swRequire_(!props.getProperty('SW_BRIDGE_HMAC_SECRET'),'TEST_ALREADY_CONFIGURED');
  const secret=Utilities.getUuid()+Utilities.getUuid();
  props.setProperty('SW_BRIDGE_HMAC_SECRET',secret);
  function envelope(action,extra){
    const msg={ts:Date.now(),nonce:Utilities.getUuid().replace(/-/g,'').toLowerCase(),payload:JSON.stringify(Object.assign({action,requestId:id},extra||{}))};
    msg.sig=swHex_(Utilities.computeHmacSha256Signature(msg.ts+'\n'+msg.nonce+'\n'+msg.payload,secret));
    return msg;
  }
  function call(msg){return JSON.parse(doPost({postData:{contents:JSON.stringify(msg)}}).getContent());}
  try{
    const bad=envelope('read');bad.sig='0'.repeat(64);swRequire_(call(bad).code==='AUTH','AUTH_TEST');
    const read=envelope('read'), result=call(read);swRequire_(result.ok&&result.result.version===quote.version,'READ_TEST');
    swRequire_(call(read).code==='REPLAY','REPLAY_TEST');
    swRequire_(call(envelope('confirm',{version:quote.version})).code==='HOLD_MISSING','HOLD_TEST');
    const reserve=envelope('reserve',{version:quote.version,calendarReviewed:true,sheetBlocked:true});
    swRequire_(call(reserve).result.held===true,'RESERVE_TEST');
    swRequire_(call(envelope('confirm',{version:quote.version})).result.confirmed===true,'CONFIRM_TEST');
    swRequire_(swFind_(book,id).status==='CONFERMATA','STATUS_TEST');
    console.log('Authenticated read, rejection, replay, hold, and fictional confirmation: OK');
  }finally{
    props.deleteProperty('SW_BRIDGE_HMAC_SECRET');
    const q=swFind_(book,id), blocks=swBlocks_(book).tab;
    q.tab.getRange(q.row,8).setValue('DA VALUTARE');
    if(blocks.getLastRow()>1){const rows=blocks.getRange(2,1,blocks.getLastRow()-1,3).getValues();for(let i=rows.length-1;i>=0;i--)if(rows[i][2]===marker)blocks.deleteRow(i+2);}
    SpreadsheetApp.flush();
    console.log('Fixture restored; temporary test secret removed.');
  }
}
