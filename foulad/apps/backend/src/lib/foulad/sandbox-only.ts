import { TENANT_MODULE } from "../../modules/tenant"
import { FouladError } from "./errors"
import { isTestBusiness } from "./test-business"

/**
 * S4: test businesses are sandbox-only, permanently: they never take real money, even once live processing is
 * authorized. Every check fails closed: a business that cannot be read is never treated as a real one. A missing
 * business is not_found; a transient lookup failure is a retryable 503 (tenant_unavailable), not the test-business
 * refusal, so a real business is told to retry instead of being called a test business.
 */
type C = any

export async function businessKind(c: C, tenantId: string): Promise<"test" | "real"> {
  let t: any
  try {
    t = await c.resolve(TENANT_MODULE).retrieveTenant(tenantId)
  } catch (e: any) {
    if (e?.type === "not_found" || /not.?found/i.test(String(e?.message ?? ""))) t = null
    else throw new FouladError("unavailable", "The business could not be checked right now. Try again shortly.", { reason: "tenant_unavailable", retryable: true })
  }
  if (!t) throw new FouladError("not_found", "Business not found", { reason: "tenant_not_found" })
  return isTestBusiness(t) ? "test" : "real"
}

/** Refuses a non-sandbox payment account or session for a test business. */
export async function assertNotTestLive(c: C, tenantId: string, mode: string) {
  if (mode === "sandbox") return
  if ((await businessKind(c, tenantId)) === "test") throw new FouladError("forbidden", "Test businesses can only use sandbox payment accounts", { reason: "test_business_sandbox_only" })
}

/** Payment providers a test business may start sessions with: sandbox gateways and offline/manual (no money moves through Sedra). */
export const testBusinessMayUseProvider = (providerId: string) => /sandbox/.test(providerId) || providerId === "pp_offline_sedra" || providerId === "pp_system_default"

/**
 * S4 at checkout: a cart of (or listing products of) a test business may not start a payment session with a live
 * gateway. Real businesses are not affected.
 */
export async function assertPaymentProviderAllowed(c: C, tenantIds: string[], providerId: string) {
  if (testBusinessMayUseProvider(providerId)) return
  for (const t of tenantIds) if ((await businessKind(c, t)) === "test") throw new FouladError("forbidden", "Test businesses can only take sandbox payments", { reason: "test_business_sandbox_only" })
}
