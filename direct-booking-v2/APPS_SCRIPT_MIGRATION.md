# Existing direct-request quote migration (before switching to v2)

Status: instructions for the existing deployed Google Apps Script, not an applied change. Keep the existing deployment serving requests until a separate test succeeds. No access keys, calendar URLs, guest records, or bank details belong in this public repository.

## 1. Back up, inspect and preserve the current script

Open the linked Google Sheet, Extensions → Apps Script, save a dated copy of the active source and record the deployment/version. Compare the current editor against the last maintained copy; do not overwrite newer iCal, partner referral or quote logic. Preserve current sheet tabs, historic data, calendar exports, existing locks and request IDs. Keep the script's public API response compatible until each client is updated.

## 2. Pricing and copy change

- The existing `Parametri prezzo` sheet's legacy key `PULIZIE_CONTANTI_EUR` is already set to 150. It is an internal compatibility alias only, not a payment instruction. Do not remove it while a deployed version relies on it.
- In the existing `setupPricingPrivate_` helper change the default from 100 to 150 without overwriting existing price overrides. In `priceSettings_`, preserve the old key fallback whilst preferring a new semantic name only if the current data supports it. Keep the final-cleaning and bed-linen subtotal transparent.
- In `computeQuote_`, keep the calculations and the existing cash-named compatibility JSON property while rolling out a neutral `extras` alias for cleaning + tourist tax. Include full total = rent + cleaning + tourism tax, with amounts shown separately. No netting out of tax or deposit. Do not change the already approved accommodation discount.
- In `quoteText_` and every guest-facing template remove all cash-in-person phrases, including their translated equivalents. Display "Pulizie finali e biancheria: €150" / "Final cleaning & bed linen: €150"; show the tourist tax separately and state that payments will be arranged via traceable payment methods after host confirmation. Do not claim cards are available until v2 has been approved.
- Keep the existing `QUOTE_HEADERS` legacy column position until all downstream references are audited. Rename the guest-facing output, not historical values or a column currently selected by exact name.
- Search current script and website for cash / contanti / in loco / pay on arrival and all translations; remove obsolete payment instructions, retaining purely internal legacy field names if necessary.
- One fictional quote: rent €1,200 + cleaning €150 + verified example tourist tax €28 = total €1,378; separate €300 security authorisation is never included in the stay total. Tax rate, applicable nights and exemptions must be validated for each live quote.

## 3. Test before redeploying

Use a test version or test copy of the sheet, not production bookings. Check price breakdown on a seven-night and a short stay, tax exemptions, unavailable dates, no duplicate blocks, preservation of partner ID, and existing Airbnb/Booking/VRBO calendar imports and exports. Verify public form labels and guest email in supported languages. When tested, update the existing Web App deployment to a new version while retaining its established URL; verify on the public site with a test request and remove the test data only after reconciliation.

## 4. Bridge to v2 only after sandbox hosting and legal review

The existing Sheet remains the calendar source of truth. Owner verifies current OTA availability and places a temporary, uniquely identified block before generating a private offer in v2. After verified payment, owner reconciles block → confirmed reservation without gaps, preserving the existing iCal identifiers. No automatic expiry/confirmation writes yet. Future integration must use authenticated server-to-server requests, atomic lock/check/write, idempotent request IDs, expiry and reconciliation, and test fixtures with no actual guest data. Never expose Apps Script administrative credentials or Stripe secrets in GitHub Pages or a frontend.


## 5. Referral handoff

The existing Partner sheet already has columns Code, Partner, Dedicated link, Commission %, Agreement status, Contact, Tracking, Notes. Keep it authoritative for negotiations; a proposal is not an approval. Carry the `partner` URL query value from the website to the existing Web App. In the actual Apps Script editor inspect `doGet(e)` and the rendered template; pass an escaped, validated uppercase code into the client and submit it as part of the existing request payload. On the server validate against the Partner registry (never trust a client-supplied rate), store the code on the request row, and echo it only in the private owner notification. A proposed or unknown partner is attribution-only and must not unlock discounted prices or payouts. Do not collect cookies or extra personal data just for referral tracking. Use a fictional approved partner during sandbox validation, then verify the real dedicated link on production via an explicitly labelled test request. Until the request is verified in the sheet, do not mark Tracking as active.
