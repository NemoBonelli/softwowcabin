import http from 'node:http';
import { timingSafeEqual, createHash } from 'node:crypto';
import { readFileSync, mkdirSync, chmodSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store, pricedOffer } from './core.mjs';
import { paymentService } from './payments.mjs';
import { sheetBridge, matchesRequest } from './sheet-bridge.mjs';

const root=dirname(fileURLToPath(import.meta.url));
const files={ '/guest':['guest.html','text/html; charset=utf-8'], '/guest.js':['guest.js','text/javascript; charset=utf-8'], '/guest.css':['guest.css','text/css; charset=utf-8'] };
const cookie=req=>(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('sw_guest='))?.slice(9);
const body=async(req,limit=16384)=>{let n=0,parts=[];for await(const chunk of req){n+=chunk.length;if(n>limit)throw Error('Payload too large');parts.push(chunk);}return Buffer.concat(parts);};
const json=async req=>JSON.parse((await body(req)).toString()||'{}');
const send=(res,status,data)=>{res.statusCode=status;res.setHeader('content-type','application/json; charset=utf-8');res.end(JSON.stringify(data));};
const sec=res=>{res.setHeader('cache-control','no-store');res.setHeader('referrer-policy','no-referrer');res.setHeader('x-content-type-options','nosniff');res.setHeader('x-frame-options','DENY');res.setHeader('content-security-policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");};
export function createServer({store,stripe,webhookSecret,base,bankIban='',bankPayee='',secure=true,extendedAuthorization=false,googlePay=false,adminToken='',bridge=null}){
  const pay=paymentService(store,stripe,base,{extendedAuthorization});
  const origin=new URL(base).origin;
  // Sandbox-only owner console; long random token lives in the server's secret store.
  const ownerEnabled=store.simpleSandbox && typeof adminToken==='string' && adminToken.length>=32;
  const digest=v=>createHash('sha256').update(v).digest();
  const authorized=req=>ownerEnabled&&timingSafeEqual(digest(req.headers.authorization||''),digest('Bearer '+adminToken));
  const ownerFiles={'/owner':['owner.html','text/html; charset=utf-8'],'/owner.js':['owner.js','text/javascript; charset=utf-8'],'/owner.css':['owner.css','text/css; charset=utf-8']};
  const ownerSummary=id=>{
    const o=store.get(id),d=o.data,p=store.public(id);
    return {id,start:d.start,end:d.end,requestId:d.requestId,guestName:d.guestName,partner:d.partner||'',total:d.total,advance:d.advance,balance:d.balance,balanceDue:d.balanceDue,expires:d.expires,confirmed:p.confirmed,fullyPaid:p.fullyPaid,revoked:!!o.revoked,bridgeLinked:!!d.bridgeVersion,sheetConfirmed:!!store.db.prepare('SELECT 1 FROM sheet_confirmations WHERE offer_id=?').get(id),steps:p.steps.map(({kind,state})=>({kind,state}))};
  };
  return http.createServer(async(req,res)=>{
    sec(res);const path=new URL(req.url,base).pathname;
    try{
      if(req.method==='GET'&&ownerFiles[path]){
        if(!ownerEnabled)return send(res,404,{error:'Not found'});
        const [file,mime]=ownerFiles[path];res.setHeader('content-type',mime);res.end(readFileSync(resolve(root,'public',file)));return;
      }
      if(path.startsWith('/api/owner/')){
        if(!ownerEnabled)return send(res,404,{error:'Not found'});
        if(!authorized(req))return send(res,401,{error:'Access denied'});
        if(req.method==='POST'&&req.headers.origin!==origin)return send(res,403,{error:'Origin not authorised'});
        // Do not accept real guest details in the owner rehearsal.
        if(req.method==='GET'&&path==='/api/owner/config')return send(res,200,{bridgeEnabled:!!bridge});
        if(req.method==='POST'&&path==='/api/owner/import'){
          if(!bridge)return send(res,409,{error:'Collegamento al foglio di prova non configurato.'});
          try{const v=await json(req),record=await bridge.read(v.requestId);
            if(record.status!=='DA VALUTARE')throw Error('Request status');
            return send(res,200,{input:record.input});
          }catch{return send(res,409,{error:'Richiesta di prova non disponibile o non quotata.'});}
        }
        if(req.method==='POST'&&path==='/api/owner/reconcile'){
          if(!bridge)return send(res,409,{error:'Collegamento al foglio di prova non configurato.'});
          try{
            const v=await json(req),o=store.get(v.offerId);
            if(!o||o.revoked||!o.data.bridgeVersion||!store.public(o.id).confirmed)throw Error('Not settled');
            const r=await bridge.confirm(o.data.requestId,o.data.bridgeVersion);
            if(!r.confirmed||r.version!==o.data.bridgeVersion)throw Error('Mismatch');
            store.db.prepare('INSERT OR IGNORE INTO sheet_confirmations VALUES(?,?)').run(o.id,Date.now());
            return send(res,200,{offer:ownerSummary(o.id)});
          }catch{return send(res,409,{error:'Conferma non disponibile: verifica pagamento, blocco e richiesta nel foglio di prova.'});}
        }
        if(req.method==='GET'&&path==='/api/owner/offers'){
          return send(res,200,store.db.prepare('SELECT id FROM offers ORDER BY start, id').all().map(row=>ownerSummary(row.id)));
        }
        if(req.method==='POST'&&(path==='/api/owner/quote'||path==='/api/owner/offers')){
          const input=await json(req);delete input.bridgeVersion;
          if(!/@example\.invalid$/i.test(input.email||''))return send(res,400,{error:'Usa soltanto un indirizzo di prova @example.invalid.'});
          try{
            const d=pricedOffer(input,Date.now(),14);
            const record=bridge?await bridge.read(input.requestId):null;
            if(bridge&&!matchesRequest(input,record))throw Error('Quote changed');

            if(path.endsWith('/quote'))return send(res,200,{stay:d.stay,cleaning:d.cleaning,tax:d.tax,total:d.total,advance:d.advance,balance:d.balance,balanceDue:d.balanceDue,nights:d.nights});
            if(bridge){
              if(store.db.prepare('SELECT 1 FROM offers WHERE request_id=?').get(input.requestId))throw Error('Duplicate request');
              const held=await bridge.reserve(input.requestId,record.version);
              if(!held.held||held.version!==record.version)throw Error('Hold mismatch');
              input.bridgeVersion=record.version;
            }
            const o=store.create(input);return send(res,201,{offer:ownerSummary(o.id),guestLink:base+'/guest#'+o.token});
          }catch{return send(res,409,{error:'Controlla date, dati, importi e blocco calendario. Una richiesta duplicata o sovrapposta non può essere emessa. Se il foglio ha già registrato un blocco, riconcilialo prima di riprovare.'});}
        }
        return send(res,404,{error:'Not found'});
      }
      if(req.method==='GET'&&files[path]){
        const [file,mime]=files[path];res.setHeader('content-type',mime);res.end(readFileSync(resolve(root,'public',file)));return;
      }
      if(req.method==='POST'&&path==='/webhook'){
        let evt;try{evt=stripe.webhooks.constructEvent(await body(req,1024*1024),req.headers['stripe-signature'],webhookSecret);}catch{return send(res,400,{error:'Invalid signature'});}
        try{await pay.event(evt);return send(res,200,{received:true});}catch{return send(res,503,{error:'Retry later'});}
      }
      if(req.method==='POST'&&req.headers.origin!==origin)return send(res,403,{error:'Origin not authorised'});
      if(req.method==='POST'&&path==='/api/session'){
        const v=await json(req),o=store.token(v.token);if(!o)return send(res,401,{error:'Invalid offer link'});
        res.setHeader('set-cookie','sw_guest='+v.token+'; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000'+(secure?'; Secure':''));
        return send(res,200,{ok:true});
      }
      const o=store.token(cookie(req));if(!o)return send(res,401,{error:'Open your private offer link'});
      if(req.method==='GET'&&path==='/api/offer')return send(res,200,{...store.public(o.id,Date.now(),extendedAuthorization),googlePay,bankEnabled:!!(bankIban&&bankPayee)});
      if(req.method==='GET'&&path==='/api/demo-agreement')return send(res,200,store.demoAgreement(o.id));
      if(req.method==='POST'&&path==='/api/accept-and-checkout'){
        const v=await json(req);
        if(v.accepted!==true||typeof v.digest!=='string')return send(res,400,{error:'Agreement acknowledgement required'});
        store.acceptDemo(o.id,v.digest);
        return send(res,200,await pay.start(o.id,'advance'));
      }
      if(req.method==='POST'&&path==='/api/ack'){
        const v=await json(req);if(v.read!==true||v.terms!==true||v.security!==true)return send(res,400,{error:'All acknowledgements required'});
        store.ack(o.id);return send(res,200,{ok:true});
      }
      if(req.method==='POST'&&path==='/api/checkout'){
        const v=await json(req);if(!['advance','balance','security'].includes(v.kind))return send(res,400,{error:'Invalid step'});
        return send(res,200,await pay.start(o.id,v.kind));
      }
      if(req.method==='POST'&&path==='/api/bank'){
        if(!bankIban||!bankPayee)return send(res,409,{error:'Contact the host for bank payment'});
        const v=await json(req);if(!['advance','balance'].includes(v.kind))return send(res,400,{error:'Invalid step'});
        const p=store.reserve(o.id,v.kind,'bank',()=>null);
        if(p.state!=='bank_pending')return send(res,409,{error:'Payment already reconciled'});
        return send(res,200,{iban:bankIban,payee:bankPayee,reference:'SW-'+p.id,amount:p.amount,state:p.state});
      }
      return send(res,404,{error:'Not found'});
    }catch(e){return send(res,409,{error:'Operation not available. Contact Soft Wow Cabin or reopen your secure link.'});}
  });
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  // This branch is deliberately sandbox-only. Never start it with a live key.
  const key=process.env.STRIPE_SECRET_KEY||'',secret=process.env.STRIPE_WEBHOOK_SECRET||'',base=process.env.PUBLIC_BASE_URL||'';
  if(!/^(rk|sk)_test_/.test(key)||!secret.startsWith('whsec_')||!/^https:\/\//.test(base)||new URL(base).pathname!=='/')throw Error('Sandbox-only: configure test key, webhook secret and HTTPS public origin in secret storage');
  const db=resolve(process.env.BOOKING_DB||'data/booking.sqlite');mkdirSync(dirname(db),{recursive:true,mode:0o700});
  const Stripe=(await import('stripe')).default;
  const stripe=new Stripe(key,{apiVersion:'2026-12-16.endive',maxNetworkRetries:2});
  const store=new Store(db,{simpleSandbox:process.env.SIMPLE_SANDBOX_CHECKOUT==='true'});chmodSync(db,0o600);
  const bridgeUrl=process.env.SW_BRIDGE_TEST_URL||'',bridgeSecret=process.env.SW_BRIDGE_HMAC_SECRET||'';
  if((bridgeUrl||bridgeSecret)&&(!store.simpleSandbox||!bridgeUrl||!bridgeSecret))throw Error('Configure both sandbox bridge settings only in simple sandbox');
  const bridge=bridgeUrl?sheetBridge({url:bridgeUrl,secret:bridgeSecret}):null;
  createServer({store,stripe,webhookSecret:secret,base:base.replace(/\/$/,''),bankIban:process.env.TEST_BANK_IBAN||'',bankPayee:process.env.TEST_BANK_PAYEE||'',extendedAuthorization:process.env.STRIPE_EXTENDED_AUTHORIZATION==='verified',googlePay:process.env.STRIPE_GOOGLE_PAY==='verified',adminToken:process.env.SANDBOX_OWNER_TOKEN||'',bridge}).listen(Number(process.env.PORT||3000),()=>console.log('Soft Wow Cabin sandbox server listening'));
}

