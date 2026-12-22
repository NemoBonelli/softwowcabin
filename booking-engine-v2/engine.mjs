import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

export const DAY = 86400000;
export const hash = s => createHash('sha256').update(s).digest('hex');
export const token = () => randomBytes(32).toString('base64url');
export const fail = (status, message) => Object.assign(new Error(message), { status });
export const iso = n => new Date(n).toISOString().slice(0,10);
export const today = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome'}).format(new Date());
export const day = s => {
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw fail(400,'Data non valida');
  const n=Date.parse(s+'T00:00:00Z');
  if(!Number.isFinite(n)||iso(n)!==s) throw fail(400,'Data non valida');
  return n;
};
const range = (start,end) => {
  if(day(end)<=day(start)) throw fail(400,'La partenza deve seguire l’arrivo');
  return {start,end};
};
export const overlap = (a,b) => a.start<b.end && b.start<a.end;
const money = v => {if(!Number.isSafeInteger(v)||v<100||v>2000000) throw fail(400,'Importo non valido (centesimi EUR)');return v;};
const text = (v,max) => {if(typeof v!=='string'||!v.trim()||v.trim().length>max) throw fail(400,'Campo non valido');return v.trim();};
const check = v => {if(v!==true)throw fail(400,'Verifica e accettazione necessarie');};

export function parseIcal(raw) {
  if(typeof raw!=='string'||raw.length>2_000_000) throw Error('Invalid calendar');
  const lines=raw.replace(/\r\n/g,'\n').replace(/\r/g,'\n').replace(/\n[ \t]/g,'').trim().split('\n');
  if(lines[0]!=='BEGIN:VCALENDAR'||lines.at(-1)!=='END:VCALENDAR') throw Error('Invalid calendar');
  let ev=null;const out=[];
  const date = s => {
    if(!/^\d{8}$/.test(s||'')) throw Error('Unsupported calendar date');
    const x=s.slice(0,4)+'-'+s.slice(4,6)+'-'+s.slice(6);day(x);return x;
  };
  for(const l of lines){
    if(l==='BEGIN:VEVENT'){if(ev)throw Error('Nested event');ev={};continue;}
    if(l==='END:VEVENT'){
      if(!ev)throw Error('Unexpected event end');
      if(ev.STATUS!=='CANCELLED'&&ev.TRANSP!=='TRANSPARENT'){
        if(ev.RRULE||ev.RDATE||ev.EXDATE||ev['RECURRENCE-ID']||ev.DURATION)throw Error('Unsupported recurrence/duration');
        out.push(range(date(ev.DTSTART),date(ev.DTEND)));
      }
      ev=null;continue;
    }
    if(!ev)continue;
    const i=l.indexOf(':');if(i<1)continue;
    const key=l.slice(0,i).split(';')[0].toUpperCase();
    if(['DTSTART','DTEND','STATUS','TRANSP','RRULE','RDATE','EXDATE','RECURRENCE-ID','DURATION'].includes(key)){
      if(Object.hasOwn(ev,key))throw Error('Duplicate field');ev[key]=l.slice(i+1);
    }
  }
  if(ev)throw Error('Unclosed event');
  return out;
}
export function calendarProvider({mode='demo',bookingUrl,airbnbUrl,fetcher=fetch,now=today}={}){
  if(!['demo','readonly'].includes(mode))throw Error('Invalid calendar mode');
  const get=async (value,allowed)=>{
    const u=new URL(value);
    if(u.protocol!=='https:'||u.username||u.password||u.port||!allowed.includes(u.hostname))throw Error('Unexpected feed host');
    const res=await fetcher(u,{redirect:'error',signal:AbortSignal.timeout(8000)});
    if(!res.ok)throw Error('Feed unavailable');
    const reader=res.body.getReader();let size=0;const chunks=[];
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>2_000_000)throw Error('Feed too large');chunks.push(Buffer.from(value));}}
    finally{await reader.cancel().catch(()=>{});}
    return parseIcal(Buffer.concat(chunks).toString('utf8'));
  };
  return async ()=>{
    if(mode==='demo'){const t=day(now());return [{start:iso(t+3*DAY),end:iso(t+6*DAY)},{start:iso(t+18*DAY),end:iso(t+25*DAY)}];}
    try{return (await Promise.all([get(bookingUrl,['ical.booking.com']),get(airbnbUrl,['www.airbnb.it','www.airbnb.com','airbnb.com','airbnb.it'])])).flat();}
    catch{throw fail(503,'Calendari non verificabili; riprova più tardi');}
  };
}

export function makeEngine({dbPath=':memory:',stripe,calendar,baseUrl,now=today,depositCents=50000,clock=()=>Date.now()}){
  const base=new URL(baseUrl);if(base.username||base.password||base.search||base.hash||base.pathname!=='/'||!(base.protocol==='https:'||['localhost','127.0.0.1'].includes(base.hostname)&&base.protocol==='http:'))throw Error('Invalid BASE_URL');
  const origin=base.origin;
  const db=new DatabaseSync(dbPath);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
  CREATE TABLE IF NOT EXISTS bookings (
    id TEXT PRIMARY KEY, unit TEXT NOT NULL DEFAULT 'softwow-cabin-1', token_hash TEXT UNIQUE NOT NULL,
    start TEXT NOT NULL,end TEXT NOT NULL,guests INTEGER NOT NULL,name TEXT NOT NULL,email TEXT NOT NULL,
    state TEXT NOT NULL,stay INTEGER,deposit INTEGER,created INTEGER NOT NULL,approved INTEGER,confirmed INTEGER,accepted INTEGER,terms_version TEXT);
  CREATE TABLE IF NOT EXISTS payments (
    booking TEXT NOT NULL REFERENCES bookings(id),kind TEXT NOT NULL,amount INTEGER NOT NULL,
    state TEXT NOT NULL DEFAULT 'new',created INTEGER NOT NULL,session TEXT UNIQUE,payment_intent TEXT UNIQUE,url TEXT,params TEXT NOT NULL,
    PRIMARY KEY(booking,kind));
  CREATE TABLE IF NOT EXISTS refunds (
    booking TEXT PRIMARY KEY REFERENCES bookings(id),state TEXT NOT NULL,id TEXT UNIQUE,created INTEGER NOT NULL,params TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS outbox (id TEXT PRIMARY KEY,booking TEXT NOT NULL,recipient TEXT NOT NULL,subject TEXT NOT NULL,body TEXT NOT NULL,created INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS blocks (id TEXT PRIMARY KEY,unit TEXT NOT NULL,start TEXT NOT NULL,end TEXT NOT NULL);
  `);
  const query=(sql,...p)=>db.prepare(sql).get(...p), all=(sql,...p)=>db.prepare(sql).all(...p), run=(sql,...p)=>db.prepare(sql).run(...p);
  const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}};
  const getBooking=id=>{const r=query('SELECT * FROM bookings WHERE id=?',id);if(!r)throw fail(404,'Richiesta non trovata');return r;};
  const guestBooking=code=>{if(typeof code!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(code))throw fail(404,'Codice non valido');const b=query('SELECT * FROM bookings WHERE token_hash=?',hash(code));if(!b)throw fail(404,'Richiesta non trovata');return b;};
  const pay=(id,kind)=>query('SELECT * FROM payments WHERE booking=? AND kind=?',id,kind);
  const refundRow=id=>query('SELECT * FROM refunds WHERE booking=?',id);
  const notify=(id,event,recipient,subject,body)=>run('INSERT OR IGNORE INTO outbox VALUES(?,?,?,?,?,?)',id+':'+event,id,recipient,'TEST · '+subject,body,clock());
  const occupied=()=>[...all("SELECT start,end FROM bookings WHERE state IN ('approved','paid','confirmed') AND unit='softwow-cabin-1'"),...all("SELECT start,end FROM blocks WHERE unit='softwow-cabin-1'")];
  const clean=b=>({id:b.id,start:b.start,end:b.end,guests:b.guests,state:b.state,stay:b.stay,deposit:b.deposit,
    stayState:pay(b.id,'stay')?.state||'not_started',depositState:pay(b.id,'deposit')?.state||'not_started',quoteAccepted:!!b.accepted,refundState:refundRow(b.id)?.state||'not_started'});
  const validateDates=(start,end)=>{
    const r=range(start,end),t=day(now()),a=day(start),z=day(end);
    if(a<t||z>t+366*DAY||z-a>30*DAY)throw fail(400,'Scegli da 1 a 30 notti nei prossimi 365 giorni');return r;
  };
  async function availability(){
    const external=await calendar();return {asOf:new Date(clock()).toISOString(),today:now(),occupied:[...external,...occupied()]};
  }
  async function request(data){
    const r=validateDates(data.start,data.end);check(data.testConsent);
    if(data.website)throw fail(400,'Richiesta non valida');
    const guests=data.guests;if(!Number.isInteger(guests)||guests<1||guests>4)throw fail(400,'Da 1 a 4 ospiti');
    const name=text(data.name,100),email=text(data.email,160).toLowerCase();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw fail(400,'Email non valida');
    const ext=await calendar();
    return tx(()=>{
      if([...ext,...occupied()].some(x=>overlap(x,r)))throw fail(409,'Date non disponibili');
      const code=token(),id=randomUUID();
      run("INSERT INTO bookings(id,token_hash,start,end,guests,name,email,state,created) VALUES(?,?,?,?,?,?,?,'requested',?)",id,hash(code),r.start,r.end,guests,name,email,clock());
      notify(id,'requested','owner','Nuova richiesta',r.start+' → '+r.end+' · verifica disponibilità e preventivo.');
      return {...clean(getBooking(id)),code};
    });
  }
  function approve(id,{stayCents,verifiedBothChannels}){
    check(verifiedBothChannels);money(stayCents);money(depositCents);
    return tx(()=>{
      const b=getBooking(id);if(b.state!=='requested')throw fail(409,'Richiesta non approvabile');
      validateDates(b.start,b.end);
      if(occupied().some(x=>overlap(x,b)))throw fail(409,'Soggiorno sovrapposto a un blocco interno');
      // Owner explicitly confirms verified and blocked on BOTH channels. Never infer that
      // an upstream occupied event is our own block; the owner must reconcile it manually.
      run("UPDATE bookings SET state='approved',stay=?,deposit=?,approved=? WHERE id=?",stayCents,depositCents,clock(),id);
      notify(id,'approved','guest','Preventivo disponibile','Apri la richiesta con il tuo codice privato per controllare importo, cauzione e condizioni di prova.');
      return clean(getBooking(id));
    });
  }
  function reject(id){return tx(()=>{const b=getBooking(id);if(b.state!=='requested')throw fail(409,'Serve riconciliare il pagamento prima della cancellazione');run("UPDATE bookings SET state='rejected' WHERE id=?",id);return clean(getBooking(id));});}
  function cancelUnpaid(id,{verifiedNoPayments}){
    check(verifiedNoPayments);
    return tx(()=>{const b=getBooking(id);if(b.state!=='approved')throw fail(409,'Solo richieste approvate senza pagamenti');
      if(all('SELECT state FROM payments WHERE booking=?',id).some(p=>p.state!=='expired'))throw fail(409,'Sessione aperta o esito incerto: riconciliare su Stripe prima di sbloccare');
      run("UPDATE bookings SET state='cancelled' WHERE id=?",id);return clean(getBooking(id));});
  }
  function block({start,end}){const r=validateDates(start,end);return tx(()=>{if(occupied().some(x=>overlap(x,r)))throw fail(409,'Date già bloccate');const id=randomUUID();run("INSERT INTO blocks VALUES(?,'softwow-cabin-1',?,?)",id,start,end);return {id,start,end};});}
  function unblock(id){run('DELETE FROM blocks WHERE id=?',id);return {ok:true};}
  function list(){return {bookings:all('SELECT * FROM bookings ORDER BY created DESC LIMIT 200').map(b=>({...clean(b),name:b.name,email:b.email})),blocks:all('SELECT id,start,end FROM blocks ORDER BY start'),outbox:all('SELECT * FROM outbox ORDER BY created DESC LIMIT 100')};}
  function validateSession(s,p){
    if(!s||s.livemode!==false||s.mode!=='payment'||s.currency!=='eur'||s.amount_total!==p.amount||s.metadata?.booking!==p.booking||s.metadata?.kind!==p.kind||s.client_reference_id!==p.booking||typeof s.id!=='string'||!s.id.startsWith('cs_test_')||(p.session&&s.id!==p.session))throw Error('Stripe session mismatch');
    if(s.payment_status==='paid'&&typeof s.payment_intent!=='string')throw Error('Missing payment intent');
  }
  function applySession(s,p){
    validateSession(s,p);
    const status=s.payment_status==='paid'?'paid':s.status==='expired'?'expired':s.status==='complete'?'processing':'open';
    if(p.state==='paid'&&status!=='paid')return;
    if(p.state==='expired'&&status==='open')return;
    run('UPDATE payments SET session=?,payment_intent=?,url=?,state=? WHERE booking=? AND kind=?',s.id,s.payment_intent||null,s.url||null,status,p.booking,p.kind);
    const b=getBooking(p.booking);
    if(b.state==='approved'&&pay(b.id,'stay')?.state==='paid'&&pay(b.id,'deposit')?.state==='paid'){run("UPDATE bookings SET state='paid' WHERE id=?",b.id);notify(b.id,'paid','owner','Pagamenti verificati','Verifica nuovamente entrambi i portali prima di confermare.');}
  }
  async function checkout(code,kind,acceptedQuote=false){
    if(!stripe)throw fail(503,'Stripe Sandbox non configurato');
    if(!['stay','deposit'].includes(kind))throw fail(400,'Pagamento non valido');
    const b=guestBooking(code);
    const p=tx(()=>{
      const current=getBooking(b.id);
      if(!['approved','paid'].includes(current.state))throw fail(409,'Richiesta non approvata');
      if(kind==='stay'&&!current.accepted){check(acceptedQuote);run("UPDATE bookings SET accepted=?,terms_version='sandbox-v1' WHERE id=?",clock(),b.id);}
      if(kind==='deposit'&&pay(b.id,'stay')?.state!=='paid')throw fail(409,'Paga prima il soggiorno');
      const prev=pay(b.id,kind);
      if(prev)return prev;
      const amount=current[kind];
      const params={mode:'payment',ui_mode:'hosted_page',origin_context:'web',adaptive_pricing:{enabled:false},client_reference_id:b.id,customer_email:current.email,
        line_items:[{quantity:1,price_data:{currency:'eur',unit_amount:amount,product_data:{name:kind==='stay'?'TEST Soft Wow Cabin – soggiorno':'TEST Soft Wow Cabin – cauzione rimborsabile'}}}],
        metadata:{booking:b.id,kind},payment_intent_data:{metadata:{booking:b.id,kind}},
        success_url:origin+'/?checkout=return',cancel_url:origin+'/?checkout=cancel',
        integration_identifier:'softwow_hosted_qmavzktr'};
      run("INSERT INTO payments(booking,kind,amount,state,created,params) VALUES(?,?,?,'creating',?,?)",b.id,kind,amount,clock(),JSON.stringify(params));
      return pay(b.id,kind);
    });
    if(p.state==='paid'||p.state==='processing')return {state:p.state};
    if(p.state==='expired')throw fail(409,'Sessione scaduta: contatta il proprietario per la riconciliazione');
    let session;
    if(p.session)session=await stripe.checkout.sessions.retrieve(p.session);
    else if(clock()-p.created>22*60*60*1000)throw fail(409,'Esito incerto: riconciliare in Stripe prima di riprovare');
    else session=await stripe.checkout.sessions.create(JSON.parse(p.params),{idempotencyKey:'swc-test-'+b.id+'-'+kind});
    tx(()=>applySession(session,pay(b.id,kind)));
    const cur=pay(b.id,kind);
    if(cur.state==='open'){
      const u=new URL(cur.url);if(u.protocol!=='https:'||u.hostname!=='checkout.stripe.com')throw Error('Invalid Checkout URL');
      return {state:cur.state,url:cur.url};
    }
    return {state:cur.state};
  }
  function confirm(id,{verifiedBothChannels}){
    check(verifiedBothChannels);
    return tx(()=>{const b=getBooking(id);if(b.state!=='paid'||pay(id,'stay')?.state!=='paid'||pay(id,'deposit')?.state!=='paid')throw fail(409,'Pagamenti non verificati');
      run("UPDATE bookings SET state='confirmed',confirmed=? WHERE id=?",clock(),id);notify(id,'confirmed','guest','Soggiorno confermato (test)','Il proprietario ha confermato il soggiorno simulato. Nessuna prenotazione reale.');return clean(getBooking(id));});
  }
  function validateRefund(r,p){
    if(!r||r.livemode!==false||r.amount!==p.amount||r.payment_intent!==p.payment_intent||r.currency!=='eur'||typeof r.id!=='string'||!r.id.startsWith('re_')||r.metadata?.booking!==p.booking||r.metadata?.kind!=='deposit')throw Error('Refund mismatch');
  }
  function applyRefund(r,p){
    validateRefund(r,p);
    const old=refundRow(p.booking);if(!old||(old.id&&old.id!==r.id))throw Error('Unexpected refund');
    if(old.state==='succeeded'&&r.status!=='succeeded')return;
    run('UPDATE refunds SET state=?,id=? WHERE booking=?',r.status,r.id,p.booking);if(r.status==='succeeded')notify(p.booking,'refunded','guest','Cauzione rimborsata (test)','Stripe ha confermato il rimborso simulato della cauzione.');
  }
  async function refundDeposit(id,{inspected}){
    check(inspected);
    if(!stripe)throw fail(503,'Stripe Sandbox non configurato');
    const p=tx(()=>{
      const b=getBooking(id),p=pay(id,'deposit');
      if(b.state!=='confirmed'||b.end>now()||p?.state!=='paid'||!p.payment_intent)throw fail(409,'Cauzione non rimborsabile prima della partenza');
      const old=refundRow(id);
      if(!old)run("INSERT INTO refunds(booking,state,created,params) VALUES(?,'creating',?,?)",id,clock(),JSON.stringify({payment_intent:p.payment_intent,amount:p.amount,metadata:{booking:id,kind:'deposit'}}));
      return p;
    });
    const row=refundRow(id);if(row.state==='succeeded')return {state:row.state};
    if(!row.id&&clock()-row.created>22*60*60*1000)throw fail(409,'Esito rimborso incerto: riconciliare su Stripe');
    const r=row.id?await stripe.refunds.retrieve(row.id):await stripe.refunds.create(JSON.parse(row.params),{idempotencyKey:'swc-test-refund-'+id});
    tx(()=>applyRefund(r,p));return {state:refundRow(id).state};
  }
  async function webhook(raw,signature,secret){
    if(!stripe||!secret)throw fail(503,'Webhook non configurato');
    let event;try{event=stripe.webhooks.constructEvent(raw,signature,secret);}catch{throw fail(400,'Firma non valida');}
    if(event.livemode!==false||typeof event.id!=='string')throw fail(400,'Evento non Sandbox');
    if(query('SELECT id FROM events WHERE id=?',event.id))return {received:true};
    const checkoutEvents=['checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.async_payment_failed','checkout.session.expired'];
    const refundEvents=['refund.created','refund.updated','refund.failed'];
    if(checkoutEvents.includes(event.type)){
      const s=await stripe.checkout.sessions.retrieve(event.data.object.id);
      tx(()=>{
        if(query('SELECT id FROM events WHERE id=?',event.id))return;
        const p=pay(s.metadata?.booking,s.metadata?.kind);if(!p)throw Error('Pending payment not ready');
        applySession(s,p);run('INSERT INTO events VALUES(?)',event.id);
      });
    }else if(refundEvents.includes(event.type)){
      const r=await stripe.refunds.retrieve(event.data.object.id);
      tx(()=>{if(query('SELECT id FROM events WHERE id=?',event.id))return;const p=pay(r.metadata?.booking,'deposit');if(!p)throw Error('Refund not ready');applyRefund(r,p);run('INSERT INTO events VALUES(?)',event.id);});
    }
    return {received:true};
  }
  return {availability,request,approve,reject,cancelUnpaid,block,unblock,list,guest:code=>clean(guestBooking(code)),checkout,confirm,refundDeposit,webhook,close:()=>db.close()};
}
