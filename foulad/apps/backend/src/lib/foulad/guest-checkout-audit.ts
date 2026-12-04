import { TENANT_MODULE } from "../../modules/tenant"
import { isTestBusiness } from "./test-business"
import { customerAuthV2Mode } from "./customer-auth-v2"

/**
 * Guest checkout audit (owner G1, 2026-12-03): before customer authentication v2 is switched on for every business, the
 * platform admin confirms the businesses that EXPLICITLY allow guest checkout (settings.checkout.guest_checkout = true).
 * Under v2 those keep guest checkout; every other business requires sign-in. Read-only. QA and test businesses
 * (handle "qa-" or settings.test_business) are left out. Businesses with no choice follow the platform default and are
 * counted, not listed.
 */
const MAX_ROWS = 10000

export async function guestCheckoutAudit(container: any, now: Date = new Date()) {
  const rows: any[] = await container.resolve(TENANT_MODULE).listTenants({}, { take: MAX_ROWS + 1, select: ["id", "handle", "name", "status", "settings"] })
  // More businesses than one read covers: say so instead of reporting a partial list as complete.
  const truncated = rows.length > MAX_ROWS
  if (truncated) rows.length = MAX_ROWS
  const production = rows.filter((t) => !isTestBusiness(t))
  const explicit = (t: any) => {
    const s = typeof t.settings === "string" ? (() => { try { return JSON.parse(t.settings) } catch { return null } })() : t.settings
    return s?.checkout?.guest_checkout
  }
  const businesses = production
    .filter((t) => explicit(t) === true)
    .map((t) => ({ id: t.id, handle: t.handle, name: t.name, status: t.status }))
    .sort((a, b) => String(a.handle).localeCompare(String(b.handle)))
  return {
    generated_at: now.toISOString(),
    truncated,
    customer_auth_v2: customerAuthV2Mode(),
    /** Production businesses checked (QA and test businesses excluded). */
    checked: production.length,
    count: businesses.length,
    /** Production businesses that explicitly allow guest checkout: under v2 they keep it. */
    businesses,
    /** Production businesses that explicitly require sign-in, and those that made no choice (platform default). */
    sign_in_required_explicitly: production.filter((t) => explicit(t) === false).length,
    platform_default: production.filter((t) => typeof explicit(t) !== "boolean").length,
  }
}
