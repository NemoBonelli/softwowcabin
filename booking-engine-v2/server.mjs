import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { mkdirSync, chmodSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { timingSafeEqual } from 'node:crypto';
import { makeEngine, calendarProvider, fail, hash } from './engine.mjs';

const publicDir=fileURLToPath(new URL('./public/',import.meta.url));
const staticFiles={'/':['index.html','text/html; charset=utf-8'],'/index.html':['index.html','text/html; charset=utf-8'],'/app.js':['app.js','application/javascript; charset=utf-8'],'/style.css':['style.css','text/css; charset=utf-8']};
function equal(a,b){return timingSafeEqual(Buffer.from(hash(a)),Buffer.from(hash(b)));}
async function body(req,limit=32768){
  const chunks=[];let n=0;
  for await(const part of req){n+=part.length;if(n>limit)throw fail(413,'Richiesta troppo grande');chunks.push(part);}
  return Buffer.concat(chunks);
}
export function makeServer({engine,adminKey,origin,webhookSecret,calendarMode='demo'}){
  if(typeof adminKey!=='string'||adminKey.length<32)throw Error('ADMIN_KEY: minimum 32 characters');
  const limits=new Map();
  function limit(req,max){
    const ip=req.socket.remoteAddress, now=Date.now();
    if(limits.size>1000)for(const [k,v] of limits)if(v.until<now)limits.delete(k);
    if(limits.size>=2000&&!limits.has(ip))throw fail(429,'Riprova tra poco');
    let r=limits.get(ip);if(!r||r.until<=now)r={until:now+60000,count:0};
    r.count++;limits.set(ip,r);if(r.count>max)throw fail(429,'Troppe richieste');
  }
  return http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');res.setHeader('X-Robots-Tag','noindex, nofollow');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' https://softwowcabin.com https://www.softwowcabin.com; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
    const send=(status,value)=>{res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');res.end(JSON.stringify(value));};
    try{
      const path=new URL(req.url,'http://localhost').pathname;
      if(req.method==='GET'&&staticFiles[path]){const [file,type]=staticFiles[path];res.setHeader('Content-Type',type);res.end(await readFile(resolve(publicDir,file)));return;}
      if(req.method==='POST'&&path==='/api/stripe/webhook'){const raw=await body(req,1_000_000);send(200,await engine.webhook(raw,req.headers['stripe-signature'],webhookSecret));return;}
      if(!path.startsWith('/api/'))throw fail(404,'Pagina non trovata');
      limit(req,path==='/api/request'?25:150);
      if(req.method==='GET'&&path==='/api/availability'){send(200,{...await engine.availability(),mode:calendarMode});return;}
      if(req.method!=='POST')throw fail(405,'Metodo non consentito');
      if(req.headers.origin&&req.headers.origin!==origin)throw fail(403,'Origine non autorizzata');
      if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))throw fail(415,'JSON richiesto');
      if(path.startsWith('/api/admin/')){
        const auth=req.headers.authorization||'';
        if(!auth.startsWith('Bearer ')||!equal(auth.slice(7),adminKey))throw fail(401,'Accesso proprietario richiesto');
      }
      let data;try{data=JSON.parse((await body(req)).toString());}catch(e){if(e.status)throw e;throw fail(400,'JSON non valido');}
      if(!data||typeof data!=='object'||Array.isArray(data))throw fail(400,'Dati non validi');
      let result;
      switch(path){
        case '/api/request': result=await engine.request(data);break;
        case '/api/guest': result=engine.guest(data.code);break;
        case '/api/checkout': result=await engine.checkout(data.code,data.kind,data.acceptedQuote);break;
        case '/api/admin/list': result=engine.list();break;
        case '/api/admin/approve': result=engine.approve(data.id,data);break;
        case '/api/admin/reject': result=engine.reject(data.id);break;
        case '/api/admin/cancel-unpaid': result=engine.cancelUnpaid(data.id,data);break;
        case '/api/admin/confirm': result=engine.confirm(data.id,data);break;
        case '/api/admin/refund': result=await engine.refundDeposit(data.id,data);break;
        case '/api/admin/block': result=engine.block(data);break;
        case '/api/admin/unblock': result=engine.unblock(data.id);break;
        default:throw fail(404,'Operazione non trovata');
      }
      send(200,result);
    }catch(e){send(e.status||500,{error:e.status?e.message:'Operazione non completata. Verificare e riprovare.'});}
  });
}
async function start(){
  // No production path or live key exists in this branch.
  if(process.env.NODE_ENV==='production'||process.env.STRIPE_LIVEMODE==='true')throw Error('Sandbox only');
  const key=process.env.STRIPE_TEST_KEY;
  if(key&&!/^rk_test_[A-Za-z0-9_]+$/.test(key))throw Error('Restricted Sandbox key required (rk_test_)');
  let stripe=null;
  if(key){
    const {default:Stripe}=await import('stripe');
    stripe=new Stripe(key,{apiVersion:'2026-12-16.endive',maxNetworkRetries:2,timeout:15000});
  }
  if(key&&!process.env.STRIPE_WEBHOOK_SECRET?.startsWith('whsec_'))throw Error('Sandbox webhook secret required');
  const port=Number(process.env.PORT||8787);const baseUrl=process.env.BASE_URL||'http://localhost:'+port;
  const path=resolve(process.env.DB_PATH||'data/sandbox.sqlite');mkdirSync(dirname(path),{recursive:true,mode:0o700});process.umask(0o077);
  const calendarMode=process.env.CALENDAR_MODE||'demo';
  const engine=makeEngine({dbPath:path,stripe,calendar:calendarProvider({mode:calendarMode,bookingUrl:process.env.BOOKING_ICAL,airbnbUrl:process.env.AIRBNB_ICAL}),baseUrl});
  chmodSync(path,0o600);
  const server=makeServer({engine,adminKey:process.env.ADMIN_KEY,origin:new URL(baseUrl).origin,webhookSecret:process.env.STRIPE_WEBHOOK_SECRET,calendarMode});
  // Local by default. Hosted sandbox requires an authenticated reverse proxy and TLS.
  server.listen(port,process.env.HOST||'127.0.0.1',()=>console.log('Soft Wow Sandbox listening on port '+port));
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))start().catch(e=>{console.error('Sandbox startup failed:',e.message);process.exit(1);});
