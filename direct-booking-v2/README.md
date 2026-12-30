# Soft Wow Cabin — direct-booking v2 (sandbox branch)

**Status: runnable test scaffold; not deployed, not approved for real bookings.** No Stripe live credentials permitted. Existing production GitHub Pages and Google Apps Script remain independent until rollout. Public website now quotes EUR 150 final cleaning and bed linen; the spreadsheet legacy price value is also EUR 150. The old Apps Script quote labels still need updating before activation.

## Workflow
1. Guest requests dates through the current Google Apps Script.
2. Owner checks all OTA calendars fresh, confirms rates and tax exemptions, and reserves dates in existing Google Sheet **Blocchi** before making an offer. This is intentionally a manual checkpoint; iCal alone cannot guarantee instant availability. Do not invent a confirmation in the existing Sheet.
3. Owner creates a private offer using a JSON file in a non-public directory. Use actual host-approved rates, not unverified live OTA prices. Cleaning is fixed at EUR 150. The existing authorised 15% reference-rate discount is not overwritten by this service.
4. Send unique offer link and personalised bilateral agreement privately. The guest acknowledges reading; use an external signature provider and retain both parties' signed PDF and evidence. Until owner verifies signature, no payment can be initiated.
5. Stripe Checkout serves eligible cards/wallets; the server computes all monetary values. Apple Pay/Google Pay are displayed by Stripe only if device, browser, card and dashboard allow; they are not simulated as real buttons in the guest app.
6. 30% of rent + cleaning if booking more than 30 days ahead, otherwise full stay including tourist tax. Remaining balance plus tax due at 30 days. Payment confirmed only after signed webhook and freshly retrieved Stripe objects. Bank transfer alternative reserves the same operation and must be reconciled manually. Use test bank instructions only.
7. Guest personally initiates a separate EUR 300 card authorisation within one day before check-in. Manual capture; request extended authorisation if available. Check actual Stripe validity `capture_before`; if not long enough beyond checkout, cancel the hold in Stripe Dashboard and agree an alternative before arrival. No automatic charge or capture. Inspect promptly and cancel/release in Dashboard if no damage. Any documented, lawful capture is an explicit owner decision, not a feature triggered by the app. No fallback is automatic.
8. Owner reads status and reconciles the initial reservation in the existing Sheet, moving from manual block to confirmed booking carefully (never leave gaps). Manually send confirmation and account for partner referrals; partner reference is recorded from the approved offer. Do not pay partners automatically. Send balance and hold reminders manually until automation is implemented.

## Sandbox setup
Use Node 24, a small HTTPS host with persistent encrypted-at-rest storage, single application process, backups and app access controls. Put private DB outside GitHub Pages/web root (permissions 0600; backing disk encryption and access are a hosting responsibility). Use Stripe’s restricted **sandbox** API key and a dedicated endpoint signing secret stored in a secrets manager, never in the repo or chat. Set `PUBLIC_BASE_URL` (HTTPS origin with no path), `BOOKING_DB`, `PORT` if needed. Optional `TEST_BANK_IBAN` and `TEST_BANK_PAYEE` are fictitious sandbox data only. Do not expose backend files through a static server.

```sh
npm install
npm test
npm start
```

Stripe Dashboard sandbox:
- enable eligible Cards, Apple Pay, Google Pay, and local methods if desired; exclude methods unsuitable for the operational rules. Use dynamic methods for normal checkout; separate security session only accepts eligible cards and manual capture.
- verify entitlement and merchant classification for extended authorisations, including pricing and whether privately operated non-business short rentals are eligible for account activation.
- configure an HTTPS webhook endpoint `/webhook` with checkout.session.completed, checkout.session.async_payment_succeeded, checkout.session.async_payment_failed, checkout.session.expired, payment_intent.amount_capturable_updated, payment_intent.succeeded, payment_intent.canceled, payment_intent.payment_failed. The raw body and Stripe SDK verify signatures; object status retrieved fresh, amount and references matched. Test actual Stripe integration before use.
- Sandbox Stripe CLI/MCP plan chose hosted Checkout. API version 2026-12-16.endive. References: https://docs.stripe.com/payments/checkout/fulfillment · https://docs.stripe.com/payments/place-a-hold-on-a-payment-method · https://docs.stripe.com/payments/extended-authorization?platform=web&ui=stripe-hosted

Private JSON example (fictional data, adjust dates and amount; do not commit actual offers):
```json
{"requestId":"fictional-12345","start":"2027-03-20","end":"2027-03-27","guestName":"Sandbox Guest","email":"guest@example.invalid","guests":2,"taxable":2,"stayCents":120000,"taxCents":2800,"partner":"example-partner","calendarReviewed":true,"sheetBlocked":true}
```

```sh
npm run admin -- offer private/offer.json
npm run admin -- signature OFFER_ID private/signed-contract.pdf SIGNATURE_AUDIT_REFERENCE
npm run admin -- status OFFER_ID
npm run admin -- bank-received OFFER_ID advance 40500 TEST_RECONCILIATION_REFERENCE
npm run admin -- revoke OFFER_ID
```

The signature command only records verified evidence; it does not verify PDF signatures. Test-only acknowledgement may happen before or after owner evidence verification, but payment requires both. Copy guest link using secure email; its fragment holds a random access token, exchanged for an HttpOnly, SameSite=Lax cookie. Never log the token. To reissue access after loss, handle securely; no recovery flow provided. Keep guest communications separate from source.

## Before launch — non-negotiable gates
- Verify live account eligibility for individual non-business rentals and extended authorization before requesting or using live credentials.
- Validate signed contract and conditions with Italian legal professional. Draft in CONTRATTO_BOZZA_IT_EN.md; provider selection, real signature integration, privacy notice, data retention and insurance still outstanding.
- Deploy a real HTTPS backend with persistent, protected storage, secrets manager, monitoring, rate limits, backup and recovery. No live key allowed in this test build. Implement an explicit approved production configuration after review.
- Complete Google Apps Script migration and integrate writeback/locking/expiry/reconciliation, preventing concurrent OTA bookings. Current workflow intentionally requires owner review, manual calendar block and reconciliation. The original form may still say cash until redeployed. Update all labels/notifications; use quoted current rate EUR 150 with traceable payment. Preserve legacy sheet columns only until migrated; do not rewrite historic requests.
- Implement secure notification and signature-document handling, automated reminders and receipt/tax reporting. Complete admin role/authentication, refund/cancellation/dispute handling, expiry jobs, and security-deposit refund fallback. Current code has no automated capture, cancellation penalty, payout or actual refund.
- Test with real **sandbox** Stripe API, eligible Apple Pay/Google Pay and bank flow, declined card, SCA, authorization expiry, async payments, partial lawful manual capture/release, failure/retry, and duplicate/out-of-order webhooks; confirm real dashboard configuration. The included Node tests use a mock Stripe adapter, not live API.
- Verify every current quote, cancellation policy, tax and cleaning description across languages; do not claim OTA savings against unverified personalized prices.
