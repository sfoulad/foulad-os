# ADR 0018: Shopper phone OTP through Core, with enforced SMS spending limits

Status: proposed (lane PH1, owner decision 2026-11-30). Production SMS stays **disabled**: nothing in this change
turns it on.

**Context.** The owner made phone OTP a fully supported shopper sign-in method, next to email codes, Google and Apple,
for numbers in Bahrain, Saudi Arabia, the UAE, Kuwait, Qatar and Oman. Real SMS costs money per message
(Firebase Authentication bills per SMS on Blaze). The owner wants spending controls that stop sending, not billing
alerts. Before this change, a client could get a Firebase phone token by calling Firebase directly (the Firebase web
API key is public) and Core accepted it (`POST /sedra/customer/auth/id-token {provider: "phone"}`). Any limit Core
kept could therefore be bypassed, and Core never saw the SMS.

Facts checked on 2026-11-30 against official documentation:

| Fact | Source |
| --- | --- |
| Price per SMS sent, USD: BH 0.04, AE 0.09, OM 0.11, SA 0.18, QA 0.19, KW 0.22 (others up to 0.46) | [Identity Platform pricing](https://cloud.google.com/identity-platform/pricing), section "For phone authentication and multi-factor authentication" |
| "The first ten SMS that you send per day are not billed." The page does not say whether this is per project or per billing account | same page |
| SMS needs a Cloud Billing account (Blaze). Since September 2024 Spark sends no SMS | [Firebase pricing](https://firebase.google.com/pricing) ("Phone Auth: Blaze, billed per SMS sent"), [Auth FAQ](https://firebase.google.com/docs/auth/faq-and-troubleshooting) |
| Firebase Authentication (not upgraded): 3,000 SMS a day per project. Identity Platform with billing: no SMS/day limit. Per IP: 150 verification requests an hour, 50 SMS a minute, 500 SMS an hour. Plus an unpublished per-number limit | [Auth limits](https://firebase.google.com/docs/auth/limits), [Identity Platform quotas](https://cloud.google.com/identity-platform/quotas) |
| Budgets are alerts only and do not pause services. Spend-cap budgets exist only for AI Logic, App Hosting, Cloud Functions and Extensions, not Authentication | [Avoid surprise bills](https://firebase.google.com/docs/projects/billing/avoid-surprise-bills) |
| SMS region policy: allowlist-only or denylist-only. Enforcement is immediate, based on the number's region code. New projects allow no regions | [SMS regions](https://docs.cloud.google.com/identity-platform/docs/admin/sms-regions), [Web phone auth](https://firebase.google.com/docs/auth/web/phone-auth) |
| App Check can be enforced for Authentication (Preview). It requires the upgrade to Firebase Authentication with Identity Platform. It covers SendVerificationCode and SignInWithPhoneNumber, and takes up to 15 minutes to apply. It does not stop abuse through the real app | [App Check](https://firebase.google.com/docs/app-check), [Enable enforcement](https://firebase.google.com/docs/app-check/enable-enforcement), [Identity Platform App Check](https://docs.cloud.google.com/identity-platform/docs/admin/app-check-integration), [Auth FAQ](https://firebase.google.com/docs/auth/faq-and-troubleshooting) |
| `accounts:sendVerificationCode` takes `phoneNumber` plus one of: `recaptchaToken`; a reCAPTCHA Enterprise `captchaResponse` with `clientType` and `recaptchaVersion`; an iOS receipt; or a Play Integrity token. The SMS language comes from the `X-Firebase-Locale` header | [sendVerificationCode](https://cloud.google.com/identity-platform/docs/reference/rest/v1/accounts/sendVerificationCode), [signInWithPhoneNumber](https://cloud.google.com/identity-platform/docs/reference/rest/v1/accounts/signInWithPhoneNumber) |
| reCAPTCHA SMS defense (Preview) scores toll-fraud risk and blocks above a threshold. The recommended starting threshold is 0.5. The Firebase web SDK uses the action name `sendVerificationCode` | [reCAPTCHA SMS defense](https://cloud.google.com/identity-platform/docs/recaptcha-tfp), Firebase JS SDK `packages/auth/src/api/index.ts` |
| reCAPTCHA pricing: the Essentials tier is free up to 10,000 assessments per calendar month, counted per organization across all sites. Premium is free to 10,000, then a USD 8 flat fee up to 100,000, then USD 1 per 1,000. A token can be assessed only once and expires after two minutes | [Compare tiers](https://cloud.google.com/recaptcha/docs/compare-tiers), [Create assessment](https://cloud.google.com/recaptcha/docs/create-assessment-website) |
| Identity Platform MAU pricing (tier 1: email, phone, anonymous, social), USD: 0 to 50,000 free; 50,000 to 100,000 0.0055; 100,000 to 1,000,000 0.0046; 1,000,000 to 10,000,000 0.0032; above 0.0025. Tier 2 (OIDC, SAML): 50 free, then 0.015 | [Identity Platform pricing](https://cloud.google.com/identity-platform/pricing) |
| An API key may be sent in the `X-Goog-Api-Key` header instead of `?key=` | [System parameters](https://cloud.google.com/apis/docs/system-parameters) |
| GCC number recycling: no regulator publishes a reuse (quarantine) period that we could verify. In 2017 Bahrain's three operators capped prepaid validity at 100 days per top-up; the TRA denied ordering it | [Daily Tribune, 12 July 2017](https://www.newsofbahrain.com/bahrain/35353.html). TRA and CST numbering documents were searched without result |
| An App Check token is verified with the JWKS `https://firebaseappcheck.googleapis.com/v1/jwks`: RS256, typ JWT, issuer `https://firebaseappcheck.googleapis.com/<project number>`, audience including `projects/<project number>` | [Custom backend](https://firebase.google.com/docs/app-check/custom-resource-backend) |
| API quotas cap requests per API, per minute or per day, not money. Enforcement has latency | [Capping API usage](https://cloud.google.com/apis/docs/capping-api-usage) |

**Decision.**

1. **Core is the only sender of real SMS** for every application on the Firebase project (owner decision
   2026-11-30): shopper phone sign-in now, and merchant `/me/phone`, the MCP phone page and iOS in the follow-up PR.
   All of them reserve from the **one global budget** (`g:d` / `g:m`, default 10 a day and 300 a month,
   configurable by platform admins).
   - `POST /sedra/customer/auth/phone/start` runs every check, then calls Identity Toolkit
     `accounts:sendVerificationCode` server-side. It uses a key only Core holds (`FIREBASE_AUTH_SERVER_API_KEY`) and
     forwards the client's reCAPTCHA Enterprise token and App Check token.
   - The Firebase `sessionInfo` stays in Core. The client gets an opaque `verification_id`.
   - `POST /sedra/customer/auth/phone/verify` calls `accounts:signInWithPhoneNumber`. It then verifies the returned
     Firebase ID token the same way as before (signature, project, `auth_time` within 10 minutes, one atomic use) and
     checks that the token's number matches the number the code was sent to.
   - A Firebase token for a **real** number presented to `id-token` is refused (`phone_flow_required`). Fictional
     test numbers stay accepted there for QA; Firebase sends them no SMS.
2. **Enforced limits.** Counters are conditional upserts on `foulad_sms_counter` in one Postgres transaction per
   reservation, in key order. Of two concurrent sends at a limit, exactly one passes (proven on Postgres). A send:
   1. Abuse reservation:
      - resend cooldown of 60 s;
      - per number: 3 an hour, 5 a day;
      - per **verified** client IP: 5 an hour, 10 a day. Verified means signed by the storefront Worker or the MCP
        gateway (#78's `clientIpDetails`), or a configured trusted header. Every other request shares **one
        "unattributed" bucket**: 3 an hour. A bare `cf-worker` header is never trusted;
      - Core's daily reCAPTCHA assessment cap (300).

      There is no per-device limit: an App Check token identifies the app, not the device. A client-chosen device id
      proves nothing.
   2. Core's own **reCAPTCHA Enterprise assessment** of a second token (action `sedra_phone_start`): valid, right
      action, score of at least 0.5, and for web a hostname on the allowlist. This happens before any budget is
      touched. It is free within the Essentials tier.
   3. Budget reservation: only `g:d` and `g:m`, so the budget's atomicity does not lean on any other key.
   4. Firebase sends. Only a **confirmed** send counts toward per-country usage and the **sliding** 10-minute burst
      window (two buckets, the previous one weighted). That window opens the circuit breaker: more than 5 in 10
      minutes pauses all sending for 60 minutes. Junk requests never trip it.

   A request Firebase definitely refused gives the budget back. Settings are read fresh before every send.

   Test numbers (fictional `+1 NXX 555-01XX` only; a real number in `FIREBASE_TEST_PHONE_NUMBERS` stays real) use
   their own counters and never spend the real budget. On verify, the per-code attempts (5) and the per-number daily
   wrong-code cap (10) are reserved atomically before Firebase checks the code.
3. **Production needs all of these:**
   - `SEDRA_PHONE_PRODUCTION=1` (owner: Blaze and a real-device test done);
   - the server key, sent in `X-Goog-Api-Key`;
   - the reCAPTCHA site key;
   - the platform admin's activation (`sms_enabled`, default **false**);
   - daily and monthly limits above zero, with the breaker closed.

   Otherwise phone is `test_only` (fictional numbers only, never a real SMS) or `off`. Core reports exactly this:
   - `GET /sedra/customer/auth/providers`: the `phone` boolean and `methods.phone`, with reason `sms_not_activated`.
     #73's checkout rule reads it through `productionSignInMethods()` / `offeredSignInMethods()`;
   - `GET /sedra/customer/auth/phone/config`;
   - the admin view.
4. **Countries.** The six countries only, checked by Core before anything is sent: `phone_country_not_supported`
   (400) for any other country. Only mobile numbers are accepted. The Firebase SMS region policy should hold the same
   allowlist (owner step).
5. **Country and language.** The preselected country is the first supported value of: the explicit choice, the
   storefront region, the device or browser locale, Accept-Language, else BH. The shopper can always change it. The
   SMS language (`ar` or `en`) follows the shopper's locale, sent to Firebase as `X-Firebase-Locale`. Error messages
   carry en/ar `user_message`.
6. **App Check.** Core verifies the `X-Firebase-AppCheck` token itself, on start AND verify (forwarded to Firebase on
   both). It is required by default in production (`SEDRA_PHONE_APP_CHECK=optional` relaxes it); an invalid token is
   always refused. The subject must be in `FIREBASE_APP_CHECK_APP_IDS`: the web app and the iOS app `com.sedra.app`
   of the same project. Without the allowlist no token is accepted.

   The web page that obtains the tokens is `sedra.one/account/signin/phone`: the only storefront page with scripts.
   Its CSP has a per-response nonce and exact hosts; every other page keeps `script-src 'none'` (tested).
7. **Identity and linking** (principles of ADR 0017):
   - The verified number in E.164 is the identity: a `sedra_phone` method with `entity_id` = the number. Older
     methods keyed by the Firebase uid are still found and never re-keyed.
   - Each sign-in records `phone_e164`, `phone_verified_at`, `phone_production` and `phone_test_number`. #78's
     `customerHasVerifiedPhone` counts only production verifications of real numbers, which satisfies mandatory
     sign-in (#73).
   - A phone sign-in never joins an account by anything else.
   - Linking is only from a signed-in session with a sign-in in the last 10 minutes (`auth_time`), plus the fresh SMS
     proof: the person proves both.
   - A number held by another account is refused (`phone_in_use`), so nothing is merged and no order moves.
   - One number per account: a new verified number replaces the old one.
   - The `(provider, entity_id)` unique index prevents duplicates.
   - Every creation, link, refusal, replacement and move is audited with a masked number.
8. **Recycled numbers and step-up** (owner rules of 2026-11-30: no account transfers without proof of ownership;
   SMS ownership alone must never expose an earlier owner's data).
   - A number not verified for **90 days** (`recycle_after_days`) is dormant. No GCC regulator publishes a reuse
     period we could verify; Bahrain's prepaid validity of 100 days per top-up is the only published figure we found,
     so 90 days errs on the safe side.
   - **No account is entered with a dormant number.** Only `choice: "new_account"` is offered
     (`phone_reassignment_check` for a phone-only account, `phone_step_up_required` when the account has another
     method). It retires the number from the old account; that account and its orders stay untouched.
   - The real owner recovers with another proven method, or through support-led recovery (#76).
   - A dormant **phone-only** account is left without a sign-in method (orphaned) until support recovers it. Its data
     is kept.
   - **Every phone session** (token `sedra_amr: "phone"`) is limited, dormant or not:
     - it sees only data created since its sign-in (`auth_time`): orders, addresses, bookings, wishlist, saved cart,
       profile identity and sign-in method emails. Older items answer 403 `step_up_required` with `methods`;
     - account changes need a step-up: name, email, adding or removing sign-in methods, editing older addresses,
       claiming orders, linking a number;
     - deletion and export need a step-up whose window covers the whole account, otherwise support;
     - the stock `/store` customer, order and account routes answer 403 to such sessions.
   - **Step-up** (`POST /sedra/customer/account/step-up`) proves an email code, Google or Apple. The new token
     carries that method's `sedra_amr` and `sf_since`: when the method was linked to the account, so data from then on
     becomes visible. Another account holding the method or the email: 409 `identity_in_use` / `email_in_use`, never a
     merge.
   - **Permanent anchors.** A method added from a phone-origin session carries `linked_from_phone_session: true` and
     `linked_at` on its identity: the step-up's first method, a method linked from a stepped-up session through
     `sign-in-methods`, and a method that later joins the account only through such a method's email. Every token
     minted from it has `sf_since = linked_at`: an email, Google or Apple sign-in with it, a refresh, and the store
     handoff exchange (derived from the method). So a new holder who adds their own email gets a fresh, restricted
     view, never the old history. The restriction lifts only with a method that existed before (no anchor), or with
     support-led recovery (#76).
   - **Store handoff:** derived from the sign-in method, never from the session. A phone method gives a phone session
     on the store (a step-up is not carried: the shopper steps up again on each store); an anchored method keeps its
     anchor.
   - **Gated routes:**
     - addresses, orders, bookings, wishlist, saved cart, profile, sign-in methods, preferences, export and deletion;
     - the stock `/store` customer, order and account routes;
     - `/store/{sedra,foulad}/booking/bookings`, `:id`, `cancel`, `reschedule`, `confirm` and `payment`.
   - **Recency:** deletion and export also need a sign-in in the last 10 minutes, for every session (the stub of #77's
     `requireStrongRecentSignIn`).
   - The gate is `requireSecondFactorFor(req, customerId, purpose)` (`shopper-phone/step-up.ts`), built on the shared
     `requireStrongRecentSignIn(ctx)` (`lib/foulad/step-up.ts`). That file is a stub of #77's API until #77 merges.
   - Customer tokens carry `auth_time` (as #73) and `sedra_amr` (as #77). `/auth/token/refresh` keeps them and
     `sf_since`, so the window cannot be renewed by refreshing.
   - Phone-only shoppers are prompted to add an email (`prompts: ["add_email"]`).
9. **Platform admin.** `GET /admin/sedra/shopper-phone` returns:
   - true availability and its reasons;
   - activation and limits;
   - SMS sent today and this month, per country;
   - the **estimated** cost from the verified prices;
   - breaker state and settings history.

   `POST .../settings` and `POST .../breaker/reset` change them; both need a reason, record a revision and are
   audited. Access: `platformAdminGuard` (`/admin*`), RBAC `authorize({ resource: "sedra_shopper_phone" })` (a no-op
   until the RBAC module is installed) and a platform-admin check in each route.
10. **Client IP.** Per-IP limits use only an IP that #78's `clientIpDetails` verified: signed by the storefront Worker
    (`verifiedStorefrontIp`, `SEDRA_STOREFRONT_IP_SECRET`) or by the MCP gateway, or from a configured trusted header.
    Everything else shares the unattributed bucket (3 an hour), except a verified App Attest iOS app, which has its
    own bucket per App Check app id (30 an hour). Production phone mode requires `SEDRA_STOREFRONT_IP_SECRET`
    (32+ characters); without it every web request would share the unattributed bucket.

    **Residual denial-of-service risk.** A failed or invalid reCAPTCHA assessment gives back its unattributed and
    assessment slots, so junk tokens cannot drain them. Valid reCAPTCHA tokens with a passing score still consume them:
    a determined attacker who passes reCAPTCHA can use up the unattributed bucket (unsigned callers only) and the daily
    assessment cap, which pauses phone sign-in for everyone until the next window. Verified-IP shoppers and the iOS
    bucket are unaffected by the unattributed bucket, but share the daily budget and the assessment cap. Mitigations:
    reCAPTCHA SMS defense (checklist step 9), the admin limits, and other sign-in methods staying available.

11. **Every SMS path, one budget** (PR `feat/merchant-phone-core-sms`):
    - Merchant phone verification (`POST /sedra/app/me/phone`) and merchant phone sign-in (`POST /sedra/app/auth/phone/verify`,
      or `POST /sedra/app/auth/phone` with provider `sedra`) use Core-sent codes: `GET /sedra/app/auth/phone/config`
      and `POST /sedra/app/auth/phone/start` mirror the shopper routes, through the same flow (namespaced by purpose), limits and
      global budget. Shoppers need `CUSTOMER_PHONE_SIGNIN`; merchants need `SEDRA_PHONE_VERIFICATION`.
    - A verification started for one purpose is never accepted for the other.
    - Provider `firebase` (a client-obtained token) accepts fictional test numbers only; anything else gets 409
      `phone_flow_required`. Merchant production readiness follows the same SMS activation.
    - The MCP gateway page drops Firebase Auth: it collects the reCAPTCHA token pair and an App Check token, and calls
      Core. `GET /sedra/app/auth/providers` no longer returns `phone.web`; the page reads App Check values from the
      merchant phone config.
    - iOS clients send `client: "ios"`; Core assesses with the iOS site key (`SEDRA_PHONE_RECAPTCHA_IOS_SITE_KEY`).
    - Client contract: `phone-otp-client-contract.md`.

**Which layer enforces what.**

| Control | Core (this change, in force once deployed) | Firebase / Google Cloud (owner console steps) |
| --- | --- | --- |
| Daily and monthly SMS budget | Yes, atomic, refuses before sending | No equivalent. Budgets are alerts only. The Firebase Auth 3,000/day ceiling is not a spending control |
| Six-country allowlist | Yes | SMS region policy, allowlist-only |
| Per number, per verified IP or one shared unattributed bucket, cooldown, attempts | Yes | Firebase's own per-IP and per-number limits (fixed) |
| Circuit breaker | Yes | - |
| App Check | Verified by Core | Enforcement on Authentication (Preview, needs the Identity Platform upgrade) |
| Bot and toll-fraud scoring | Core's own reCAPTCHA Enterprise assessment before any budget, plus the token for Firebase | reCAPTCHA Enterprise / SMS defense (Preview) |
| No direct client sending | Refuses real-number tokens not obtained through Core | **Hard stop:** remove the Identity Toolkit API from every client API key's API restrictions, so only Core's server key can call `sendVerificationCode` |

**Remaining bypass until the owner's steps are done.** Core's limits cover every SMS Core sends, and Core no longer
accepts a token for a real number that it did not issue. But while the public web key may call the Identity Toolkit
API, anyone can still make Firebase **send** SMS (cost) by calling `sendVerificationCode` directly, even though the
result is useless at Sedra. Only the API-key restriction closes that path. The region policy limits it to the six
countries, App Check enforcement and reCAPTCHA make it harder, and lowering the Identity Toolkit quota caps all
Identity Toolkit traffic, not SMS. Before the key restriction, check:
- the merchant phone flows. `/me/phone` and the MCP gateway's phone page use the Firebase JS SDK with the web key
  when `SEDRA_PHONE_VERIFICATION=1`. They move to the Core-sent path in the follow-up PR
  (`feat/merchant-phone-core-sms`), and the key restriction waits for that. Both are off in production today;
- that the web key keeps the Firebase App Check API for the App Check token exchange.

**Consequences.**
- New table `foulad_sms_counter` (onboarding module, generated migration).
- Settings live in `foulad_onboarding_setting` (key `shopper_phone_sms`, with revisions).
- Firebase sees Core's egress IP for every proxied call, so its per-IP limits become a ceiling for Sedra as a whole:
  150 verification requests an hour, 50 SMS a minute and 500 an hour. That is far above the 10-a-day default.
- The web flow has a scoped script exception on `sedra.one/account/signin/phone` only (owner approval; ADR 0006 still
  holds everywhere else).
- New stub `lib/foulad/step-up.ts` (#77's API) to be replaced by #77's file when it merges.
- Real numbers no longer sign in through `id-token`. No client uses that path today.

**Guarded by.**
- `src/lib/foulad/__tests__/shopper-phone.unit.spec.ts`, with Firebase and reCAPTCHA mocked:
  - allowlist, country and locale, production default off, availability;
  - every limit and the unattributed bucket;
  - junk reCAPTCHA (no breaker, no budget) and the sliding burst;
  - refunds;
  - App Check with the web and iOS allowlist, forwarded on verify;
  - the API key in a header;
  - the atomic wrong-code cap;
  - test numbers kept out of the real budget;
  - bypass refusal (fictional numbers only);
  - admin warnings.
- `shopper-phone-step-up.unit.spec.ts`: the gate (window, changes, delete/export), token claims, refresh.
- `integration-tests/http/shopper-phone.spec.ts` on Postgres:
  - the budget key alone is atomic, and 30 parallel sends;
  - no duplicates or orphans;
  - no silent merge, with orders kept;
  - recycled numbers, step-up and the 90-day threshold;
  - audit;
  - over HTTP: `link: true` with the real token mint, refresh, and the phone-session gate on Sedra and `/store`
    routes;
  - admin 401/403/200.
- Storefront `test/phone-signin.test.mjs`: the nonce CSP on the phone page only; `script-src 'none'` everywhere
  else.
- `shopper-auth-readiness.unit.spec.ts` (#78): availability rules.
