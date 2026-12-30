const check=(condition,message)=>{if(!condition)throw Error(message);};
export function partnerCode(raw=''){
  const value=String(raw).trim().toUpperCase();
  check(/^[A-Z0-9_-]{0,80}$/.test(value),'Invalid partner code');
  return value;
}
export function partnerProfile(input){
  const code=partnerCode(input.code);
  check(code&&typeof input.name==='string'&&input.name.trim().length>0&&input.name.length<=100,'Missing partner details');
  check(['proposed','approved','inactive'].includes(input.status),'Confirm partner agreement status');
  check(Number.isInteger(input.rateBps)&&input.rateBps>=0&&input.rateBps<=10000,'Invalid agreed rate in basis points');
  const agreementRef=String(input.agreementRef||'').trim();
  check(agreementRef.length<=160&&(input.status!=='approved'||agreementRef.length>=4),'Approved partner needs private agreement reference');
  return {code,name:input.name.trim(),status:input.status,rateBps:input.rateBps,agreementRef};
}
export function commissionCents(rentReceived,rateBps){
  check(Number.isSafeInteger(rentReceived)&&rentReceived>=0&&rentReceived<=10000000,'Invalid reconciled rent');
  return Math.round(rentReceived*rateBps/10000);
}
export function partnerLink(code,base='https://www.softwowcabin.com/'){
  const url=new URL(base);check(url.protocol==='https:','HTTPS website required');
  check(partnerCode(code),'Partner code required');url.searchParams.set('partner',partnerCode(code));return url.href;
}
