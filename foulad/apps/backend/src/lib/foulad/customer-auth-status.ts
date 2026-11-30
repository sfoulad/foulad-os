import { emailConfigured } from "./email"
import { isLocalDevelopment } from "./runtime-env"

/**
 * Authoritative availability of each shopper sign-in method (owner decision 2026-11-30: Core is the source of truth
 * for authentication availability and verification status). Pure: reads only the environment it is given.
 *
 * Per method:
 * - `available`: Core accepts this method in this deployment (the same answer as the legacy booleans of
 *   GET /sedra/customer/auth/providers, which stay unchanged for existing clients).
 * - `production`: any real shopper can complete it. False while the method only works for test identities:
 *   email codes written to the server log (local development) or phone codes for Firebase test numbers only
 *   (Firebase Spark sends no SMS; real SMS needs the Blaze plan and the owner's SEDRA_PHONE_PRODUCTION=1).
 * - `status`: "production" | "test_only" | "off" (one word for clients and dashboards).
 * - `proves`: what a successful sign-in verifies about the person: "email" (email code; Google or Apple only when
 *   the provider is authoritative for the address, see the provider linking policy) or "phone".
 *
 * Clients render a method for shoppers only when `production` is true (test tooling may use `available`). Checkout
 * counts a method towards a business's sign-in requirement only when `production` is true
 * (productionSignInMethods).
 */
type Env = Record<string, string | undefined>
export type ShopperMethod = "email" | "apple" | "google" | "phone"
export type MethodStatus = { available: boolean; production: boolean; status: "production" | "test_only" | "off"; proves: "email" | "phone" }

const list = (v?: string) => (v ?? "").split(",").map((x) => x.trim()).filter(Boolean)
const status = (available: boolean, production: boolean): MethodStatus["status"] => (production ? "production" : available ? "test_only" : "off")

export function customerAuthStatus(env: Env = process.env): Record<ShopperMethod, MethodStatus> {
  const emailReal = emailConfigured(env)
  const email = emailReal || isLocalDevelopment(env)
  const apple = !!env.CUSTOMER_APPLE_SERVICES_ID && list(env.APPLE_AUDIENCES).includes(env.CUSTOMER_APPLE_SERVICES_ID)
  const google = !!env.CUSTOMER_GOOGLE_CLIENT_ID && !!env.CUSTOMER_GOOGLE_CLIENT_SECRET && list(env.GOOGLE_AUDIENCES).includes(env.CUSTOMER_GOOGLE_CLIENT_ID)
  const phone = !!env.FIREBASE_PROJECT_ID && env.CUSTOMER_PHONE_SIGNIN === "1"
  // Real SMS is a project-level fact (Blaze plan, real-device test done), shared with merchant phone verification.
  const phoneReal = phone && env.SEDRA_PHONE_PRODUCTION === "1"
  return {
    email: { available: email, production: emailReal, status: status(email, emailReal), proves: "email" },
    apple: { available: apple, production: apple, status: status(apple, apple), proves: "email" },
    google: { available: google, production: google, status: status(google, google), proves: "email" },
    phone: { available: phone, production: phoneReal, status: status(phone, phoneReal), proves: "phone" },
  }
}

/** Methods a real shopper can use now (checkout's "is a sign-in method live" question). */
export function productionSignInMethods(env: Env = process.env): Record<ShopperMethod, boolean> {
  const s = customerAuthStatus(env)
  return { email: s.email.production, apple: s.apple.production, google: s.google.production, phone: s.phone.production }
}
