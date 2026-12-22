# Soft Wow Cabin — Direct Booking V2 · Sandbox

**Isolated development prototype. Not a public booking channel.** No live Stripe key is accepted. No change to the existing GitHub Pages site or Apps Script application. No automatic writes to Booking.com or Airbnb. Data entered here must be fictional.

## What is implemented

- Separate Node.js backend and SQLite test database; one property, up to 4 guests.
- Guest frontend (Italian/English), availability calendar, request, private access code, quote acceptance and Checkout redirection.
- Owner panel protected by a random server-side bearer key: request review, manual total quote, channel-block verification, cancellation of unpaid requests, internal blocks, final confirmation and test deposit refund.
- Read-only iCal adapter (Booking and Airbnb) with exclusive checkout date, fail-closed fetch/format checks. By default uses synthetic dates only. **iCal can lag** and is not a channel manager; before approving manually check **and block** both external calendars. Recheck before final confirmation. No payment is requested before owner approval.
- Sandbox Stripe-hosted Checkout with two separately reconciled charges: stay and refundable deposit (proposed €500, not a hold/preauthorization). Fixed EUR; amounts are determined server-side. No card data collected by this app.
- Signed raw-body Stripe webhook verification; retrieve current session, match booking/type/currency/amount, persist and deduplicate events, handle delayed and failed payment events conservatively. Stable idempotency keys; do not retry an uncertain create after its key may have expired. Expired payments require manual reconciliation and cancellation/re-request. Holds are not automatically released on a timeout.
- Refund only after checkout date and explicit inspection confirmation; no automatic damage charge or refund of the accommodation.
- Notification previews stored in a private outbox (no real emails sent). Actual messaging provider and reviewed legal terms still required.
- Separate payment integration backend rather than serving secrets in GitHub Pages or handling signed webhook headers inside the old Apps Script.

## Run locally

Node 24+, npm. Install pinned Stripe SDK with `npm install` in a network-enabled development environment; then `npm test`. Local tests inject a fake provider and do not require Stripe keys.

Generate a random admin key (32+ characters), store it privately, then set it in your local shell. Run:

```sh
export ADMIN_KEY="<your locally generated random key>"
export CALENDAR_MODE=demo
export BASE_URL=http://localhost:8787
npm start
```

Open http://localhost:8787 on the same machine. No public deployment happens from this command. A missing Stripe key disables Checkout, not the request calendar. Use only a test email such as guest@example.com. The app does not send emails. Keep the guest code in the browser or copy it privately; it is an unguessable bearer capability, not a booking number.

## Stripe Sandbox integration

The planner recommended Stripe-hosted Checkout. Use a separate sandbox and a **restricted test secret key** (`rk_test_...`) with minimum required Checkout Sessions read/write, payment and refund scopes. Put it in the runtime's secure secrets store, exposed to the server only; do not paste it in chat, commit it, put it in JavaScript, or print it. Configure `STRIPE_TEST_KEY`, `STRIPE_WEBHOOK_SECRET`, and the HTTPS sandbox `BASE_URL`. Use a private HTTPS test endpoint (with access control for owner-facing routes and separate signed ingress for webhooks); the webhook endpoint must accept POST `/api/stripe/webhook`. Subscribe to checkout.session.completed, checkout.session.async_payment_succeeded, checkout.session.async_payment_failed, checkout.session.expired, refund.created, refund.updated, refund.failed. Verify a genuine signed test event and compare Stripe and SQLite records. Never use live credentials here. SDK integration has not been exercised remotely.

For optional read-only live calendar inspection, configure `CALENDAR_MODE=readonly`, `BOOKING_ICAL`, `AIRBNB_ICAL` in backend secrets only; do not store iCal tokens in the repository. This mode reads availability but never modifies the portals. Start with demo mode.

## Automated checks

`npm test`: currently 14 tests covering parser, checkout-date semantics, calendar failure, overlap, authorization, quote acceptance, retry, out-of-order/duplicate/early events, wrong amount/signature/live event, separate deposit, refund and HTTP handling.

Optional UI smoke script `node ui-smoke.cjs` requires Playwright and a working Chromium install; set CHROMIUM_PATH if necessary. The current execution environment has no usable Chromium binary, so visual and interactive-browser testing remains outstanding. The HTTP and static resources were exercised with Node tests. Stripe SDK was not installed or connected to this local server; its code was checked against Stripe API operation schema and mocked.

## Required before launch (not a production-ready release)

1. Deploy dedicated HTTPS **test-only** backend with durable protected database, backups, privileged owner authentication, owner account recovery, logs/monitoring, rate limiting at proxy, data deletion policy; provision secrets and webhook.
2. Run real end-to-end Sandbox card authentication, delayed payments, refunds, expired sessions, uncertain states and reconciliation. Test browser desktop/mobile and email provider in test mode.
3. Review cancellation, security deposit, payment schedules, price transparency, privacy, taxes (including any VAT/Stripe Tax decision, city tax, fiscal receipts), insurance coverage, dispute evidence and operational obligations with owner/advisers. Approve actual contracts and translations. No legal assurance is implied.
4. Choose anti-overbooking strategy: channel manager or enforce manual pre-payment hold on each OTA with independent verification. Define conflict and refund handling, chargeback/dispute handling, manual release of holds, paid cancellations and replacement checkout for an expired/failed session. These complex lifecycle workflows are not implemented here. Database unit field is present but multi-property operation is not enabled.
5. Approve live-mode architecture, conduct security review and commission a separate live deployment; production activation, merging, modifying existing site links and real payments require owner approval. Do not remove the sandbox guard in this branch.

This project is not PCI, GDPR or insurance certification. It deliberately implements a narrow, safe proof of flow and keeps the existing site and booking operations unchanged.
