import { z } from "zod"
import { route } from "../../_lib"
import * as A from "../../../../../lib/foulad/account-center"
import * as Auth from "../../../../../lib/foulad/customer-auth"
import { FouladError } from "../../../../../lib/foulad/errors"
void z; void A; void Auth; void FouladError

/**
 * GET /sedra/customer/auth/providers — sign-in methods available for shoppers (booleans, unchanged).
 * Additive: `operational` — the methods enabled for production shoppers (Core's authoritative availability; phone
 * only when phone verification is production-ready, not test numbers). Checkout policy uses `operational`.
 */
export const GET = route({ auth: false }, async () => ({ ...Auth.customerProviders(), operational: Auth.customerOperationalMethods() }))
