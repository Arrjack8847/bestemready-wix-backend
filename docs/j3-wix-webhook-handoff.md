# J3 Wix sandbox receiver — development only

Site ID: 09d613aa-3a95-42ff-9ee3-2aa0c706c447. Do not publish to company site.

1. Verify dev site's editor GitHub panel points to this private repo and review this branch before selecting/syncing code. This branch is based on the original main snapshot and adds only the webhook receiver, fixture tests and instructions. Confirm the editor commit matches this branch before publishing. Do not merge the full LMS foundation into main.
2. Publish only the development site after review. Determine exact published site URL; callback is that URL plus /_functions/hitpaySandbox. No guessed hostname.
3. Configure the HitPay sandbox webhook for charge created/updated/failed and recurring subscription updated/method attached/detached if offered. Payment-request events are not processed by this recurring inbox.
4. Copy the endpoint-specific signing secret directly from HitPay into the dev site's Wix Secrets Manager as HITPAY_SANDBOX_WEBHOOK_SALT. Do not put it in chat or GitHub. Missing secret fails closed. No API key is required by the inbox.
5. Verify unauthenticated POST without signature returns 401, then use provider test delivery if available. Verify pending digest row, repeat delivery deduplication, and no real membership effects. Confirm Wix runtime crypto and raw Buffer compatibility before registering if possible.
6. Run node --test tests/hitpay-sandbox-webhook.test.mjs in remote development environment. These fixture tests do not prove deployment or provider delivery.

Only minimal verified metadata is stored. Headers are routing hints, not payment proof. No real payment or member activation, no Resend email; authoritative charge-to-subscription verification and replay-safe ledger/membership/outbox processing remain release gates.
