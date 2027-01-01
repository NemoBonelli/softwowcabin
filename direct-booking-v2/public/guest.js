const $=id=>document.getElementById(id);
let lang=navigator.language?.startsWith('it')?'it':'en',offer,demo;
const dict={
 en:{test:'TEST ENVIRONMENT — no real payment',welcome:'YOUR MOUNTAIN STAY',summaryTitle:'Your stay',paymentTitle:'Payments',contractTitle:'Rental agreement',contractText:'Read the personalised agreement supplied by the host. Sign it using the separate electronic-signature process before paying. These checkboxes are not an electronic signature.',readText:'I confirm that I have read the rental agreement.',termsText:'I have read the cancellation and payment terms.',securityText:'I have read the €300 security authorisation terms.',ack:'Record acknowledgement',signed:'Signed agreement verified by host.',unsigned:'Awaiting host verification of the signed agreement.',secure:'Secure checkout hosted by Stripe. Apple Pay and other enabled wallets appear on eligible devices and cards. Tourist tax is itemised separately.',alternatives:'Prefer a booking platform?',altNote:'Check the current prices and conditions. A separate platform booking must only be made after contacting the host to cancel this offer.',stay:'Accommodation',clean:'Final cleaning & bed linen',tax:'Tourist tax',total:'Total stay',guest:'guests',night:'nights',balance:'Balance due',valid:'Offer valid until',advance:'Advance / full payment',remaining:'Balance and tourist tax',security:'Refundable security authorisation',pay:'Continue to Stripe',bank:'Bank transfer',not_started:'Not paid',creating:'Preparing payment',open:'Payment waiting',processing:'Payment processing',paid:'Paid',bank_pending:'Waiting for cleared transfer',bank_paid:'Bank transfer confirmed',held:'Authorised — not charged',captured:'Captured — check with host',released:'Released',expired:'Expired',failed:'Payment failed',securityHelp:'Credit card hold only. The bank may take time to release it; availability and expiry depend on the card. Do not use another payment until the host confirms.',linkError:'Open your private offer link or contact the host.',returnMsg:'Payment submitted; checking confirmation. Reload if processing.',issue:'Action unavailable. Please contact the host.',contact:'Contact Soft Wow Cabin'},
 it:{test:'AMBIENTE DI TEST — nessun pagamento reale',welcome:'IL TUO SOGGIORNO IN MONTAGNA',summaryTitle:'Il tuo soggiorno',paymentTitle:'Pagamenti',contractTitle:'Contratto di locazione',contractText:'Leggi il contratto personalizzato inviato dal proprietario. Sottoscrivilo con la procedura di firma elettronica separata prima del pagamento. Le spunte non costituiscono sottoscrizione elettronica.',readText:'Dichiaro di aver letto il contratto di locazione.',termsText:'Ho letto le condizioni di pagamento e cancellazione.',securityText:'Ho letto le condizioni della cauzione di 300 €.',ack:'Registra presa visione',signed:'Contratto sottoscritto verificato dal proprietario.',unsigned:'In attesa di verifica del contratto sottoscritto.',secure:'Pagamento protetto su Stripe. Apple Pay e gli altri wallet abilitati compaiono su dispositivi e carte idonei. Imposta di soggiorno indicata separatamente.',alternatives:'Preferisci un portale?',altNote:'Verifica prezzi e condizioni aggiornati. Prima di prenotare su un altro portale, contatta il proprietario per annullare questa offerta.',stay:'Locazione',clean:'Pulizie finali e biancheria',tax:'Imposta di soggiorno',total:'Totale soggiorno',guest:'ospiti',night:'notti',balance:'Saldo entro',valid:'Offerta valida fino al',advance:'Acconto / pagamento integrale',remaining:'Saldo e imposta di soggiorno',security:'Preautorizzazione cauzionale',pay:'Continua su Stripe',bank:'Bonifico bancario',not_started:'Non pagato',creating:'Preparazione pagamento',open:'In attesa di pagamento',processing:'Pagamento in elaborazione',paid:'Pagato',bank_pending:'In attesa di accredito del bonifico',bank_paid:'Bonifico confermato',held:'Preautorizzata — non incassata',captured:'Incassata — contatta il proprietario',released:'Sbloccata',expired:'Scaduta',failed:'Pagamento non riuscito',securityHelp:'Solo blocco sulla carta. I tempi di sblocco dipendono dalla banca; verifica scadenza con il proprietario. Non duplicare il pagamento.',linkError:'Apri il link privato della tua offerta o contatta il proprietario.',returnMsg:'Pagamento inviato; verifica in corso. Ricarica se in elaborazione.',issue:'Operazione non disponibile. Contatta il proprietario.',contact:'Contatta Soft Wow Cabin'}
};
const t=()=>dict[lang],eur=c=>new Intl.NumberFormat(lang,{style:'currency',currency:'EUR'}).format(c/100);
const el=(tag,text,klass)=>{const a=document.createElement(tag);if(text!==undefined)a.textContent=text;if(klass)a.className=klass;return a;};
async function api(path,data){const res=await fetch(path,{method:data?'POST':'GET',headers:data?{'content-type':'application/json'}:{},body:data?JSON.stringify(data):undefined,credentials:'same-origin'});if(!res.ok)throw Error('request unavailable');return res.json();}
function say(s){$('notice').textContent=s;}
function render(){
  document.documentElement.lang=lang;$('lang').textContent=lang==='it'?'EN':'IT';
  for(const id of ['test','welcome','summaryTitle','paymentTitle','contractTitle','contractText','readText','termsText','securityText','ack','secure','alternatives','altNote'])$(id).textContent=t()[id];
  $('email').textContent=t().contact;
  if(!offer)return;
  $('offer').hidden=false;$('greeting').textContent=offer.guestName;$('details').textContent=offer.start+' → '+offer.end+' · '+offer.nights+' '+t().night+' · '+offer.guests+' '+t().guest;
  $('summary').replaceChildren(...['stay','clean','tax','total'].map(k=>{const row=el('div');row.append(el('dt',t()[k]),el('dd',eur(offer[k==='clean'?'cleaning':k])));return row;}));
  $('deadline').textContent=t().valid+' '+new Date(offer.expires).toLocaleString(lang)+(offer.balance?' · '+t().balance+' '+offer.balanceDue:'');
  const simple=offer.simpleDemo, pending=simple&&!offer.confirmed;
  $('simple').hidden=!pending;
  $('checks').hidden=simple||offer.acknowledged;
  $('signatureStatus').textContent=simple?(offer.demoAccepted?(lang==='it'?'Accettazione di prova registrata.':'Test acknowledgement recorded.'): ''):(offer.signed?t().signed:t().unsigned);
  if(simple){
    $('contractText').textContent=lang==='it'?'Simulazione: consulta il riepilogo, accetta e passa al pagamento di prova.':'Demo: review the summary, accept and continue to test payment.';
    $('demoSummary').textContent=lang==='it'?'Leggi le condizioni di prova':'Read the demo agreement';
    $('demoConsentText').textContent=lang==='it'?'Accetto le condizioni della simulazione (nessun effetto contrattuale).':'I accept the demo terms (no legal effect).';
    $('demoPay').textContent=(lang==='it'?'Accetta e paga ':'Accept and pay ')+eur(offer.advance);
    $('demoPay').disabled=!demo||!$('demoConsent').checked;
    $('demoDownload').textContent=lang==='it'?'Scarica riepilogo':'Download summary';
    if(demo)$('demoTerms').textContent=demo.document;
  }
  if(pending){
    const rows=[['advance',offer.advance],['remaining',offer.balance],['security',30000]].filter(([k,value])=>value>0);
    $('steps').replaceChildren(...rows.map(([k,value])=>{
      const card=el('div',undefined,'step');
      card.append(el('h3',k==='advance'?(lang==='it'?'Da pagare ora':'Due now'):t()[k]),el('p',eur(value),'amount'));
      if(k==='remaining')card.append(el('p',t().balance+' '+offer.balanceDue,'small'));
      if(k==='security')card.append(el('p',lang==='it'?'Separata, prima dell’arrivo. Modalità da concordare.':'Separate before arrival. Method to be agreed.','small'));
      return card;
    }));
    return;
  }
  $('steps').replaceChildren(...offer.steps.filter(s=>s.amount>0&&!pending&&(!simple||s.kind!=='security'||s.allowed||s.state!=='not_started')).map(s=>{
    const card=el('div',undefined,'step'),key=s.kind==='balance'?'remaining':s.kind;
    card.append(el('h3',t()[key]),el('p',eur(s.amount),'amount'),el('p',t()[s.state]||s.state,'status'));
    if(s.kind==='security')card.append(el('p',t().securityHelp,'small'));
    if(s.needsAlternative)card.append(el('p',lang==='it'?'Per questo soggiorno il blocco carta ordinario potrebbe scadere prima del controllo finale. Contatta il proprietario per concordare una cauzione alternativa; nessun addebito automatico.':'For this stay, a standard card hold may expire before the final inspection. Contact the host to agree an alternative security deposit; no automatic charge.','status'));
    if(s.captureBefore)card.append(el('p',new Date(s.captureBefore*1000).toLocaleString(lang),'small'));
    if(s.kind==='security'&&s.coverageOk===false)card.append(el('p',lang==='it'?'La durata del blocco non copre con sufficiente margine il check-out: contatta il proprietario per la soluzione alternativa.':'Hold validity is insufficient to cover checkout with a buffer: contact the host for an alternative.','status'));
    if(s.allowed&&!['paid','bank_paid','held','captured','processing'].includes(s.state)){
      const buttons=el('div',undefined,'btnrow');
      if(s.state!=='bank_pending'){
        const btn=el('button',t().pay);btn.addEventListener('click',async()=>{btn.disabled=true;try{const p=await api('/api/checkout',{kind:s.kind});if(p.url&&new URL(p.url).origin==='https://checkout.stripe.com'){location.assign(p.url);return;}await load();}catch{say(t().issue);}finally{btn.disabled=false;}});buttons.append(btn);
        card.append(el('p',offer.googlePay?'Apple Pay · Google Pay · Visa · Mastercard':'Apple Pay · Visa · Mastercard','wallets'));
      }
      if(offer.bankEnabled&&s.kind!=='security'&&['not_started','bank_pending','failed','expired'].includes(s.state)){
        const btn=el('button',t().bank,'secondary');btn.addEventListener('click',async()=>{btn.disabled=true;try{const p=await api('/api/bank',{kind:s.kind});buttons.replaceChildren(el('pre',[p.payee,p.iban,p.reference,eur(p.amount)].join('\n')));say(t().bank_pending);}catch{say(t().issue);}finally{btn.disabled=false;}});buttons.append(btn);
      }
      card.append(buttons);
    }return card;
  }));
}
async function load(){offer=await api('/api/offer');demo=offer.simpleDemo?await api('/api/demo-agreement'):null;render();}
$('demoConsent').addEventListener('change',()=>{$('demoPay').disabled=!demo||!$('demoConsent').checked});
$('demoDownload').addEventListener('click',()=>{if(!demo)return;const url=URL.createObjectURL(new Blob([demo.document],{type:'text/plain;charset=utf-8'}));const a=el('a');a.href=url;a.download='soft-wow-demo-agreement.txt';a.click();URL.revokeObjectURL(url);});
$('demoPay').addEventListener('click',async()=>{if(!demo||!$('demoConsent').checked)return;$('demoPay').disabled=true;try{const p=await api('/api/accept-and-checkout',{accepted:true,digest:demo.digest});if(p.url&&new URL(p.url).origin==='https://checkout.stripe.com'){location.assign(p.url);return;}await load();}catch{say(t().issue);}finally{$('demoPay').disabled=!$('demoConsent').checked;}});

$('lang').addEventListener('click',()=>{lang=lang==='it'?'en':'it';render();});
$('ack').addEventListener('click',async()=>{try{await api('/api/ack',{read:$('read').checked,terms:$('terms').checked,security:$('security').checked});await load();say('');}catch{say(t().issue);}});
(async()=>{try{const token=location.hash.slice(1);if(token){await api('/api/session',{token});history.replaceState(null,'','/guest');}await load();say(location.search?t().returnMsg:'');}catch{render();say(t().linkError);}})();

