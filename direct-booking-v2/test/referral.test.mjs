import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const script=readFileSync(new URL('../../basecamp/language.js',import.meta.url),'utf8');
const app='https://script.google.com/macros/s/AKfycbzQvwWGOSg4akAiBopyhl7sfuUmqKNa5SrYvn95_wqDrSsQ0rOfncyGCwULNcChIv5O/exec';
function render(search){
  const anchors=['/en/','mountain-life/','/basecamp/ride/?lang=en',app,'https://www.booking.com/hotel/example','https://script.google.com/macros/s/other/exec','/guide.pdf','#top','/it/?partner=OTHER','mailto:host@example.invalid'].map(h=>({href:h,getAttribute(){return this.href},setAttribute(k,v){this.href=v;}}));
  const location=new URL('https://www.softwowcabin.com/'+search);
  const document={currentScript:{dataset:{homeLang:'it'}},querySelectorAll:s=>s==='a[href]'?anchors:[],querySelector:()=>null,addEventListener:()=>{}};
  const mem=new Map();
  runInNewContext(script,{document,navigator:{languages:['it']},location,URL,URLSearchParams,localStorage:{getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)}});
  return {links:anchors.map(x=>x.href),stored:[...mem]};
}
test('first-party referral code follows language/experience and booking form, never OTA or untrusted targets',()=>{
  const {links,stored}=render('?partner=ElectricTrips');
  assert.equal(links[0],'https://www.softwowcabin.com/en/?partner=ELECTRICTRIPS');
  assert.equal(links[1],'https://www.softwowcabin.com/mountain-life/?partner=ELECTRICTRIPS');
  assert.equal(links[2],'https://www.softwowcabin.com/basecamp/ride/?lang=en&partner=ELECTRICTRIPS');
  assert.equal(links[3],app+'?partner=ELECTRICTRIPS');
  assert.equal(links[4],'https://www.booking.com/hotel/example');
  assert.equal(links[5],'https://script.google.com/macros/s/other/exec');assert.equal(links[6],'/guide.pdf');assert.equal(links[7],'#top');
  assert.equal(new URL(links[8]).searchParams.get('partner'),'OTHER');assert.equal(links[9],'mailto:host@example.invalid');
  assert.deepEqual(stored,[]);
});
test('invalid or absent referral has no effects',()=>{
  for(const q of ['', '?partner=%3Cscript%3E'])assert.equal(render(q).links[3],app);
});
