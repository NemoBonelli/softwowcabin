import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../core.mjs';
import {contractDraft,printContractHtml} from '../contract.mjs';
test('private draft uses frozen offer amounts, parties, dates and explicit draft status',()=>{
  const s=new Store(':memory:'),now=Date.parse('2027-01-01T10:00:00Z');
  const o=s.create({requestId:'test-contract',start:'2027-03-20',end:'2027-03-27',guests:2,taxable:2,email:'example@example.invalid',guestName:'Example Guest',stayCents:120000,taxCents:2800,calendarReviewed:true,sheetBlocked:true},now);
  const fields={landlord:'Example Owner, private address',tenantDetails:'Example tenant address',property:'Verified fictional address',checkInTime:'16:00',checkOutTime:'10:00',taxNote:'Fictional rate verified',privacyNotice:'Test notice v1'};
  const draft=contractDraft(o,fields),html=printContractHtml(draft);
  for(const value of [o.id,'2027-03-20','2027-03-27','1200,00','150,00','28,00','1378,00','405,00','973,00','Example Guest','Test notice v1','BOZZA NON APPROVATA'])assert(html.includes(value),value);
  assert(!html.includes('[EUR]'));
  assert.throws(()=>contractDraft(o,{...fields,checkInTime:'not a time'}),/Invalid agreed time/);
  const unsafe=printContractHtml(contractDraft(o,{...fields,tenantDetails:'<script>alert(1)</script>'}));
  assert(!unsafe.includes('<script>'));assert(unsafe.includes('&lt;script&gt;'));
});
