const $=id=>document.getElementById(id);
let key='',quoted=null;
const money=c=>new Intl.NumberFormat('it-IT',{style:'currency',currency:'EUR'}).format(c/100);
const text=(tag,value,cls)=>{const a=document.createElement(tag);a.textContent=value;if(cls)a.className=cls;return a;};
const msg=value=>{$('message').textContent=value;};
const date=d=>d.toISOString().slice(0,10);
const today=new Date(),start=new Date(today.getTime()+35*86400000),end=new Date(start.getTime()+7*86400000);
$('start').value=date(start);$('end').value=date(end);$('start').min=date(today);$('end').min=date(today);
$('request').value='demo-'+crypto.randomUUID();
function recalcTax(){const nights=(Date.parse($('end').value)-Date.parse($('start').value))/86400000; if(nights>0)$('tax').value=(Math.min(nights,12)*Number($('taxable').value)*2).toFixed(2);}
recalcTax();
for(const id of ['start','end','taxable'])$(id).addEventListener('change',recalcTax);
function input(){return {requestId:$('request').value,start:$('start').value,end:$('end').value,guestName:$('guest').value,email:$('email').value,guests:Number($('guests').value),taxable:Number($('taxable').value),stayCents:Math.round(Number($('stay').value)*100),taxCents:Math.round(Number($('tax').value)*100),partner:$('partner').value,calendarReviewed:$('checked').checked,sheetBlocked:$('blocked').checked};}
async function api(path,body){const r=await fetch('/api/owner/'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+key,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,cache:'no-store'});const d=await r.json();if(!r.ok)throw Error(d.error||'Operazione non disponibile.');return d;}
function showOffers(rows){
 const out=$('offers');out.replaceChildren();if(!rows.length){out.append(text('p','Nessuna offerta emessa.'));return;}
 for(const r of rows){const row=document.createElement('article');row.className='offer';const left=document.createElement('div'),center=document.createElement('div'),right=document.createElement('div');left.append(text('strong',r.guestName),text('p',r.start+' → '+r.end),text('p',r.requestId+(r.partner?' · '+r.partner:'')));center.append(text('strong',money(r.total)),text('p','Acconto: '+money(r.advance)),text('p','Saldo: '+money(r.balance)));right.append(text('strong',r.revoked?'Revocata':r.fullyPaid?'Pagata':r.confirmed?'Acconto verificato':'Offerta in attesa','status'),text('p','Valida fino al '+new Date(r.expires).toLocaleString('it-IT')));row.append(left,center,right);out.append(row);}
}
$('loginForm').addEventListener('submit',async e=>{e.preventDefault();key=$('key').value;try{showOffers(await api('offers'));$('login').hidden=true;$('workspace').hidden=false;$('key').value='';msg('');}catch{key='';msg('Accesso non riuscito.');}});
$('logout').addEventListener('click',()=>location.reload());
$('refresh').addEventListener('click',async()=>{try{showOffers(await api('offers'));msg('');}catch(e){msg(e.message);}});
$('offerForm').addEventListener('input',()=>{quoted=null;$('issue').disabled=true;$('quote').replaceChildren(text('p','Dati modificati: ricalcola il preventivo.'));$('linkBox').hidden=true;});
$('offerForm').addEventListener('submit',async e=>{e.preventDefault();const snapshot=input();try{const q=await api('quote',snapshot);if(JSON.stringify(snapshot)!==JSON.stringify(input()))return;quoted=snapshot;const out=$('quote');out.replaceChildren();const rows=[['Locazione',q.stay],['Pulizie e biancheria',q.cleaning],['Imposta di soggiorno',q.tax],['Totale',q.total,'total'],['Da pagare ora',q.advance,'due'],['Saldo',q.balance],['Cauzione separata',30000]];for(const [label,c,cls] of rows){const row=document.createElement('div');row.className='amountRow '+(cls||'');row.append(text('span',label),text('strong',money(c)));out.append(row);}out.append(text('p',q.balance?'Saldo entro '+q.balanceDue:'Soggiorno da saldare interamente.'));$('issue').disabled=false;msg('');}catch(e){msg(e.message);}});
$('issue').addEventListener('click',async()=>{if(!quoted)return;$('issue').disabled=true;try{const result=await api('offers',quoted);quoted=null;$('guestLink').value=result.guestLink;$('open').href=result.guestLink;$('linkBox').hidden=false;msg('Offerta di prova creata. Nessun pagamento o messaggio inviato.');showOffers(await api('offers'));}catch(e){msg(e.message);}});
$('copy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('guestLink').value);msg('Link copiato.');}catch{$('guestLink').select();msg('Seleziona e copia il link.');}});
