'use strict';
const $=id=>document.getElementById(id);
let language='it',data=null,view=null,guestCode='',adminKey='';
const tr=(a,b)=>language==='it'?a:b;
const message=(el,s)=>el.textContent=s;
const euro=v=>v==null?'—':new Intl.NumberFormat(language,{style:'currency',currency:'EUR'}).format(v/100);
const date=n=>new Date(n).toISOString().slice(0,10);
const today=()=>data?.today||date(Date.now());
const monthFor=s=>new Date(s.slice(0,7)+'-01T00:00:00Z');
const nextMonth=(v,n)=>new Date(Date.UTC(v.getUTCFullYear(),v.getUTCMonth()+n,1));
const stateLabels={requested:['Da valutare','Pending review'],approved:['Approvata · pagamento aperto','Approved · payment open'],paid:['Pagamenti verificati · in attesa di conferma','Payments verified · awaiting confirmation'],confirmed:['Confermata (test)','Confirmed (test)'],rejected:['Rifiutata','Declined'],cancelled:['Annullata','Cancelled']};
const state=v=>{const x=stateLabels[v];return x?tr(...x):v;};
async function api(path,body,owner=false){
 const options=body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json',...(owner?{Authorization:'Bearer '+adminKey}:{})},body:JSON.stringify(body)};
 const r=await fetch('/api/'+path,options);const j=await r.json();if(!r.ok)throw Error(j.error||'Errore');return j;
}
function make(tag,content,cls){const n=document.createElement(tag);if(content!=null)n.textContent=content;if(cls)n.className=cls;return n;}
function draw(){
 if(!view)view=monthFor(today());$('month').textContent=new Intl.DateTimeFormat(language,{month:'long',year:'numeric',timeZone:'UTC'}).format(view);
 const grid=$('calendar');grid.replaceChildren();
 const days=language==='it'?['Lun','Mar','Mer','Gio','Ven','Sab','Dom']:['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
 days.forEach(d=>grid.append(make('div',d,'weekday')));
 const y=view.getUTCFullYear(),m=view.getUTCMonth(),pad=(view.getUTCDay()+6)%7;
 for(let i=0;i<pad;i++)grid.append(make('div',''));
 const cutoff=date(Date.parse(today()+'T00:00:00Z')+365*86400000);
 for(let i=1;i<=new Date(Date.UTC(y,m+1,0)).getUTCDate();i++){
   const d=date(Date.UTC(y,m,i)),past=d<today()||d>cutoff,busy=!data||data.occupied.some(r=>r.start<=d&&d<r.end);
   const b=make('button',i,'day '+(past?'past':busy?'busy':'free'));b.type='button';b.disabled=past||busy;b.setAttribute('aria-label',d);
   if(d===$('start').value||d===$('end').value)b.classList.add('chosen');
   b.onclick=()=>{if(!$('start').value||$('end').value||d<=$('start').value){$('start').value=d;$('end').value='';}else $('end').value=d;draw();};grid.append(b);
 }
 $('prev').disabled=view<=monthFor(today());$('next').disabled=nextMonth(view,1)>monthFor(cutoff);
}
async function refresh(){try{data=await api('availability');if(!view)view=monthFor(data.today);$('start').min=data.today;$('end').min=data.today;message($('calendarNote'),data.mode==='demo'?tr('Calendari dimostrativi · date fittizie','Demo calendars · fictional dates'):tr('Calendari iCal consultati · disponibilità indicativa','iCal read · indicative availability'));}catch(e){data=null;message($('calendarNote'),e.message);}draw();}
function setLanguage(){document.documentElement.lang=language;$('language').textContent=language==='it'?'EN':'IT';document.querySelectorAll('[data-it][data-en]').forEach(n=>n.textContent=n.dataset[language]);draw();refresh();if(guestCode)lookup();}
$('language').onclick=()=>{language=language==='it'?'en':'it';setLanguage();};
$('prev').onclick=()=>{view=nextMonth(view,-1);draw();};$('next').onclick=()=>{view=nextMonth(view,1);draw();};$('refresh').onclick=refresh;
$('requestForm').onsubmit=async e=>{e.preventDefault();const button=e.submitter;button.disabled=true;try{
 const result=await api('request',{start:$('start').value,end:$('end').value,guests:Number($('guests').value),name:$('name').value,email:$('email').value,testConsent:$('consent').checked,website:$('website').value});
 guestCode=result.code;sessionStorage.setItem('swcTestCode',guestCode);$('code').value=guestCode;
 message($('requestStatus'),tr('Richiesta di prova inviata. Conserva il codice privato qui sotto.','Test request sent. Keep your private code below.'));await lookup();$('guestCard').scrollIntoView({behavior:'smooth'});
 }catch(e){message($('requestStatus'),e.message);}finally{button.disabled=false;}};
async function lookup(){try{
 const b=await api('guest',{code:guestCode});sessionStorage.setItem('swcTestCode',guestCode);
 const g=$('guestStatus');g.replaceChildren(make('h3',state(b.state)),make('p',b.start+' → '+b.end+' · '+b.guests+' '+tr('ospiti','guests')),make('p',tr('Soggiorno','Stay')+' '+euro(b.stay)+' · '+tr('Cauzione','Deposit')+' '+euro(b.deposit)),make('p',tr('Stato pagamenti','Payment status')+': '+b.stayState+' / '+b.depositState+' · '+tr('Rimborso','Refund')+': '+b.refundState,'muted'));
 $('payStay').hidden=b.state!=='approved'||['paid','processing','expired'].includes(b.stayState);
 $('quoteTerms').hidden=$('payStay').hidden||b.quoteAccepted;
 $('payDeposit').hidden=b.state!=='approved'||b.stayState!=='paid'||['paid','processing','expired'].includes(b.depositState);
 }catch(e){$('payStay').hidden=$('payDeposit').hidden=$('quoteTerms').hidden=true;message($('guestStatus'),e.message);}}
$('lookupForm').onsubmit=e=>{e.preventDefault();guestCode=$('code').value.trim();lookup();};
async function startPayment(kind,button){button.disabled=true;try{const r=await api('checkout',{code:guestCode,kind,acceptedQuote:$('acceptQuote').checked});if(r.url){sessionStorage.setItem('swcTestCode',guestCode);location.assign(r.url);}else await lookup();}catch(e){message($('guestStatus'),e.message);}finally{button.disabled=false;}}
$('payStay').onclick=()=>startPayment('stay',$('payStay'));$('payDeposit').onclick=()=>startPayment('deposit',$('payDeposit'));
$('ownerToggle').onclick=()=>{$('owner').hidden=!$('owner').hidden;if(!$('owner').hidden)$('owner').scrollIntoView({behavior:'smooth'});};
$('adminForm').onsubmit=e=>{e.preventDefault();adminKey=$('adminKey').value;$('adminKey').value='';loadAdmin();};
async function action(path,params){try{await api('admin/'+path,params,true);message($('adminStatus'),'Operazione completata (test).');await loadAdmin();await refresh();}catch(e){message($('adminStatus'),e.message);}}
function button(container,label,handler){const b=make('button',label);b.type='button';b.onclick=handler;container.append(b);}
async function loadAdmin(){try{
 const r=await api('admin/list',{},true);const list=$('adminList');list.replaceChildren();if(!r.bookings.length)list.append(make('p','Nessuna richiesta di prova.'));
 for(const b of r.bookings){
   const el=make('article',null,'adminrow');el.append(make('h3',state(b.state)),make('p',b.start+' → '+b.end+' · '+b.guests+' ospiti'),make('p',b.name+' · '+b.email),make('p','Soggiorno '+euro(b.stay)+' · Cauzione '+euro(b.deposit)+' · '+b.stayState+'/'+b.depositState+' · Rimborso '+b.refundState,'muted'));
   if(b.state==='requested'){
     const amt=make('input');amt.type='number';amt.min='1';amt.max='20000';amt.step='.01';amt.placeholder='Totale soggiorno in euro';amt.setAttribute('aria-label','Prezzo totale soggiorno');
     const c=make('input');c.type='checkbox';const label=make('label',null,'check');label.append(c,make('span','Ho controllato che non ci siano prenotazioni e ho bloccato le date su entrambi i portali (simulazione).'));el.append(amt,label);
     button(el,'Approva preventivo',()=>action('approve',{id:b.id,stayCents:Math.round(Number(amt.value)*100),verifiedBothChannels:c.checked}));button(el,'Rifiuta',()=>{if(confirm('Rifiutare la richiesta di test?'))action('reject',{id:b.id});});
   }
   if(b.state==='approved')button(el,'Annulla se nessun pagamento',()=>{if(confirm('Confermi assenza di pagamenti? Lo sblocco sui portali resta manuale.'))action('cancel-unpaid',{id:b.id,verifiedNoPayments:true});});
   if(b.state==='paid')button(el,'Conferma soggiorno di test',()=>{if(confirm('Hai verificato di nuovo entrambi i portali?'))action('confirm',{id:b.id,verifiedBothChannels:true});});
   if(b.state==='confirmed'&&b.refundState!=='succeeded')button(el,'Rimborsa cauzione TEST',()=>{if(confirm('Confermi verifica della casa e partenza avvenuta?'))action('refund',{id:b.id,inspected:true});});
   list.append(el);
 }
 $('outbox').replaceChildren();r.outbox.forEach(n=>{const el=make('article',null,'adminrow');el.append(make('strong',n.subject),make('p',n.recipient==='owner'?'Proprietario':'Ospite','muted'),make('p',n.body));$('outbox').append(el);});
 $('blocks').replaceChildren();r.blocks.forEach(b=>{const el=make('div',b.start+' → '+b.end,'adminrow');button(el,'Togli blocco locale',()=>{if(confirm('Rimuovere il blocco dimostrativo?'))action('unblock',{id:b.id});});$('blocks').append(el);});
 }catch(e){message($('adminStatus'),e.message);}};
$('blockForm').onsubmit=e=>{e.preventDefault();action('block',{start:$('blockStart').value,end:$('blockEnd').value});};
try{guestCode=sessionStorage.getItem('swcTestCode')||'';}catch{}if(guestCode){$('code').value=guestCode;lookup();}
refresh();
