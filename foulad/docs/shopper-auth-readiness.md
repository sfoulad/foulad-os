# Shopper sign-in: production readiness (Google, Apple, email code, phone)

Status: readiness plan, 2026-11-30 (lane AP1). Nothing here has been enabled. No secrets in this file.

Owner decisions (2026-11-30):

1. Prepare Google, Apple and email-code sign-in for production shoppers. Enable each method only after its security
   and end-to-end validation passes. Flag any extra infrastructure cost before activation.
2. A verified phone-only account satisfies a business's mandatory sign-in requirement. Production phone verification
   must work for real numbers, not test numbers only. Core is the authoritative source for availability and
   verification status.

Related: `auth-configuration.md` (CORE-082, PR #49: console steps for the shared Google web client and Apple Services
ID), ADR 0016 (checkout policy, PR #73), ADR 0017 (linking policy, PR #60), `launch-readiness.md` section 1 (Firebase
audit), `customers.md` (shopper API).

## 1. Production today (read 2026-11-30)

`GET https://api.sedra.one/sedra/customer/auth/providers`: `{"phone":true,"email":false,"apple":false,"google":false}`.

| Method | State | Why |
| --- | --- | --- |
| Phone | Advertised, test numbers only | `CUSTOMER_PHONE_SIGNIN` and `FIREBASE_*` are set; Firebase project `sedra-d53d4` is on Spark, which sends no SMS |
| Email code | Off | No email provider variables (`SEDRA_EMAIL_PROVIDER`, `RESEND_API_KEY`, `CLOUDFLARE_EMAIL_*`, `SEDRA_EMAIL_FROM`) |
| Google (web) | Off | No `CUSTOMER_GOOGLE_CLIENT_ID` / `CUSTOMER_GOOGLE_CLIENT_SECRET` |
| Apple (web) | Off | No `CUSTOMER_APPLE_SERVICES_ID`, `APPLE_TEAM_ID`, `CUSTOMER_APPLE_KEY_ID`, `CUSTOMER_APPLE_PRIVATE_KEY` |

DNS of `sedra.one`: SPF `v=spf1 include:_spf.mx.cloudflare.net ~all`, MX on Cloudflare Email Routing, **no DMARC
record** (backlog CORE-042 A2), no sending DKIM.

## 2. How Core reports availability

`GET /sedra/customer/auth/providers` (also under `/foulad`), public, no store key:

- `email`, `apple`, `google`, `phone` (booleans, unchanged): Core accepts the method in this deployment.
- `methods.<method>` (additive): `{ available, production, status, proves }`.
  - `production` is true only when any real shopper can complete the method: an email provider is configured (not
    the development log); Google or Apple fully configured; phone with `SEDRA_PHONE_PRODUCTION=1` (Blaze plan and a
    real-device test done).
  - `status`: `production`, `test_only` or `off`.
  - `proves`: `email` or `phone` (what a successful sign-in verifies).

What clients must read:

| Client | Rule |
| --- | --- |
| Storefront (`sedra.one/account`, stores) | Show a button or form only when `methods.<m>.production` is true. Today it shows the email form even when email is off, and falls back to `{ email: true }` when the call fails. |
| Sedra iOS app (shopper sign-in) | Same rule. The phone button must hide while `methods.phone.production` is false. |
| Checkout policy (Core, PR #73) | Count a method towards "sign-in available" only when `production` is true (`productionSignInMethods()`). |
| Merchant tools (app, MCP) | Read the checkout policy, never the booleans. |

## 3. Per method

### 3.1 Email code (recommended first)

Configuration (Railway `sedra-backend`), Cloudflare Email Service (recommended in `auth-configuration.md` 1.2):
`SEDRA_EMAIL_PROVIDER=cloudflare`, `CLOUDFLARE_EMAIL_ACCOUNT_ID`, `CLOUDFLARE_EMAIL_API_TOKEN` (secret, permission
"Email Sending: Edit" only), `SEDRA_EMAIL_FROM=Sedra <no-reply@sedra.one>`, optional `SEDRA_EMAIL_DAILY_BUDGET`.
Note: `auth-configuration.md` uses older names (`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_EMAIL_TOKEN`); the code reads
the `CLOUDFLARE_EMAIL_*` names above. Resend alternative: `SEDRA_EMAIL_PROVIDER=resend`, `RESEND_API_KEY`,
`SEDRA_EMAIL_FROM`.

Owner console steps (Cloudflare): onboard `sedra.one` under Email Service > Email Sending (adds SPF include, DKIM,
`cf-bounce` MX and a DMARC record). Decide DMARC first: Cloudflare adds `p=reject` when none exists. Recommended:
start with `p=none; rua=mailto:<reports address>` for two weeks, then `p=quarantine`, then `p=reject` (CORE-042 A2).
Confirm nothing else sends as `@sedra.one`.

Abuse protection in Core: per-IP route limit (10 a minute start, 20 a minute verify), one code per address per 30 s,
5 attempts per code, and (this PR) per address 5 codes an hour, 10 a day, 15 wrong codes a day across codes, and a
deployment budget of `SEDRA_EMAIL_DAILY_BUDGET` codes a day (default 500). Responses are identical for new and
existing addresses (no enumeration). Remaining gap: no bot challenge on the web form (Cloudflare Turnstile, free,
needs a storefront change and a Core check).

### 3.2 Google

One web OAuth client for all Sedra web sign-in: the MCP client
`159424665790-ppahc0jvo883a5gf6k11rhd8altb8sl2.apps.googleusercontent.com` (already trusted in code as
`SEDRA_GOOGLE_WEB_CLIENT_ID`).

Owner console steps: in that client add the redirect URI `https://api.sedra.one/sedra/customer/auth/google/callback`
(origin `https://api.sedra.one` optional); consent screen External, **In production**, scopes openid, email,
profile only. Copy the client secret.

Railway: `CUSTOMER_GOOGLE_CLIENT_ID=<that id>`, `CUSTOMER_GOOGLE_CLIENT_SECRET` (secret), and the id appended to
`GOOGLE_AUDIENCES` (present; check its value contains the web client).

### 3.3 Apple

Services ID `com.sedra.web` (primary App ID `com.sedra.app`). Owner console steps: add domain `api.sedra.one` and
return URL `https://api.sedra.one/sedra/customer/auth/apple/callback`; create a Sign in with Apple key (`.p8`);
register `no-reply@sedra.one` (and the onboarded domain) under "Sign in with Apple for Email Communication" so mail
to private-relay addresses is delivered.

Railway: `CUSTOMER_APPLE_SERVICES_ID=com.sedra.web`, `APPLE_AUDIENCES` including `com.sedra.web` (present; check
its value), `APPLE_TEAM_ID`, `CUSTOMER_APPLE_KEY_ID`, `CUSTOMER_APPLE_PRIVATE_KEY` (secret).

### 3.4 Custom store domains

No store domain is ever registered with Google or Apple. Every provider redirect goes to `api.sedra.one`, the
callback returns to `sedra.one/account`, and the visitor reaches the store through the store-to-store handoff
(`sedra.one/account/authorize` → one-time PKCE code bound to the store host → `<store>/account/sso`). This is the
right path: Google forbids wildcard redirect URIs and Apple allows at most 100 website URLs. `return_to` only accepts
`*.sedra.one`, by design; a custom domain comes back through the handoff, not `return_to`.

### 3.5 Phone (Firebase)

Owner console steps: upgrade `sedra-d53d4` to **Blaze** with a budget alert; Authentication > Settings > **SMS
region policy: allow only** BH, SA, AE, KW, QA, OM (new projects allow no regions); remove every test phone number
outside the fictional `+1 NXX 555-01XX` range (a test number signs in with a fixed code); enable App Check
(App Attest on iOS) and consider reCAPTCHA SMS defense; restrict the browser API key. Then, after a real-device test,
Railway `SEDRA_PHONE_PRODUCTION=1`. `SEDRA_PHONE_VERIFICATION=1` is the separate merchant switch.

Core protections: Firebase token signature, issuer and audience pinned to the project; (this PR) the SMS code must
be confirmed within 10 minutes and each token signs in once. Firebase enforces its own per-number and per-IP SMS
limits. A phone number never links to an existing account by itself.

Web: there is no web phone flow (the account pages run without scripts; Firebase web phone auth needs its JS SDK and
reCAPTCHA). Phone is app-only until that is designed.

## 4. Cost (owner approval needed before activation)

| Item | Cost | Zero-cost option |
| --- | --- | --- |
| Email, Cloudflare Email Sending | Included in Workers Paid (already paid): 3,000 emails a month, then $0.35 per 1,000. Beta. | Yes, within 3,000 a month |
| Email, Resend free | $0 up to 100 a day and 3,000 a month (hard cap), new vendor | Yes, with the daily cap |
| Google, Apple sign-in | $0 (Apple Developer membership already paid) | Yes |
| Firebase phone SMS | **Blaze plan required** (Spark sends no SMS). Per SMS sent (Identity Platform price list, read 2026-11-30, USD): Bahrain 0.04, UAE 0.09, Oman 0.11, Saudi Arabia 0.18, Qatar 0.19, Kuwait 0.22, other regions up to 0.44. The page states that the first 10 SMS a day are not billed. Recheck prices before approval. | No: real SMS always costs money. The zero-cost path is test numbers only (today) |
| reCAPTCHA SMS defense (optional) | reCAPTCHA free tier is 10,000 assessments a month per organization; whether SMS defense is in the free tier is unconfirmed | Use the SMS region allowlist and App Check (free) |

Toll-fraud exposure without the region allowlist: a bot requesting SMS to premium-rate numbers is billed at up to
$0.44 each; set a Google Cloud budget alert and the allowlist before Blaze.

## 5. Validation before enabling each method

Common: the linking policy (PR #60, ADR 0017) and the checkout eligibility rule (PR #73, amended for decision 2)
merged and deployed; `methods.<m>.production` false until the variables are set.

| Check | Email | Google | Apple | Phone |
| --- | --- | --- | --- | --- |
| Delivery or redirect works on a real account, en and ar | dkim, spf, dmarc pass; not in spam | consent shows Sedra | relay and real address | real BH number |
| New account; existing account by proven email; unproven email gets `link_required` (#60) | yes | Gmail, Workspace `hd`, non-Gmail | relay, icloud, third-party | never links by number |
| Same `sub` as the iOS app reaches the same account | - | yes | yes (grouped Services ID) | - |
| Business requiring sign-in: may check out (#73 + decision 2) | yes | authoritative email only | authoritative email only | verified phone yes |
| Rate limits and abuse: codes per address, wrong-code cap, budget, per-IP | yes | state single use, nonce | state single use, nonce | token reuse, 10-minute age, region policy |
| Enumeration: same answer for known and unknown address | yes | - | - | - |
| Custom domain store: sign in through handoff, cart moves | yes | yes | yes | app only |
| Disable: unset the variables, `production` returns false, buttons hide | yes | yes | yes | yes |

## 6. Recommended order

1. Email code (Cloudflare; DMARC decision first).
2. Google (existing web client; one redirect URI and a secret).
3. Apple (key and return URL).
4. Phone real SMS (Blaze, region allowlist, test numbers removed, budget alert, then `SEDRA_PHONE_PRODUCTION=1`).
