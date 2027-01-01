import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomUUID } from 'node:crypto';
import { hash } from './core-hash.mjs';
import { simpleAgreement } from './simple-agreement.mjs';
import { partnerCode, partnerProfile, commissionCents } from './partners.mjs';

export const CLEANING = 15000, SECURITY = 30000;
const DAY=86400000;
export { hash };
export const isoDay = ms => new Date(ms).toISOString().slice(0,10);
export const romeDay = ms => new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome'}).format(ms);
const date = s => {
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s))||isoDay(Date.parse(s))!==s) throw Error('Invalid date');
  return Date.parse(s);
};
const cents = v => {if(!Number.isSafeInteger(v)||v<0||v>10000000)throw Error('Invalid cents');return v;};
const check = (v,m) => {if(!v)throw Error(m);};
const done = s => ['paid','bank_paid'].includes(s);
const final = s => ['paid','bank_paid','released','captured','expired','failed'].includes(s);
export function pricedOffer(input,now=Date.now(),balanceDays=30){
  const start=date(input.start),end=date(input.end),nights=(end-start)/DAY;
  check(input.calendarReviewed===true&&input.sheetBlocked===true,'Verify availability and reserve dates in the existing Sheet first');
  check(nights>=1&&nights<=28&&input.start>=romeDay(now),'Invalid stay');
  check(Number.isInteger(input.guests)&&input.guests>=1&&input.guests<=4,'Invalid guests');
  check(Number.isInteger(input.taxable)&&input.taxable>=0&&input.taxable<=input.guests,'Invalid taxable guests');
  check(/^[A-Za-z0-9._%+\-]+@[^\s@]+\.[^\s@]+$/.test(input.email||'')&&input.email.length<=160,'Invalid email');
  check(typeof input.requestId==='string'&&/^[a-zA-Z0-9_-]{5,100}$/.test(input.requestId),'Missing request ID');
  check(typeof input.guestName==='string'&&input.guestName.trim().length>=2&&input.guestName.length<=100,'Invalid guest');
  const stay=cents(input.stayCents);check(stay>0,'Missing accommodation price');
  const tax=cents(input.taxCents);check(tax===Math.min(nights,12)*input.taxable*200,'Confirm current municipal tax or exemption before issue');
  const total=stay+CLEANING+tax, subtotal=stay+CLEANING;
  const full=(start-date(romeDay(now)))/DAY<=balanceDays;
  const advance=full?total:Math.round(subtotal*.30);
  const partner=partnerCode(input.partner||'');
  const expiry=now+24*3600000;
  return {requestId:input.requestId,guestName:input.guestName.trim(),email:input.email,start:input.start,end:input.end,guests:input.guests,taxable:input.taxable,nights,partner,stay,cleaning:CLEANING,tax,total,advance,balance:total-advance,full,expires:expiry,balanceDue:isoDay(start-balanceDays*DAY),created:now};
}

// Conservative planning window, not a promise of issuer validity. The actual
// Stripe capture_before is authoritative and always checked after authorisation.
export function securityEligibility(d,now=Date.now(),extendedAuthorization=false){
  const requiredUntil=date(d.end)+DAY;
  return requiredUntil<=now+(extendedAuthorization?29:4)*DAY;
}

export class Store{
  constructor(path,{simpleSandbox=false}={}){
    this.simpleSandbox=simpleSandbox;
    this.db=new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON');
    this.db.exec(`CREATE TABLE IF NOT EXISTS offers(
      id TEXT PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, request_id TEXT UNIQUE NOT NULL,
      start TEXT NOT NULL, end TEXT NOT NULL, data TEXT NOT NULL, read_at INTEGER,
      contract_hash TEXT, contract_ref TEXT, signed_at INTEGER, revoked INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS ops(
      id TEXT PRIMARY KEY, offer_id TEXT NOT NULL REFERENCES offers(id), kind TEXT NOT NULL,
      attempt INTEGER NOT NULL, state TEXT NOT NULL, amount INTEGER NOT NULL,
      params TEXT, created INTEGER NOT NULL, session_id TEXT UNIQUE, intent_id TEXT,
      url TEXT, capture_before INTEGER, captured INTEGER, bank_ref TEXT,
      UNIQUE(offer_id,kind,attempt));
    CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sandbox_acceptances(offer_id TEXT PRIMARY KEY REFERENCES offers(id), version TEXT NOT NULL, digest TEXT NOT NULL, document TEXT NOT NULL, accepted_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS partners(code TEXT PRIMARY KEY, profile TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sheet_confirmations(offer_id TEXT PRIMARY KEY REFERENCES offers(id), synced_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS partner_commissions(
      offer_id TEXT PRIMARY KEY REFERENCES offers(id), received_rent INTEGER NOT NULL,
      amount INTEGER NOT NULL, evidence TEXT NOT NULL, reviewed_at INTEGER NOT NULL);
    `);
  }
  tx(fn){this.db.exec('BEGIN IMMEDIATE');try{const r=fn();this.db.exec('COMMIT');return r;}catch(e){this.db.exec('ROLLBACK');throw e;}}
  create(input,now=Date.now()){
    const data=pricedOffer(input,now,this.simpleSandbox?14:30),id=randomUUID(),token=randomBytes(32).toString('base64url');
    return this.tx(()=>{
      if(this.simpleSandbox)check(/@example\.invalid$/i.test(data.email),'Simple checkout is for fictional sandbox guests only');
      data.simpleDemo=this.simpleSandbox;
      if(this.simpleSandbox&&typeof input.bridgeVersion==='string'&&/^[a-f0-9]{64}$/.test(input.bridgeVersion))data.bridgeVersion=input.bridgeVersion;
      if(data.partner){
        const profile=this.partner(data.partner);
        // Freeze the mutually approved commercial terms, not user-supplied rate.
        data.partnerAgreement=profile?.status==='approved'?{code:profile.code,rateBps:profile.rateBps,agreementRef:profile.agreementRef}:null;
      }
      check(!this.db.prepare('SELECT id FROM offers WHERE revoked=0 AND start<? AND end>?').get(data.end,data.start),'An offer already reserves these nights; reconcile and revoke it first');
      this.db.prepare('INSERT INTO offers(id,token_hash,request_id,start,end,data) VALUES(?,?,?,?,?,?)').run(id,hash(token),data.requestId,data.start,data.end,JSON.stringify(data));
      return {id,token,data};
    });
  }
  partner(code){
    const row=this.db.prepare('SELECT profile FROM partners WHERE code=?').get(partnerCode(code));
    return row?JSON.parse(row.profile):null;
  }
  setPartner(input){
    const p=partnerProfile(input);
    this.db.prepare('INSERT INTO partners VALUES(?,?) ON CONFLICT(code) DO UPDATE SET profile=excluded.profile').run(p.code,JSON.stringify(p));
    return p;
  }
  reviewCommission(id,input,now=Date.now()){
    return this.tx(()=>{
      const o=this.get(id);check(o&&!o.revoked,'Offer is not active');
      const d=o.data,a=d.partnerAgreement;
      check(a&&a.code===d.partner,'No approved agreement frozen when offer was issued');
      check(romeDay(now)>d.end,'Review after checkout day');
      check(this.public(id,now).fullyPaid,'Rental not fully paid');
      check(input.completed===true&&input.refundsReconciled===true,'Verify actual completed stay and all refunds');
      check(Number.isSafeInteger(input.rentReceivedCents)&&input.rentReceivedCents>=0&&input.rentReceivedCents<=d.stay,'Reconcile only actual accommodation rent received');
      const evidence=String(input.evidence||'').trim();check(evidence.length>=4&&evidence.length<=160,'Missing reconciliation reference');
      check(!this.db.prepare('SELECT 1 FROM partner_commissions WHERE offer_id=?').get(id),'Commission already reviewed; reconcile adjustments separately');
      const amount=commissionCents(input.rentReceivedCents,a.rateBps);
      this.db.prepare('INSERT INTO partner_commissions VALUES(?,?,?,?,?)').run(id,input.rentReceivedCents,amount,evidence,now);
      return {offerId:id,code:a.code,rateBps:a.rateBps,rentReceivedCents:input.rentReceivedCents,commissionCents:amount,status:'reviewed_not_paid'};
    });
  }
  partnerReport(){
    // Owner-only: no guest names, emails, access tokens or banking references.
    return this.db.prepare('SELECT id,data,revoked FROM offers ORDER BY start').all().flatMap(o=>{
      const d=JSON.parse(o.data);if(!d.partner)return [];
      const c=this.db.prepare('SELECT received_rent,amount FROM partner_commissions WHERE offer_id=?').get(o.id);
      const paid=this.public(o.id).fullyPaid,rate=d.partnerAgreement?.rateBps??null;
      return [{offerId:o.id,requestId:d.requestId,partner:d.partner,start:d.start,end:d.end,rentCents:d.stay,rateBps:rate,estimatedCommissionCents:rate===null?null:commissionCents(d.stay,rate),commissionReviewedCents:c?.amount??null,status:o.revoked?'revoked':c?'reviewed_not_paid':rate===null?'no_approved_agreement':paid?'awaiting_stay_and_reconciliation':'awaiting_payment'}];
    });
  }
  get(id){const r=this.db.prepare('SELECT * FROM offers WHERE id=?').get(id);return r?{...r,data:JSON.parse(r.data)}:null;}
  token(token){if(typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token))return null;const r=this.db.prepare('SELECT id FROM offers WHERE token_hash=? AND revoked=0').get(hash(token));return r?this.get(r.id):null;}
  list(id){return this.db.prepare('SELECT * FROM ops WHERE offer_id=? ORDER BY created,attempt').all(id);}
  op(id){return this.db.prepare('SELECT * FROM ops WHERE id=?').get(id);}
  last(id,kind){return this.db.prepare('SELECT * FROM ops WHERE offer_id=? AND kind=? ORDER BY attempt DESC LIMIT 1').get(id,kind);}
  ack(id,now=Date.now()){const o=this.get(id);check(o&&!o.revoked&&now<o.data.expires,'Offer expired');this.db.prepare('UPDATE offers SET read_at=COALESCE(read_at,?) WHERE id=?').run(now,id);}
  sign(id,contractHash,ref,now=Date.now()){
    check(/^[a-f0-9]{64}$/.test(contractHash)&&typeof ref==='string'&&ref.trim().length>=4&&ref.length<=160,'Missing verified signature evidence');
    const o=this.get(id);check(o&&!o.revoked&&now<o.data.expires&&!o.signed_at,'Invalid offer or signature already recorded');
    this.db.prepare('UPDATE offers SET contract_hash=?,contract_ref=?,signed_at=? WHERE id=?').run(contractHash,ref,now,id);
  }
  demoAgreement(id){
    const o=this.get(id);check(this.simpleSandbox&&o?.data.simpleDemo&&!o.revoked,'Demo unavailable');
    return simpleAgreement(o);
  }
  acceptDemo(id,digest,now=Date.now()){
    return this.tx(()=>{
      const o=this.get(id),doc=this.demoAgreement(id);
      check(now<o.data.expires&&digest===doc.digest,'Expired or changed terms');
      this.db.prepare('INSERT OR IGNORE INTO sandbox_acceptances VALUES(?,?,?,?,?)').run(id,doc.version,doc.digest,doc.document,now);
      this.ack(id,now);
    });
  }
  demoAccepted(id){return !!this.db.prepare('SELECT 1 FROM sandbox_acceptances WHERE offer_id=?').get(id);}
  stage(id,kind,now=Date.now()){
    const o=this.get(id);check(o&&!o.revoked&&o.read_at&&(o.signed_at||(this.simpleSandbox&&o.data.simpleDemo&&this.demoAccepted(id))),'Contract signature and reading acknowledgement required');
    const d=o.data,advance=this.last(id,'advance'),balance=this.last(id,'balance');
    if(kind==='advance'){
      check(now<d.expires||done(advance?.state),'Offer expired');
      return {o,amount:d.advance};
    }
    check(done(advance?.state),'Advance not verified');
    if(kind==='balance'){check(d.balance>0&&romeDay(now)<=d.start,'No balance due');return {o,amount:d.balance};}
    check(kind==='security'&&(d.balance===0||done(balance?.state)),'Full payment required');
    check(date(romeDay(now))>=date(d.start)-DAY&&romeDay(now)<=d.start,'Security hold is requested no earlier than one day before arrival');
    return {o,amount:SECURITY};
  }
  reserve(id,kind,mode,paramsFn,now=Date.now()){
    return this.tx(()=>{
      const previous=this.last(id,kind);
      if(previous&&done(previous.state))return previous;
      const {o,amount}=this.stage(id,kind,now);
      if(previous&&!['failed','expired','released'].includes(previous.state)) {
        check((mode==='bank')===(previous.state==='bank_pending'),'An existing payment method is pending; contact the host');
        return previous;
      }
      check(!(kind==='security'&&mode==='bank'),'Security requires card authorisation');
      const opId=randomUUID(),attempt=(previous?.attempt||0)+1;
      const params=mode==='stripe'?paramsFn(o,kind,opId,amount,now):null;
      this.db.prepare('INSERT INTO ops(id,offer_id,kind,attempt,state,amount,params,created) VALUES(?,?,?,?,?,?,?,?)').run(opId,id,kind,attempt,mode==='bank'?'bank_pending':'creating',amount,params?JSON.stringify(params):null,now);
      return this.op(opId);
    });
  }
  attach(id,session){
    this.tx(()=>{
      const p=this.op(id);check(p&&(!p.session_id||p.session_id===session.id),'Stripe session mismatch');
      this.db.prepare("UPDATE ops SET session_id=?,url=?,state=CASE WHEN state='creating' THEN 'open' ELSE state END WHERE id=?").run(session.id,session.url||null,id);
    });
  }
  apply(id,snapshot,eventId=null){
    return this.tx(()=>{
      if(eventId&&this.db.prepare('SELECT 1 FROM events WHERE id=?').get(eventId))return false;
      const p=this.op(id);check(p&&p.params,'Unknown payment operation');
      check(!p.session_id||p.session_id===snapshot.sessionId,'Stripe session mismatch');
      check(!p.intent_id||!snapshot.intentId||p.intent_id===snapshot.intentId,'Stripe intent mismatch');
      // Never replace a settled or released operation with stale nonterminal state.
      if(!final(p.state)||p.state===snapshot.state||
        (['failed','expired'].includes(p.state)&&['paid','held','captured'].includes(snapshot.state))){
        this.db.prepare('UPDATE ops SET session_id=?,intent_id=COALESCE(?,intent_id),state=?,capture_before=?,captured=? WHERE id=?').run(snapshot.sessionId,snapshot.intentId,snapshot.state,snapshot.captureBefore,snapshot.captured,id);
      }
      if(eventId)this.db.prepare('INSERT INTO events VALUES(?,?)').run(eventId,Date.now());
      return true;
    });
  }
  bankPaid(id,kind,amount,ref){
    return this.tx(()=>{
      const p=this.last(id,kind);check(p?.state==='bank_pending'&&p.amount===amount&&typeof ref==='string'&&ref.trim().length>=4,'Reconcile the exact cleared transfer first');
      this.db.prepare("UPDATE ops SET state='bank_paid',bank_ref=? WHERE id=?").run(ref,p.id);
    });
  }
  revoke(id){
    return this.tx(()=>{
      check(this.list(id).every(p=>['expired','failed','released'].includes(p.state)),'Active or paid operations need manual reconciliation');
      this.db.prepare('UPDATE offers SET revoked=1 WHERE id=?').run(id);
    });
  }
  public(id,now=Date.now(),extendedAuthorization=false){
    const o=this.get(id),d=o.data;
    const steps=['advance','balance','security'].map(kind=>{
      const p=this.last(id,kind);
      let allowed=false;try{this.stage(id,kind,now);allowed=true;}catch{}
      const needsAlternative=kind==='security'&&!securityEligibility(d,now,extendedAuthorization)&&(!p||['failed','expired','released'].includes(p.state));
      if(needsAlternative)allowed=false;
      return {kind,amount:kind==='advance'?d.advance:kind==='balance'?d.balance:SECURITY,allowed,needsAlternative,state:p?.state||'not_started',captureBefore:p?.capture_before||null,coverageOk:kind==='security'&&p?.state==='held'?Boolean(p.capture_before&&p.capture_before*1000>=date(d.end)+DAY):null,captured:p?.captured||null};
    });
    const first=this.last(id,'advance'),second=this.last(id,'balance');
    return {id,guestName:d.guestName,start:d.start,end:d.end,guests:d.guests,nights:d.nights,stay:d.stay,cleaning:d.cleaning,tax:d.tax,total:d.total,advance:d.advance,balance:d.balance,balanceDue:d.balanceDue,expires:d.expires,acknowledged:!!o.read_at,signed:!!o.signed_at,simpleDemo:!!(this.simpleSandbox&&d.simpleDemo),demoAccepted:this.demoAccepted(id),confirmed:done(first?.state),fullyPaid:done(first?.state)&&(d.balance===0||done(second?.state)),steps};
  }
}

