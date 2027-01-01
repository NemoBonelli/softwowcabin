import {createHmac,randomBytes} from 'node:crypto';
const ID=/^[A-Za-z0-9_-]{5,100}$/;
const VERSION=/^[a-f0-9]{64}$/;
export function sheetBridge({url,secret,fetchImpl=fetch}){
 const endpoint=new URL(url);
 if(endpoint.protocol!=='https:'||endpoint.hostname!=='script.google.com'||!/^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(endpoint.pathname)||endpoint.search||endpoint.hash||endpoint.username||endpoint.password||typeof secret!=='string'||secret.length<32)throw Error('Invalid sandbox bridge settings');
 async function send(action,requestId,extra={}){
  if(!ID.test(requestId))throw Error('Invalid request ID');
  const payload=JSON.stringify({action,requestId,...extra}),ts=Date.now(),nonce=randomBytes(16).toString('hex');
  const sig=createHmac('sha256',secret).update(ts+'\n'+nonce+'\n'+payload).digest('hex');
  const res=await fetchImpl(endpoint.href,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({ts,nonce,payload,sig}),redirect:'follow',signal:AbortSignal.timeout(25000)});
  if(!res.ok||!['script.google.com','script.googleusercontent.com'].includes(new URL(res.url||endpoint.href).hostname))throw Error('Calendar bridge unavailable');
  const data=await res.json();if(data.ok!==true||!data.result)throw Error('Bridge '+String(data.code||'unavailable').replace(/[^A-Z_]/g,'').slice(0,32));
  const result=data.result;
  if((result.requestId||result.input?.requestId)!==requestId||!VERSION.test(result.version))throw Error('Unexpected bridge response');
  return result;
 }
 return {
  read:requestId=>send('read',requestId),
  reserve:(requestId,version)=>{if(!VERSION.test(version))throw Error('Invalid quote version');return send('reserve',requestId,{version,calendarReviewed:true,sheetBlocked:true});},
  confirm:(requestId,version)=>{if(!VERSION.test(version))throw Error('Invalid quote version');return send('confirm',requestId,{version});}
 };
}
export function matchesRequest(input,record){
 if(!record||record.status!=='DA VALUTARE'||!record.input||!VERSION.test(record.version))return false;
 const a=record.input;
 return ['requestId','start','end','guests','taxable','guestName','email','stayCents','taxCents','partner'].every(k=>String(input[k]??'')===String(a[k]??''));
}
