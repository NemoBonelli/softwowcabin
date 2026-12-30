import {readFileSync} from 'node:fs';
const template=readFileSync(new URL('./CONTRATTO_BOZZA_IT_EN.md',import.meta.url),'utf8');
const fmt=c=>new Intl.NumberFormat('it-IT',{style:'currency',currency:'EUR'}).format(c/100);
const clean=(value,label,limit=400)=>{
  if(typeof value!=='string'||value.trim().length<2||value.length>limit||/[\x00-\x1f\x7f]/.test(value))throw Error('Missing or invalid '+label);
  // Markdown table delimiters in private input must never break the template.
  return value.trim().replaceAll('|','¦').replaceAll('*','∗');
};
const time=value=>{if(typeof value!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(value))throw Error('Invalid agreed time');return value;};
export function contractDraft(offer,fields){
  if(!offer||offer.revoked)throw Error('Offer unavailable');
  const d=offer.data;
  const values={
    'Locatore / Landlord':clean(fields.landlord,'landlord'),
    'Conduttore / Tenant':clean(d.guestName,'tenant name')+' · '+clean(d.email,'tenant contact')+' · '+clean(fields.tenantDetails,'required tenant details'),
    'Immobile / Property':"Soft Wow Cabin, Grand Villard, Sauze d'Oulx (TO), Italia; "+clean(fields.property,'verified property details'),
    'Prenotazione / Booking':offer.id,
    'Arrivo / Check-in':d.start+' · '+time(fields.checkInTime)+' Europe/Rome',
    'Partenza / Check-out':d.end+' · '+time(fields.checkOutTime)+' Europe/Rome',
    'Occupanti / Occupants':d.guests+' / 4 (max)'+(fields.occupants?' · '+clean(fields.occupants,'occupant details'):''),
    'Canone / Rent':fmt(d.stay),
    'Pulizie finali e biancheria / Final cleaning and bed linen':fmt(d.cleaning),
    'Imposta di soggiorno / Tourist tax':fmt(d.tax)+' · '+d.taxable+' taxable guest(s) · '+d.nights+' night(s) · '+clean(fields.taxNote,'verified tax/exemptions'),
    'Totale soggiorno / Total stay':fmt(d.total),
    'Acconto / Advance':fmt(d.advance)+' · '+new Intl.DateTimeFormat('it-IT',{timeZone:'Europe/Rome',dateStyle:'short',timeStyle:'short'}).format(d.expires),
    'Saldo + imposta / Balance + tourist tax':d.balance?fmt(d.balance)+' · '+d.balanceDue:'EUR 0 — included in full initial payment',
    'Modalità cauzione / Security method':fields.securityMethod?clean(fields.securityMethod,'agreed security method'):'DA CONCORDARE / TO BE AGREED BEFORE SIGNING',
    'Allegati / Attachments':fields.attachments?clean(fields.attachments,'dated attachment references'):'DA ALLEGARE / PROVIDE BEFORE SIGNING',
    'Versione / Version':'2026-12-30 rev02 — BOZZA / DRAFT'
  };
  return template.split('\n').map(line=>{
    if(!line.startsWith('| '))return line;
    const label=line.split('|')[1].trim();
    return Object.hasOwn(values,label)?'| '+label+' | '+values[label]+' |':line;
  }).join('\n').replace('[versione e link/copia]',clean(fields.privacyNotice,'privacy notice reference')).replace('[version and link/copy]',clean(fields.privacyNotice,'privacy notice reference'));
}
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;");
const inline=s=>escape(s).replace(/\*\*(.+?)\*\*/g,'<strong>$1</strong>');
export function printContractHtml(markdown){
  const html=[];let table=false,list=false;
  for(const raw of markdown.split('\n')){
    const line=raw.trim();
    if(line.startsWith('|')){
      if(list){html.push('</ul>');list=false;}
      if(!table){html.push('<table>');table=true;}
      const cells=line.split('|').slice(1,-1).map(x=>x.trim());
      if(cells.every(x=>/^[-:]+$/.test(x)))continue;
      html.push('<tr>'+cells.map(c=>'<td>'+inline(c)+'</td>').join('')+'</tr>');continue;
    }
    if(table){html.push('</table>');table=false;}
    if(line.startsWith('- ')){
      if(!list){html.push('<ul>');list=true;}
      html.push('<li>'+inline(line.slice(2))+'</li>');continue;
    }
    if(list){html.push('</ul>');list=false;}
    if(line.startsWith('## '))html.push('<h2>'+inline(line.slice(3))+'</h2>');
    else if(line.startsWith('# '))html.push('<h1>'+inline(line.slice(2))+'</h1>');
    else if(line)html.push('<p>'+inline(line)+'</p>');
  }
  if(table)html.push('</table>');if(list)html.push('</ul>');
  return '<!doctype html><html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="referrer" content="no-referrer"><meta name="robots" content="noindex,nofollow"><title>Soft Wow Cabin — Private draft</title><style>body{font:11pt/1.5 system-ui,sans-serif;color:#23372d;max-width:780px;margin:2rem auto;padding:0 1.2rem}h1{font-size:23pt;line-height:1.15}h2{font-size:16pt;margin:1.5em 0 .4em;break-after:avoid}table{width:100%;border-collapse:collapse;font-size:10.5pt}td{padding:7px 10px;border-bottom:1px solid #d6ddd8;vertical-align:top}td:first-child{width:35%;font-weight:600;background:#eff3ef}tr{break-inside:avoid}p{orphans:3;widows:3}header{font-weight:700;letter-spacing:.13em;color:#a33;border-bottom:2px solid #a33;padding-bottom:8px} @media print{body{margin:0;max-width:none;padding:0}@page{size:A4;margin:16mm}}</style><body><header>PRIVATE · BOZZA NON APPROVATA / UNAPPROVED DRAFT</header>'+html.join('\n')+'</body></html>';
}
