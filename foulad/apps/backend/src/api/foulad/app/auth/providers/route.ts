import { appRoute } from "../../_route"
import "../../../../../lib/foulad/app-auth"
import { listIdentityProviders } from "../../../../../lib/foulad/identity"
import { offeredSignInMethods } from "../../../../../lib/foulad/customer-auth-status"
import { refreshEmailBudget } from "../../../../../lib/foulad/email-budget"
import { phoneProviderStatus } from "../../../../../lib/foulad/onboarding/phone"

/**
 * GET /sedra/app/auth/providers — sign-in methods enabled in this deployment (render buttons from this).
 * Additive: `email` (6-digit email codes) and `phone` (merchant phone sign-in through Core-sent SMS: `start` is the
 * endpoint that sends the code; `web` carries the public reCAPTCHA Enterprise and App Check configuration for web pages).
 */
export const GET = appRoute({ auth: false, limit: 60 }, async (req: any) => {
  // Email codes are off once the monthly sending cap is reached (email-budget.ts), for merchants as for shoppers.
  await refreshEmailBudget(req.scope).catch(() => undefined)
  const ph = phoneProviderStatus()
  const sedra = ph.providers.includes("sedra")
  return {
    providers: listIdentityProviders(),
    email: { available: offeredSignInMethods().email },
    // ADR 0018: Core sends the SMS (POST /sedra/app/auth/phone/start). Clients no longer use Firebase Auth; `web`
    // carries only what a web page needs for reCAPTCHA Enterprise and App Check (public values).
    phone: {
      available: sedra, production: ph.production, start: sedra ? "/sedra/app/auth/phone/start" : null,
      web: sedra && process.env.FIREBASE_WEB_API_KEY && process.env.FIREBASE_WEB_APP_ID && process.env.FIREBASE_APP_CHECK_SITE_KEY && process.env.SEDRA_PHONE_RECAPTCHA_SITE_KEY
        ? { api_key: process.env.FIREBASE_WEB_API_KEY, app_id: process.env.FIREBASE_WEB_APP_ID, project_id: process.env.FIREBASE_PROJECT_ID, app_check_site_key: process.env.FIREBASE_APP_CHECK_SITE_KEY, recaptcha_site_key: process.env.SEDRA_PHONE_RECAPTCHA_SITE_KEY }
        : null,
    },
  }
})
