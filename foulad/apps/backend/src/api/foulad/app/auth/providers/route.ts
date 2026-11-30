import { appRoute } from "../../_route"
import "../../../../../lib/foulad/app-auth"
import { listIdentityProviders } from "../../../../../lib/foulad/identity"
import { offeredSignInMethods } from "../../../../../lib/foulad/customer-auth-status"
import { refreshEmailBudget } from "../../../../../lib/foulad/email-budget"
import { phoneProviderStatus } from "../../../../../lib/foulad/onboarding/phone"

/**
 * GET /sedra/app/auth/providers — sign-in methods enabled in this deployment (render buttons from this).
 * Additive: `email` (6-digit email codes) and `phone` (merchant phone sign-in; `web` carries the public Firebase web
 * configuration only when merchant phone verification is enabled).
 */
export const GET = appRoute({ auth: false, limit: 60 }, async (req: any) => {
  // Email codes are off once the monthly sending cap is reached (email-budget.ts), for merchants as for shoppers.
  await refreshEmailBudget(req.scope).catch(() => undefined)
  const ph = phoneProviderStatus()
  const firebase = ph.providers.includes("firebase")
  return {
    providers: listIdentityProviders(),
    email: { available: offeredSignInMethods().email },
    phone: {
      available: firebase, production: ph.production,
      web: firebase && process.env.FIREBASE_WEB_API_KEY ? { api_key: process.env.FIREBASE_WEB_API_KEY, auth_domain: process.env.FIREBASE_AUTH_DOMAIN || `${process.env.FIREBASE_PROJECT_ID}.firebaseapp.com`, project_id: process.env.FIREBASE_PROJECT_ID } : null,
    },
  }
})
