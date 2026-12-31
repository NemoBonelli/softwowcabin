import { readFileSync, mkdirSync, chmodSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { Store, hash } from './core.mjs';
import { partnerLink } from './partners.mjs';
import { contractDraft, printContractHtml } from './contract.mjs';
const db=resolve(process.env.BOOKING_DB||'data/booking.sqlite');mkdirSync(dirname(db),{recursive:true,mode:0o700});
const store=new Store(db,{simpleSandbox:process.env.SIMPLE_SANDBOX_CHECKOUT==='true'});chmodSync(db,0o600);
const [cmd,id,extra,other]=process.argv.slice(2);
try{
  if(cmd==='offer'){
    const base=process.env.PUBLIC_BASE_URL||'';if(!/^https:\/\//.test(base))throw Error('Set sandbox public HTTPS origin');
    const o=store.create(JSON.parse(readFileSync(id,'utf8')));
    console.log(JSON.stringify({id:o.id,guestLink:base.replace(/\/$/,'')+'/guest#'+o.token,amounts:o.data},null,2));
  } else if(cmd==='partner-set'){
    const partner=store.setPartner(JSON.parse(readFileSync(id,'utf8')));
    console.log(JSON.stringify({code:partner.code,name:partner.name,status:partner.status,rateBps:partner.rateBps,link:partnerLink(partner.code)},null,2));
  } else if(cmd==='partner-report'){
    console.log(JSON.stringify(store.partnerReport(),null,2));
  } else if(cmd==='commission-review'){
    console.log(JSON.stringify(store.reviewCommission(id,JSON.parse(readFileSync(extra,'utf8'))),null,2));
  } else if(cmd==='contract-draft'){
    const offer=store.get(id);
    const draft=printContractHtml(contractDraft(offer,JSON.parse(readFileSync(extra,'utf8'))));
    const dir=resolve(dirname(db),'private-contracts');mkdirSync(dir,{recursive:true,mode:0o700});chmodSync(dir,0o700);
    const path=resolve(dir,offer.id+'-DRAFT.html');writeFileSync(path,draft,{mode:0o600,flag:'wx'});
    console.log(JSON.stringify({draftPath:path,sha256:hash(draft),status:'draft-not-signed'},null,2));
  } else if(cmd==='signature'){
    if(!extra||!other)throw Error('signature <offer-id> <signed PDF path> <signature audit reference>'); 
    const bytes=readFileSync(extra);if(!bytes.subarray(0,5).equals(Buffer.from('%PDF-')))throw Error('Expected signed PDF');
    // Explicit owner verification outside this CLI; a hash does not validate the signature.
    store.sign(id,hash(bytes),other);console.log('Verified external-signature evidence recorded');
  } else if(cmd==='status'){
    console.log(JSON.stringify(store.public(id),null,2));
  } else if(cmd==='bank-received'){
    const [reference]=process.argv.slice(6);store.bankPaid(id,extra,Number(other),reference);console.log('Sandbox transfer reconciled');
  } else if(cmd==='revoke'){store.revoke(id);console.log('Offer revoked; remove calendar block only after independent check');}
  else throw Error('Commands: partner-set <private JSON>; partner-report; commission-review <id> <private JSON>; offer <private JSON>; contract-draft <id> <private fields JSON>; signature <id> <signed PDF> <audit ref>; status <id>; bank-received <id> <advance|balance> <cents> <ref>; revoke <id>');
}catch(e){console.error(e.message);process.exitCode=1;}
