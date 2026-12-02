import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { FouladError } from "./errors"

/**
 * Customer authentication v2 release flag (D15, ADR 0019). Default OFF: with the flag unset, customer authentication
 * and checkout behave exactly as before (ADR 0016: guest checkout allowed unless a business opts out, email code,
 * email and password, Apple, Google and phone for shoppers).
 *
 * SEDRA_CUSTOMER_AUTH_V2=1 switches the platform to the owner's customer authentication policy of 2026-12-02. The
 * owner sets it only after the sign-in methods are configured (a method must be live, otherwise checkout is refused,
 * never opened to guests):
 * - every storefront and marketplace checkout needs an authenticated customer (a business's guest_checkout setting
 *   is ignored and cannot be turned on);
 * - the only customer sign-in methods are mobile number with a code, Apple and Google;
 * - customer email codes, customer email and password sign-in and registration are closed, in the API as well as in
 *   the storefront.
 * Merchant, vendor and platform-admin authentication are never affected (separate routes, ADR 0010): the same
 * emailpass provider and the same email-code store keep serving them.
 */
export const CUSTOMER_AUTH_V2_ENV = "SEDRA_CUSTOMER_AUTH_V2"

type Env = Record<string, string | undefined>

/** True only for the exact value "1" (like every other Sedra release switch). */
export const customerAuthV2 = (env: Env = process.env): boolean => env[CUSTOMER_AUTH_V2_ENV] === "1"

/** Shown with the refusal of a retired customer sign-in method (also mirrored in REASON_USER_MESSAGE). */
export const RETIRED_METHOD_REASON = "customer_sign_in_method_retired"

/** Throws when v2 is on: customer email codes are retired (merchant email codes use their own routes). */
export function assertCustomerEmailSignInOpen(env: Env = process.env) {
  if (customerAuthV2(env)) throw new FouladError("forbidden", "Email sign-in is not available for customers. Sign in with your mobile number, Apple or Google.", { reason: RETIRED_METHOD_REASON, method: "email" })
}

/**
 * Express middleware for the stock Medusa customer password routes (POST /auth/customer/emailpass and its register,
 * reset-password, update and callback siblings) and customer self-registration (POST /store/customers). Closed when v2
 * is on. The route's actor type is "customer": /auth/user/emailpass (merchant and platform staff) is never matched.
 */
export function customerPasswordRoutesClosed(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  if (!customerAuthV2()) return next()
  const e = new FouladError("forbidden", "Email and password sign-in is not available for customers. Sign in with your mobile number, Apple or Google.", { reason: RETIRED_METHOD_REASON, method: "password" }).toJSON()
  return res.status(403).json({ ok: false, status: "error", type: "not_allowed", code: "customer_sign_in_method_retired", message: e.message, error: e })
}
