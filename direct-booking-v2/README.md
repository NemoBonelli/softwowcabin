# Soft Wow Cabin — direct-booking v2 (sandbox branch)

**Status: runnable test scaffold; not deployed, not approved for real bookings.** No Stripe live credentials permitted. Existing production GitHub Pages and Google Apps Script remain independent until rollout. Public website now quotes EUR 150 final cleaning and bed linen; the spreadsheet legacy price value is also EUR 150. The old Apps Script quote labels still need updating before activation.

## Workflow
1. Guest requests dates through the current Google Apps Script.
2. Owner checks all OTA calendars fresh, confirms rates and tax exemptions, and reserves dates in existing Google Sheet **Blocchi** before making an offer. This is intentionally a manual checkpoint; iCal alone cannot guarantee instant availability. Do not invent a confirmation in the existing Sheet.
3. Owner creates a private offer using a JSON file in a non-public directory. Use actual host-approved rates, not unverified live OTA prices. Cleaning is fixed at EUR 150. The existing authorised 15% reference-rate discount is not overwritten by this service.
4. Send unique offer link and personalised bilateral agreement privately. The guest acknowledges reading; generate a private personalised printable HTML draft, then use an external signature provider and retain both parties' signed PDF and evidence. Until owner verifies signature, no payment can be initiated.
5. Stripe Checkout serves eligible cards/wallets; the server computes all monetary values. Apple Pay/Google Pay are displayed by Stripe only if device, browser, card and dashboard allow; they are not simulated as real buttons in the guest app.
6. 30% of rent + cleaning if booking more than 30 days ahead, otherwise full stay including tourist tax. Remaining balance plus tax due at 30 days. Payment confirmed only after signed webhook and freshly retrieved Stripe objects. Bank transfer alternative reserves the same operation and must be reconciled manually. Use test bank instructions only. Stripe dynamically selects eligible cards/wallets and local methods from an explicit allow-list (card, Link, Bancontact, iDEAL/Wero, P24); no PayPal, Satispay or instalment lending.
7. Guest personally initiates a separate EUR 300 card authorisation within one day before check-in. Manual capture. Extended authorisation is disabled by default; enable only after Stripe confirms eligibility. Standard authorisation is offered only for short stays with a conservative four-day planning window through the end of the day following check-out. Longer stays require a separately agreed alternative until extended authorisation is verified. Check actual Stripe validity `capture_before`; if not long enough beyond checkout, cancel the hold in Stripe Dashboard and agree an alternative before arrival. No automatic charge or capture. Inspect promptly and cancel/release in Dashboard if no damage. Any documented, lawful capture is an explicit owner decision, not a feature triggered by the app. No fallback is automatic.
8. Owner reads status and reconciles the initial reservation in the existing Sheet, moving from manual block to confirmed booking carefully (never leave gaps). Manually send confirmation and account for partner referrals; partner reference is recorded from the approved offer. An owner-approved partner profile freezes its agreed commission rate when an offer is created. Only the accommodation rent actually received is eligible, after the completed stay and reconciliation of refunds; no automatic payout. Send balance and hold reminders manually until automation is implemented.

## Sandbox setup
Use Node 24, a small HTTPS host with persistent encrypted-at-rest storage, single application process, backups and app access controls. Put private DB outside GitHub Pages/web root (permissions 0600; backing disk encryption and access are a hosting responsibility). Use Stripe’s restricted **sandbox** API key and a dedicated endpoint signing secret stored in a secrets manager, never in the repo or chat. Set `PUBLIC_BASE_URL` (HTTPS origin with no path), `BOOKING_DB`, `PORT` if needed. Only after eligibility is verified, set `STRIPE_EXTENDED_AUTHORIZATION=verified` or `STRIPE_GOOGLE_PAY=verified` respectively. Both default off. Optional `TEST_BANK_IBAN` and `TEST_BANK_PAYEE` are fictitious sandbox data only. Do not expose backend files through a static server.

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
npm run admin -- contract-draft OFFER_ID private/contract-fields.json
npm run admin -- signature OFFER_ID private/signed-contract.pdf SIGNATURE_AUDIT_REFERENCE
npm run admin -- status OFFER_ID
npm run admin -- bank-received OFFER_ID advance 40500 TEST_RECONCILIATION_REFERENCE
npm run admin -- revoke OFFER_ID
```

The contract-draft command produces a local, private, printable HTML with booking amounts and parties filled in; it is visibly marked unapproved and is not signed. Keep the output in the private DB directory, review the content and print/export to PDF before passing it to a reviewed signature process. The signature command only records verified evidence; it does not verify PDF signatures. Test-only acknowledgement may happen before or after owner evidence verification, but payment requires both. Copy guest link using secure email; its fragment holds a random access token, exchanged for an HttpOnly, SameSite=Lax cookie. Never log the token. To reissue access after loss, handle securely; no recovery flow provided. Keep guest communications separate from source.

## Actual Stripe sandbox verification — 30 December 2026

- Real hosted Checkout creation: EUR 1,378 fictional total (EUR 1,200 rent, EUR 150 cleaning, EUR 28 tax). The selected method allow-list was accepted by Stripe.
- Apple Pay was enabled and visible on the actual hosted card Checkout; Google Pay was unavailable in the connected sandbox configuration. Wallet payments themselves remain to be tested on eligible devices.
- A request for extended authorisation returned an account-ineligible error. Standard manual-capture Checkout was created and completed using a Stripe test Visa; the payment intent returned `requires_capture`, EUR 300 capturable, EUR 0 received, and capture deadline 6 January 2027 at 13:50 UTC. No real money moved. The test hold is uncaptured; release or let the sandbox authorisation expire. A successful test of one card does not guarantee validity for every card or live account.
- Full-rental Checkout was created but not paid; end-to-end webhook integration is not yet deployed. Sixteen local tests pass, including partner and document generation tests.
- Existing quote migration procedure: [APPS_SCRIPT_MIGRATION.md](APPS_SCRIPT_MIGRATION.md).

## Partner attribution and private agreement registry

The public site passes the simple partner code in the URL from a referral to other same-site pages and the exact existing request form. No tracking cookie is created and the code is never added to OTA links. It is not a discount code, and by itself proves no right to commission. Apps Script must still be verified/deployed to preserve the code on the request row, and the owner must reconcile the source and agreed conditions. Example private configuration (fictional partner):
```json
{"code":"EXAMPLE-PARTNER","name":"Example Partner","rateBps":1000,"status":"proposed","agreementRef":""}
```
```sh
npm run admin -- partner-set private/partner.json
npm run admin -- partner-report
npm run admin -- commission-review OFFER_ID private/reconciliation.json
```
- The rate uses basis points (1000 = 10%, 1500 = 15%). Do not set approved status without the owner's documented agreement reference. A proposed or unrecognised code has no automatic commission. Rate changes apply to future offers only.
- Private reconciliation example: `{"completed":true,"refundsReconciled":true,"rentReceivedCents":120000,"evidence":"fictional reconciliation"}`. Review checks that the stay has ended, rental payments have settled and the approved agreement was frozen when the offer issued. Never pay automatically; review separately if later adjustments or disputes occur. Contact data and booking details never belong in the repository.
- Private contract field example: `{"landlord":"Fictional parties and required details","tenantDetails":"Fictional required identifying and address details","property":"Fictional verified address and cadastral references","checkInTime":"16:00","checkOutTime":"10:00","taxNote":"Fictional verified tax/exemptions","privacyNotice":"Approved notice version/reference"}`. The output is a private draft, not proof of signature. Do not use real identity-document images in this project.

## Before launch — non-negotiable gates
- Verify live account eligibility for individual non-business rentals and extended authorization before requesting or using live credentials.
- Validate signed contract and conditions with Italian legal professional. Rev02 draft in CONTRATTO_BOZZA_IT_EN.md, with benchmark, evidence checklist and proposed commercial decisions in CONTRATTO_BENCHMARK_REV02.md; provider selection, real signature integration, privacy notice, data retention and insurance still outstanding.
- Deploy a real HTTPS backend with persistent, protected storage, secrets manager, monitoring, rate limits, backup and recovery. No live key allowed in this test build. Implement an explicit approved production configuration after review.
- Complete Google Apps Script migration and integrate writeback/locking/expiry/reconciliation, preventing concurrent OTA bookings. Current workflow intentionally requires owner review, manual calendar block and reconciliation. The original form may still say cash until redeployed. Update all labels/notifications; use quoted current rate EUR 150 with traceable payment. Preserve legacy sheet columns only until migrated; do not rewrite historic requests.
- Implement secure notification and signature-document handling, automated reminders and receipt/tax reporting. Complete admin role/authentication, refund/cancellation/dispute handling, expiry jobs, and security-deposit refund fallback. Current code has no automated capture, cancellation penalty, payout or actual refund.
- Test with real **sandbox** Stripe API, eligible Apple Pay/Google Pay and bank flow, declined card, SCA, authorization expiry, async payments, partial lawful manual capture/release, failure/retry, and duplicate/out-of-order webhooks; confirm real dashboard configuration. The included Node tests use a mock Stripe adapter, not live API.
- Verify every current quote, cancellation policy, tax and cleaning description across languages; do not claim OTA savings against unverified personalized prices.

## 1 January 2027 — Direct Booking 1.0 simplified checkout

Separate, opt-in **fictional sandbox rehearsal**. Set `SIMPLE_SANDBOX_CHECKOUT=true` consistently in the admin and server processes; set a separate private database. The default signature-gated workflow remains unchanged. This mode refuses non-`example.invalid` email addresses, only runs on test Stripe configuration, and does not create legal signatures. Use a short-lived host-approved fictional offer. It models the user-approved 30% advance, balance at 14 days, €150 cleaning, separate tourist tax and security €300. The regular draft still has a 30-day policy and must be reconciled with the final agreed cancellation schedule before launch.

- One checkbox and “Accept and pay” action, with bilingual downloadable test summary; no separate signature provider or OTP in the rehearsal.
- Acceptance records immutable document text, version, SHA-256 digest and timestamp in SQLite; mismatched versions are rejected and repeated checkout requests reuse one Stripe operation.
- Keep the partner code frozen in the offer, forwarded in Checkout and PaymentIntent metadata. Existing approved partner-rate snapshots and post-stay commission reconciliation are retained. The guest sees no commission information. Unknown/proposed codes do not qualify for payment.
- Security is only offered close to arrival and independently of the booking cost. No automated capture or partner payout.
- The API returns confirmation only once a verified Stripe webhook and fresh Stripe retrieval establish settlement.

**Still blocked for live use:** current Apps Script editor/source access, quote and calendar bridge, authoritative atomic calendar hold and OTA reconciliation, configured HTTPS sandbox and signed webhook endpoint, actual email/PDF delivery, approved contract and specific consent mechanism (including cancellation and privacy), live Stripe eligibility and Google Pay capability, and confirmation of applicable tourist tax. The existing public requester still requires manual confirmation. Never set the demo flag for live use or real guests. No production deployment is performed by this commit.


## 1 January 2027 — Owner console rehearsal

New private sandbox console: `/owner`. Enable only with `SIMPLE_SANDBOX_CHECKOUT=true` and a long random `SANDBOX_OWNER_TOKEN` (minimum 32 characters) stored in server secret storage, never in the code or guest link. The console sends its bearer token only to its own HTTPS origin, holds it in page memory, and clears it on logout/reload. It is not a production authentication system. Use a separate dummy SQLite database and restricted Stripe sandbox key. Test inputs must use `@example.invalid`; do not enter any real customer data.

- Owner enters dates, up to 4 guests and 28 nights, the already approved accommodation price, and verified sample tourist tax, then confirms two manual calendar steps. Server computes the €150 cleaning, 30% amount due now, remaining amount at 14 days (full amount due when within 14 days) and displays the separate €300 security amount.
- Explicit create button issues a unique guest link under the existing private offer model. The link can be copied or opened immediately; token is returned once and never stored in clear text. Duplicate or overlapping offers are rejected.
- Owner can refresh offer states, including partial payment versus full payment. Guest sees the simplified payment breakdown before agreeing; success still depends on verified Stripe webhook.
- This console writes the sandbox database only; it does not reserve real dates, email offers, or initiate Stripe payments on behalf of guests. It remains disabled without the explicit test configuration. Before live use, implement owner identity with a proper authenticated session, rate limits, secure production database/backup policy, and calendar bridge, all previously documented legal and payment gates, and actual sandbox end-to-end testing.

## 1 January 2027 — Isolated Google Sheet bridge
`apps-script/BookingBridge.gs` and `sheet-bridge.mjs` implement an authenticated, idempotent request/hold/confirmation rehearsal matching the existing Sheet headers. Configure the separate dummy Apps Script according to [SETUP_SANDBOX.md](apps-script/SETUP_SANDBOX.md). No live spreadsheet is written: the Apps Script rejects any workbook without the explicit test name and rejects real guest addresses. The owner imports a priced request instead of entering it twice, authorizes a sandbox block, then emits a private offer. Verified advance settlement enables explicit confirmation in the worksheet. This is intentionally a one-click owner reconciliation rather than an unattended real-calendar update. The test bridge is disabled unless both environment settings are present in simplified sandbox mode. Actual Apps Script deployment and end-to-end running Stripe webhooks are outstanding.
