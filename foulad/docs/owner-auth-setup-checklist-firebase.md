# Owner checklist: Firebase for shopper phone sign-in (OTP)

Lane PH1, 2026-11-30. Part of the consolidated [owner-auth-setup-checklist.md](owner-auth-setup-checklist.md). Design
and evidence: [ADR 0018](adr/0018-shopper-phone-otp.md).

**Every step here is owner-only.** Agents have no Firebase, Google Cloud or Railway access and change nothing there.
**Production SMS stays disabled** until billing is set up and the end-to-end validation (step 12) passes. Real SMS
needs `SEDRA_PHONE_PRODUCTION=1` AND the platform-admin activation (step 13) AND limits above zero. Nothing below
turns it on by itself.

Facts used here were read from Google's documentation on 2026-11-30 (links in ADR 0018). Recheck prices before
raising any limit.

| # | Step | Where | Why |
| --- | --- | --- | --- |
| 1 | Confirm the project | Firebase console | One project for Sedra |
| 2 | Upgrade to Blaze, then set a budget with alerts | Firebase / Cloud Billing | SMS needs billing; alerts only |
| 3 | SMS region policy: allow only BH, SA, AE, KW, QA, OM | Firebase Auth settings | Blocks toll fraud elsewhere |
| 4 | Test phone numbers: fictional range only | Firebase Auth sign-in method | A test number signs in with a fixed code |
| 5 | Server API key for Core | Google Cloud credentials | Core sends every SMS |
| 6 | reCAPTCHA (Identity Platform) and authorized domains | Firebase / Cloud console | `sendVerificationCode` needs a reCAPTCHA token |
| 7 | App Check: register the web app (reCAPTCHA Enterprise) | Firebase App Check | Core verifies the token |
| 8 | Optional: upgrade to Identity Platform, then enforce App Check on Authentication | Firebase | Required for enforcement |
| 9 | Optional: reCAPTCHA SMS defense | Google Cloud | Toll-fraud scoring (Preview) |
| 10 | Restrict client API keys (hard stop) | Google Cloud credentials | Clients can no longer send SMS around Core |
| 11 | Railway variables (names below) | Railway `sedra-backend`, storefront Worker | Core configuration |
| 12 | End-to-end validation on a real device and number | - | Before any activation |
| 13 | Activate: `SEDRA_PHONE_PRODUCTION=1`, then the admin switch | Railway, admin API | Last step |

## 1. Confirm the project (owner)

Firebase console > Project settings > General. Confirm:
- the **Project ID**: Sedra docs record `sedra-d53d4`. Tell Core if it differs;
- the **Project number** (digits). Core needs it for App Check (`FIREBASE_PROJECT_NUMBER`).

Do not create a second project.

## 2. Blaze plan and budget (owner)

1. Firebase console > Usage and billing > Modify plan > **Blaze**. Since September 2024, phone authentication only
   sends SMS with a Cloud Billing account.
2. When prompted, create a budget. Suggested: USD 10 a month with alerts at 50, 90 and 100%, sent to you.
   - **Budgets only alert.** They do not stop Authentication: spend caps exist only for AI Logic, App Hosting, Cloud
     Functions and Extensions. Sedra's enforced limits are Core's (step 13).
   - Optional last resort: Google documents using budget notifications to disable billing programmatically. That
     stops every paid service of the project, so only consider it with Core.
3. Cost reference: the per-SMS prices in USD are BH 0.04, AE 0.09, OM 0.11, SA 0.18, QA 0.19, KW 0.22. Google's
   price list states: "The first ten SMS that you send per day are not billed." It does not say whether that is per
   project or per billing account. Core's default limit is 10 SMS a day (300 a month), so the daily ceiling is
   10 x USD 0.22 = USD 2.20 if the allowance did not apply.

## 3. SMS region policy (owner)

Firebase console > Security > Authentication > Settings > **SMS region policy** > **Allow** > Select regions:
**Bahrain, Saudi Arabia, United Arab Emirates, Kuwait, Qatar, Oman** > Save.
- Allowlist and denylist are exclusive: saving one replaces the other.
- The policy applies immediately, by the region code of the number.
- Google states that new projects allow no regions by default. Check the current setting of this project either way.
- With multi-tenancy, set it per tenant (Sedra does not use tenants).

Core applies the same six-country allowlist before sending (`phone_country_not_supported`).

## 4. Test phone numbers (owner)

Firebase console > Authentication > Sign-in method > Phone > **Phone numbers for testing**:
- keep **only** fictional numbers in `+1 NXX 555-01XX` (for example `+1 650 555 0123`) with hard-to-guess codes;
- **remove every other test number**. A test number signs in with its fixed code and its Firebase token looks like
  a real verification. Core never counts fictional or listed test numbers as verified (`FIREBASE_TEST_PHONE_NUMBERS`,
  #78), but the console must not hold real-looking ones.

Not verified: whether the region policy (step 3, no US) also blocks fictional `+1` test numbers. Check it in step 12.
If it does, QA uses Core's `test_only` mode only before the region policy is set, or Core needs a decision.

## 5. Server API key for Core (owner)

Google Cloud console (same project) > APIs and services > Credentials > **Create credentials > API key**.
- Name: "Sedra Core server, Identity Toolkit".
- **API restrictions: Restrict key > Identity Toolkit API only.**
- Application restrictions: none. Railway has no fixed egress address. The key is a **secret**: it goes only into
  Railway (step 11), never into an app, page or repository.

Core calls `accounts:sendVerificationCode` and `accounts:signInWithPhoneNumber` with this key.

## 6. reCAPTCHA for phone sign-in and authorized domains (owner)

`sendVerificationCode` needs a reCAPTCHA token. Sedra uses reCAPTCHA Enterprise, which Identity Platform provisions.
1. Google Cloud console > Security > reCAPTCHA: enable the reCAPTCHA Enterprise API for the project.
2. Firebase console > Authentication > Settings > **Authorized domains**:
   - keep `sedra.one` and `api.sedra.one`;
   - add only the Sedra-hosted pages that show the phone field (proposed: `sedra.one`, the central account page);
   - remove `localhost` (Google recommends this for production projects);
   - do **not** add merchants' custom domains. Custom-domain stores sign shoppers in through `sedra.one/account` and
     the existing store handoff (`shopper-auth-readiness.md` 3.4). Domains cannot be added for every merchant.
3. Read the web site key Identity Platform uses for phone (Core needs it as `SEDRA_PHONE_RECAPTCHA_SITE_KEY`):
   Identity Toolkit `GET https://identitytoolkit.googleapis.com/v2/recaptchaConfig?clientType=CLIENT_TYPE_WEB&version=RECAPTCHA_ENTERPRISE&key=<web key>`
   returns `recaptchaKey` (`projects/<project>/keys/<site key>`) once reCAPTCHA is in AUDIT or ENFORCE for phone
   (step 9 sets that). Give Core only the site key part. It is public.

To validate in step 12 (not documented): Firebase accepts a reCAPTCHA Enterprise token made in the shopper's browser
and submitted by Core server-side.

## 7. App Check registration (owner)

Firebase console > Security > **App Check** > Apps:

| Platform | Provider | Status |
| --- | --- | --- |
| Web (the Sedra web app used by the account page) | **reCAPTCHA Enterprise** (create a reCAPTCHA Enterprise key for `sedra.one` in Google Cloud and register it) | **Primary path, do this** |
| iOS `com.sedra.app` (Team ID DA7932KCNX) | App Attest (DeviceCheck fallback) | **Conditional: only if the owner approves adding the Firebase iOS SDK.** Not approved yet; the iOS app has no Firebase SDK and no shopper sign-in |
| Android | Play Integrity | Not applicable: there is no Sedra Android app |

Then give Core the project number (step 1). Optionally give it the web app's App ID (`1:<number>:web:<id>`) as
`FIREBASE_APP_CHECK_APP_IDS`, so only that app's tokens are accepted.

Core verifies the token on every send and requires it in production. You do not need to turn on Firebase's own
enforcement for Core's check to work.

## 8. Optional: Identity Platform upgrade and App Check enforcement on Authentication (owner)

Enforcing App Check for **Authentication** requires upgrading to "Firebase Authentication with Identity Platform"
(Firebase Auth FAQ), and the enforcement itself is a Preview feature.
- Upgrade cost: Identity Platform bills monthly active users; tier 1 (which includes phone) is free up to 50,000 MAU.
  SMS prices are unchanged.
- The upgrade also removes the 3,000 SMS a day project ceiling ("Billing instrument: No SMS/day limit"), so Core's
  limits become the only daily ceiling.

Steps:
1. Firebase console > Authentication > Settings > **Upgrade to Identity Platform**.
2. App Check > APIs > **Authentication**: watch the metrics for at least a week ("Verified" vs "Unverified"), then
   click **Enforce**. Enforcement takes up to 15 minutes to apply.

Core forwards the client's App Check token, so Core's own calls pass enforcement. Enforcement makes direct client
calls harder. It does not stop them while the web key may call Identity Toolkit (step 10).

## 9. Optional: reCAPTCHA SMS defense (owner, Preview)

Follow https://cloud.google.com/identity-platform/docs/recaptcha-tfp:
1. Create the Identity Toolkit service identity and grant it `roles/identitytoolkit.serviceAgent`.
2. Enable SMS defense under reCAPTCHA > Settings.
3. Set `recaptchaConfig.phoneEnforcementState = ENFORCE`, `useSmsTollFraudProtection = true` and
   `tollFraudManagedRules = [{action: BLOCK, startScore: 0.5}]` (Google recommends starting at 0.5 or lower).

Pre-GA terms apply.

## 10. Hard stop: restrict the client API keys (owner)

This is the only step that stops anyone from making Firebase send SMS around Core. Firebase console > Project
settings shows each app's API key; Google Cloud > Credentials lists them.
- **Browser key** (`FIREBASE_WEB_API_KEY`): under API restrictions, **remove the Identity Toolkit API**. Keep the
  Firebase App Check API (the web App Check token exchange) and anything else in use.
- **iOS key** (if one exists): remove the Identity Toolkit API as well while no app uses Firebase phone auth.

**Before doing this**, confirm with Core:
- the merchant phone flows have moved to the Core-proxied path. `/me/phone` and the MCP gateway phone page use the
  Firebase JS SDK with the web key when `SEDRA_PHONE_VERIFICATION=1`. They are off in production today, but would
  break and would bypass Core's limits;
- `curl -s https://api.sedra.one/sedra/app/auth/providers` shows `phone.available: false`.

Optional, not a spending control: Google Cloud > APIs and services > Identity Toolkit API > **Quotas**. Lowering
"Queries per minute" caps all Identity Toolkit traffic, sign-ins included, with enforcement latency. Use it only as an
extra brake.

## 11. Railway variables (names only; owner sets values)

Service `sedra-backend` unless noted. Secrets are marked; never paste values into chat, issues or repositories.

| Variable | Value | Secret |
| --- | --- | --- |
| `FIREBASE_PROJECT_ID` | already set (step 1) | no |
| `FIREBASE_PROJECT_NUMBER` | project number (step 1) | no |
| `FIREBASE_AUTH_SERVER_API_KEY` | server key (step 5) | **yes** |
| `SEDRA_PHONE_RECAPTCHA_SITE_KEY` | reCAPTCHA Enterprise site key for phone (step 6) | no |
| `FIREBASE_APP_CHECK_APP_IDS` | optional, web App ID(s), comma-separated (step 7) | no |
| `SEDRA_PHONE_APP_CHECK` | leave unset (required in production). `optional` only for a short diagnosis | no |
| `SEDRA_STOREFRONT_IP_SECRET` | 32+ random characters, set in Core AND the storefront Worker, so per-IP limits see the shopper's IP | **yes** |
| `CUSTOMER_PHONE_SIGNIN` | already `1` | no |
| `FIREBASE_TEST_PHONE_NUMBERS` | optional, the fictional test numbers of step 4 (#78) | no |
| `SEDRA_PHONE_PRODUCTION` | **leave unset** until step 13 | no |

## 12. End-to-end validation (owner with Core, before activation)

With `SEDRA_PHONE_PRODUCTION` still unset:
1. `curl -s https://api.sedra.one/sedra/customer/auth/phone/config` shows `"status":"test_only"`.
2. Sign in with a fictional test number end to end on the web page. Then for a short window, Core sets
   `SEDRA_PHONE_PRODUCTION=1` and you set `sms_enabled: true` with `daily_limit: 3`. Then:
   - a real **Bahrain** number receives the SMS in Arabic, and in English with the English locale;
   - a number from a non-allowed country is refused by Core;
   - the 4th SMS of the day is refused;
   - the admin view shows 3 SMS and an estimated cost;
   - Cloud Billing shows the SMS within a day.
3. Turn `sms_enabled` off again and confirm `phone/config` shows `test_only` and the providers endpoint
   `"phone":false`.

## 13. Activation (owner go-ahead)

1. Railway: `SEDRA_PHONE_PRODUCTION=1` (Core sets it on your instruction).
2. Platform admin (you), on api.sedra.one, with a platform-admin session:
   `POST /admin/sedra/shopper-phone/settings` with
   `{"settings":{"sms_enabled":true,"daily_limit":10,"monthly_limit":300},"reason":"owner approval <date>"}`.
3. Check `GET /admin/sedra/shopper-phone` (availability `production`, limits, usage) and
   `GET /sedra/customer/auth/providers` (`"phone":true`).

To stop at any time, `POST /admin/sedra/shopper-phone/settings` with `{"settings":{"sms_enabled":false},"reason":"..."}`.
It applies to the next send on every instance, and the providers endpoint reports phone off within 30 seconds.
