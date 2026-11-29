import { z } from "zod"
import { route } from "../../_lib"
import * as A from "../../../../../lib/foulad/account-center"
import * as Auth from "../../../../../lib/foulad/customer-auth"
import { FouladError } from "../../../../../lib/foulad/errors"
void z; void A; void Auth; void FouladError

/**
 * GET /sedra/customer/auth/providers — sign-in methods available for shoppers.
 * Additive: phone_web is the public Firebase web configuration for phone codes on sedra.one/account (web API keys
 * are public identifiers, restricted by authorized domains); null until configured.
 */
export const GET = route({ auth: false }, async () => {
  const p = Auth.customerProviders()
  const key = process.env.FIREBASE_WEB_API_KEY
  return { ...p, phone_web: p.phone && key ? { api_key: key, auth_domain: process.env.FIREBASE_AUTH_DOMAIN || `${process.env.FIREBASE_PROJECT_ID}.firebaseapp.com`, project_id: process.env.FIREBASE_PROJECT_ID } : null }
})
