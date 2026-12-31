import http from 'node:http';
import { readFileSync, mkdirSync, chmodSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from './core.mjs';
import { paymentService } from './payments.mjs';

const root=dirname(fileURLToPath(import.meta.url));
const files={ '/guest':['guest.html','text/html; charset=utf-8'], '/guest.js':['guest.js','text/javascript; charset=utf-8'], '/guest.css':['guest.css','text/css; charset=utf-8'] };
const cookie=req=>(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('sw_guest='))?.slice(9);
const body=async(req,limit=16384)=>{let n=0,parts=[];for await(const chunk of req){n+=chunk.length;if(n>limit)throw Error('Payload too large');parts.push(chunk);}return Buffer.concat(parts);};
const json=async req=>JSON.parse((await body(req)).toString()||'{}');
const send=(res,status,data)=>{res.statusCode=status;res.setHeader('content-type','application/json; charset=utf-8');res.end(JSON.stringify(data));};
const sec=res=>{res.setHeader('cache-control','no-store');res.setHeader('referrer-policy','no-referrer');res.setHeader('x-content-type-options','nosniff');res.setHeader('x-frame-options','DENY');res.setHeader('content-security-policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");};
export function createServer({store,stripe,webhookSecret,base,bankIban='',bankPayee='',secure=true,extendedAuthorization=false,googlePay=false}){
  const pay=paymentService(store,stripe,base,{extendedAuthorization});
  const origin=new URL(base).origin;
  return http.createServer(async(req,res)=>{
    sec(res);const path=new URL(req.url,base).pathname;
    try{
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
  createServer({store,stripe,webhookSecret:secret,base:base.replace(/\/$/,''),bankIban:process.env.TEST_BANK_IBAN||'',bankPayee:process.env.TEST_BANK_PAYEE||'',extendedAuthorization:process.env.STRIPE_EXTENDED_AUTHORIZATION==='verified',googlePay:process.env.STRIPE_GOOGLE_PAY==='verified'}).listen(Number(process.env.PORT||3000),()=>console.log('Soft Wow Cabin sandbox server listening'));
}
