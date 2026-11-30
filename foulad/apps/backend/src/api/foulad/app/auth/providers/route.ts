import { appRoute } from "../../_route"
import "../../../../../lib/foulad/app-auth"
import { listIdentityProviders } from "../../../../../lib/foulad/identity"
import { emailConfigured } from "../../../../../lib/foulad/email"
import { phoneProviderStatus } from "../../../../../lib/foulad/onboarding/phone"
import { isLocalDevelopment } from "../../../../../lib/foulad/runtime-env"

/**
 * GET /sedra/app/auth/providers — sign-in methods enabled in this deployment (render buttons from this).
 * Additive: `email` (6-digit email codes) and `phone` (merchant phone sign-in; `web` carries the public Firebase web
 * configuration only when merchant phone verification is enabled).
 */
export const GET = appRoute({ auth: false, limit: 60 }, async () => {
  const ph = phoneProviderStatus()
  const firebase = ph.providers.includes("firebase")
  return {
    providers: listIdentityProviders(),
    email: { available: emailConfigured() || isLocalDevelopment() },
    phone: {
      available: firebase, production: ph.production,
      web: firebase && process.env.FIREBASE_WEB_API_KEY ? { api_key: process.env.FIREBASE_WEB_API_KEY, auth_domain: process.env.FIREBASE_AUTH_DOMAIN || `${process.env.FIREBASE_PROJECT_ID}.firebaseapp.com`, project_id: process.env.FIREBASE_PROJECT_ID } : null,
    },
  }
})
