import { SECURITY, securityEligibility } from './core.mjs';
function line(name,amount){return {quantity:1,price_data:{currency:'eur',unit_amount:amount,product_data:{name}}};}
export function checkoutParams(base,o,kind,opId,amount,now,{extendedAuthorization=false}={}){
  const d=o.data;
  const metadata={offer_id:o.id,operation_id:opId,kind,environment:'sandbox',...(d.partner?{partner_code:d.partner}:{} )};
  const params={mode:'payment',ui_mode:'hosted_page',origin_context:'web',integration_identifier:'softwow_hosted_qmavtpsk',client_reference_id:o.id,metadata,payment_intent_data:{metadata},currency:'eur',customer_email:d.email,locale:'auto',adaptive_pricing:{enabled:false},success_url:base+'/guest?payment=returned',cancel_url:base+'/guest?payment=cancelled',expires_at:Math.floor(Math.min(now+3600000,kind==='advance'?d.expires:Infinity)/1000)};
  if(params.expires_at-Math.floor(now/1000)<1800)throw Error('Offer nearly expired; contact host');
  const short=d.start+' – '+d.end;
  if(kind==='security'){
    if(!securityEligibility(d,now,extendedAuthorization))throw Error('Security hold cannot safely cover the stay; contact host for a separately agreed alternative');
    params.line_items=[line('Refundable security authorisation / Cauzione '+short,SECURITY)];
    params.allowed_payment_method_types=['card'];
    params.payment_intent_data.capture_method='manual';
    if(extendedAuthorization)params.payment_method_options={card:{request_extended_authorization:'if_available'}};
  }else{
    // Keep dynamic method selection within agreed eligible types. Wallets use card.
    params.allowed_payment_method_types=['card','link','bancontact','ideal','wero','p24'];
    // Do not collect tourist tax in advance instalment, except for full payment.
    const all=kind==='advance'&&d.full;
    if(all) params.line_items=[line('Accommodation / Locazione '+short,d.stay),line('Final cleaning & linen / Pulizie',d.cleaning),...(d.tax?[line('Tourist tax / Imposta di soggiorno',d.tax)]:[])];
    else if(kind==='advance')params.line_items=[line('30% advance / Acconto '+short,amount)];
    else params.line_items=[line('Remaining balance / Saldo '+short,d.balance-d.tax),...(d.tax?[line('Tourist tax / Imposta di soggiorno',d.tax)]:[])].filter(x=>x.price_data.unit_amount>0);
  }
  return params;
}
export function snapshotPayment(op,session){
  if(session.livemode!==false||session.mode!=='payment'||session.currency!=='eur'||session.amount_total!==op.amount||
    session.metadata?.operation_id!==op.id||session.metadata?.offer_id!==op.offer_id||session.metadata?.kind!==op.kind||
    session.metadata?.environment!=='sandbox')throw Error('Stripe payment mismatch');
  const pi=typeof session.payment_intent==='object'?session.payment_intent:null;
  if(pi&&(pi.livemode!==false||pi.currency!=='eur'||pi.amount!==op.amount||pi.metadata?.operation_id!==op.id))throw Error('Stripe payment intent mismatch');
  let state='open',captureBefore=null,captured=null;
  if(session.status==='expired')state='expired';
  else if(op.kind==='security'){
    if(pi?.status==='requires_capture'){
      state='held';captureBefore=pi.latest_charge?.payment_method_details?.card?.capture_before||null;
    }else if(pi?.status==='canceled')state='released';
    else if(pi?.status==='succeeded'){state='captured';captured=pi.amount_received;}
    else if(session.status==='complete')state='processing';
  } else if(session.status==='complete'&&session.payment_status==='paid'&&pi?.status==='succeeded'&&pi.amount_received===op.amount){
    state='paid';
  } else if(session.status==='complete'){
    state=pi?.status==='requires_payment_method'||pi?.status==='canceled'?'failed':'processing';
  }
  return {sessionId:session.id,intentId:pi?.id||null,state,captureBefore,captured};
}
export function paymentService(store,stripe,base,{extendedAuthorization=false}={}){
  const locks=new Map();
  async function serial(key,fn){
    const previous=locks.get(key)||Promise.resolve();
    const next=previous.catch(()=>{}).then(fn);
    locks.set(key,next);try{return await next;}finally{if(locks.get(key)===next)locks.delete(key);}
  }
  async function refresh(id,sessionId,eventId=null){
    return serial(id,async()=>{
      const op=store.op(id);if(!op)throw Error('Operation missing');
      const session=await stripe.checkout.sessions.retrieve(sessionId,{expand:['payment_intent.latest_charge']});
      const snapshot=snapshotPayment(op,session);
      store.apply(id,snapshot,eventId);return store.op(id);
    });
  }
  async function start(id,kind){
    const op=store.reserve(id,kind,'stripe',(o,k,key,amount,now)=>checkoutParams(base,o,k,key,amount,now,{extendedAuthorization}));
    if(['paid','bank_paid','held','captured'].includes(op.state))return {state:op.state};
    if(op.session_id){
      const fresh=await refresh(op.id,op.session_id);
      if(fresh.state==='open'&&fresh.url)return {state:'open',url:fresh.url};
      return {state:fresh.state};
    }
    // A lost response is retried using the same operation and exactly the same params.
    if(Date.now()-op.created>20*3600000)throw Error('Unresolved Stripe request; contact host to reconcile');
    const params=JSON.parse(op.params);
    const session=await stripe.checkout.sessions.create(params,{idempotencyKey:op.id});
    snapshotPayment(op,session);store.attach(op.id,session);
    return {state:'open',url:session.url};
  }
  async function event(e){
    if(e.livemode!==false)throw Error('Live events are not accepted');
    if(store.db.prepare('SELECT 1 FROM events WHERE id=?').get(e.id))return;
    if(!['checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.async_payment_failed','checkout.session.expired','payment_intent.amount_capturable_updated','payment_intent.canceled','payment_intent.succeeded','payment_intent.payment_failed'].includes(e.type))return;
    const obj=e.data.object,id=obj.metadata?.operation_id;if(!id)return; // unrelated sandbox object
    const op=store.op(id);if(!op)throw Error('Operation missing');
    const sid=e.type.startsWith('checkout.')?obj.id:op.session_id;
    if(!sid)throw Error('Session attachment pending');
    await refresh(id,sid,e.id);
  }
  return {start,event,refresh};
}
