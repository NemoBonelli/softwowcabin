import { hash } from './core-hash.mjs';
// This sample must never be treated as a legally signed agreement.
export const SIMPLE_VERSION='sw-direct-demo-2027-01-01-v1';
export function simpleAgreement(offer){
 const d=offer.data;
 const money=c=>new Intl.NumberFormat('it-IT',{style:'currency',currency:'EUR'}).format(c/100);
 const document=[
 'SOFT WOW CABIN — SIMULAZIONE NON CONTRATTUALE / NON-BINDING SANDBOX DEMO',
 'Version: '+SIMPLE_VERSION,
 'Booking: '+offer.id, 'Guest / Ospite: '+d.guestName,
 'Dates / Date: '+d.start+' → '+d.end+' · '+d.guests+' guests',
 'Rent / Canone: '+money(d.stay), 'Cleaning and linen / Pulizie e biancheria: '+money(d.cleaning),
 'Tourist tax / Imposta di soggiorno: '+money(d.tax), 'Total / Totale: '+money(d.total),
 'Due now / Ora: '+money(d.advance), 'Balance / Saldo: '+money(d.balance)+(d.balance?' · '+d.balanceDue:''),
 'Security / Cauzione: €300 separately before arrival, by agreed method / separata prima dell’arrivo, modalità da concordare.',
 'Proposed cancellation / Cancellazione proposta: subject to legal and commercial approval / soggetta a validazione legale e commerciale.',
 'No actual reservation, signature or charge / Nessuna prenotazione, firma o incasso reale.',
 'The full agreement, specific clauses, privacy notice and signature method must be approved before live launch. / Contratto completo, clausole specifiche, informativa e modalità di sottoscrizione da approvare prima del lancio.'
 ].join('\n');
 return {version:SIMPLE_VERSION,digest:hash(document),document};
}
