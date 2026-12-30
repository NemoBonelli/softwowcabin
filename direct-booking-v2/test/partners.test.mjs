import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../core.mjs';
import {partnerCode,partnerLink,partnerProfile,commissionCents} from '../partners.mjs';
const DAY=86400000;
const NOW=Date.parse('2027-01-01T10:00:00Z');
const input={requestId:'test-referral',start:'2027-01-10',end:'2027-01-17',guests:2,taxable:2,email:'example@example.invalid',guestName:'Test Guest',stayCents:120000,taxCents:2800,calendarReviewed:true,sheetBlocked:true,partner:'example-partner'};
const profile={code:'example-partner',name:'Example Partner',rateBps:1000,status:'approved',agreementRef:'approved-test'};
const evidence={completed:true,refundsReconciled:true,rentReceivedCents:120000,evidence:'test-reconciliation'};
function fullyPaid(store,o){store.ack(o.id,NOW);store.sign(o.id,'a'.repeat(64),'dummy test audit reference',NOW);const op=store.reserve(o.id,'advance','bank',()=>null,NOW);store.bankPaid(o.id,'advance',op.amount,'test-ref');}
test('partner code, link and exact commission base',()=>{
  assert.equal(partnerCode('example-partner'),'EXAMPLE-PARTNER');
  assert.equal(partnerLink('example-partner'),'https://www.softwowcabin.com/?partner=EXAMPLE-PARTNER');
  assert.equal(commissionCents(120000,1000),12000);assert.equal(commissionCents(120000,1500),18000);
  assert.throws(()=>partnerProfile({...profile,agreementRef:''}),/reference/);
});
test('proposed or unknown partner has attribution but no commission',()=>{
  const s=new Store(':memory:');s.setPartner({...profile,status:'proposed'});
  const o=s.create(input,NOW);fullyPaid(s,o);assert.equal(s.partnerReport()[0].status,'no_approved_agreement');
  s.setPartner(profile);assert.throws(()=>s.reviewCommission(o.id,evidence,NOW+18*DAY),/No approved/);
});
test('approved terms frozen; commission only after paid stay and explicit reconciliation',()=>{
  const s=new Store(':memory:');s.setPartner(profile);const o=s.create(input,NOW);
  s.setPartner({...profile,rateBps:1500});
  assert.equal(s.partnerReport()[0].estimatedCommissionCents,12000);
  assert.throws(()=>s.reviewCommission(o.id,evidence,NOW+18*DAY),/not fully paid/);
  fullyPaid(s,o);
  assert.throws(()=>s.reviewCommission(o.id,evidence,NOW+5*DAY),/after checkout/);
  assert.throws(()=>s.reviewCommission(o.id,{...evidence,refundsReconciled:false},NOW+18*DAY),/refunds/);
  assert.throws(()=>s.reviewCommission(o.id,{...evidence,rentReceivedCents:137800},NOW+18*DAY),/accommodation/);
  const c=s.reviewCommission(o.id,{...evidence,rentReceivedCents:110000},NOW+18*DAY);
  assert.equal(c.commissionCents,11000);assert.equal(c.status,'reviewed_not_paid');
  assert.throws(()=>s.reviewCommission(o.id,evidence,NOW+18*DAY),/already reviewed/);
  const report=JSON.stringify(s.partnerReport());assert(!report.includes(input.email));assert(!report.includes(input.guestName));
});
