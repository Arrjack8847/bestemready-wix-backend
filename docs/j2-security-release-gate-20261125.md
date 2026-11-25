# J2 — security and integration release gate

2026-11-25. Development only. Based on the team brief J2, pages 1–2.
Do not enable real accounts or family data on personal infrastructure.
J1 company-owned hosting, Wix ownership/access and shared integration agreement remain deferred.

## Inspected
- parent-auth-core.js (blob 37e392263cbab7ed96fb0f8dd22acdeb8689e440)
- child-profiles-core.js (blob b61dd980d5c0fc89f9a916c255e6a901a12da950)
- staff-access-core.js (blob 5284be0e62e5c9f2c6f743372d78b84a136a0a44)
- http-functions.js (blob 247da036408d0eeeeb133acb907460e944b5f75f): 15 LMS handlers, no imports or mounted endpoints for these three new cores.
- Personal frontend parent.sign-in.tsx and parent.dashboard.tsx: isolated example UI; no fetch or local/session storage; no actual account or consent creation.
- Development CMS My Site 1: all six J2 collections verified ADMIN-only read/insert/update/remove. Children.parentId and PrivacyConsents.parentId are actual references to Parents.
- Corrected AuthenticationChallenges schema by adding TEXT stateVersion and verified readback. Total J2 custom fields now 36. No record writes.
- Prior simulations reported 7 auth, 12 child, 12 staff checks, all with mock adapters. Not a live or independent security review.

## Required before enabling production J2
1. Company-owned deployment and site; confirm parent/staff identity design with Shimi. Correct Wix OAuth callback configuration, publication, and individual staff account provisioning. No public admin bypass.
2. Real atomic store: deterministic primary IDs and conditional update matching prior stateVersion, consistent reads, conflict handling, field validation, date conversions and unique email/account mappings. Wix documents conditional data updates; runtime atomicity, duplicate insert and failure semantics must be tested. Never use an unguarded save/update as fallback.
3. Real cryptographic adapter (CSPRNG, domain-separated keyed digests, constant-time comparison); secret storage, key rotation and no raw codes/session tokens persisted or logged. Validate parentId UUID contract shared with child core. Prevent unexpected account creation for disabled identities.
4. Global/network/account abuse controls, request size limits, resend/lockout invariants, server-side timestamps; count malformed requests at HTTP edge. Verify concurrency, timeout, expired challenge and resend interactions, including possible pre-CAS comparisons; prevent timing or response differences leaking information. Current auth core CAS is a contract, not an implemented datastore.
5. Company-approved OTP mail provider and sender, safe resend behavior on delivery failure, enumeration-safe responses, retention/deletion policy. No real emails yet.
6. Same-origin secure HTTP boundary, HttpOnly Secure SameSite cookies, CSRF/origin checks for mutations, session lookup/expiry/revocation/logout, server-side account status checks, no raw tokens in JSON. Current parent core returns an internal token; never expose its result directly.
7. Approved versioned privacy notice and immutable consent-recording endpoint using authenticated parent identity and server timestamp; require appropriate consent before collecting child records. No draft consent used for actual registrations.
8. Implement child storage adapters with exact parent reference mapping, pagination, conditional partial edits, deterministic idempotency key; ensure parent A cannot read/update parent B even when URL/body changed. Ensure account disabling/revocation and staff checks are server-enforced on each request. No live child API yet.
9. Staff separate entry, verified Wix member identity, exact single active staff record, server-derived role checks, independent staff accounts. Role matrix is proposed and must be confirmed; audit staff actions in J4/J5.
10. Wire UI to real endpoints only after adapters pass tests, guard routes, avoid real data in preview, verify accessibility, mobile and desktop, compile existing frontend/backend remotely. Do not overwrite legacy student mode blindly. Existing course/PDF access is not protected; J5 requires approved security design and real server protection.

## Acceptance tests — not yet executed on live development deployment
- Create two fictional parents; same normalized email cannot create duplicate accounts, including concurrent signup.
- Successful email verification, five wrong codes lock attempts, correct code denied while locked, resends do not reset count, retry after lock, expired and reused code refused, 100 simultaneous requests, provider failure.
- Parent A cannot retrieve or edit B's child by changing URL, body or direct API call; lists return only owned children, blocked accounts denied.
- Privacy version and acceptance timestamp persisted; no extra child data. Multiple child profiles and replay-safe creation.
- Secure cookie, CSRF rejection, expiry, logout/revocation, token theft exposure review; no secrets/codes in logs/browser bundles.
- Staff separate sign-in, no role escalation, disabled/duplicate/unlisted account denied; approved staff identity returned.
- Direct CMS read/write by visitor/member rejected.
- Complete fictional family walkthrough on company infrastructure; independent review of authentication before launch.

J2 status: prototype foundation implemented; production acceptance NOT PASSED. Do not claim complete or launch. J3 can be designed in parallel with fictional data, but payment activation depends on validated parent/child identity, company-owned hosting and HitPay test account.
