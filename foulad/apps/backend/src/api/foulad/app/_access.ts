import { Modules } from "@medusajs/framework/utils"
import { APP_ACCESS_MODULE } from "../../../modules/app-access"
import { TENANT_MODULE } from "../../../modules/tenant"
import { MARKETPLACE_MODULE } from "../../../modules/marketplace"
import { AGENT_GOVERNANCE_MODULE } from "../../../modules/agent-governance"
import type { Actor } from "../../../lib/foulad/authz"
import { isTestBusiness } from "../../../lib/foulad/test-business"

/** What the app should show for this person: super admin, merchant/vendor seats, or the waiting-list flow. */
export async function describeAccess(container: any, actor: Actor) {
  const users = container.resolve(Modules.USER)
  const tenants = container.resolve(TENANT_MODULE)
  const mk = container.resolve(MARKETPLACE_MODULE)
  const access = container.resolve(APP_ACCESS_MODULE)
  const gov = container.resolve(AGENT_GOVERNANCE_MODULE)
  const [u] = await users.listUsers({ id: actor.id }, { take: 1 })
  const tenantIds = actor.platformAdmin ? undefined : Object.keys(actor.memberships)
  const rows = tenantIds && !tenantIds.length ? [] : await tenants.listTenants(tenantIds ? { id: tenantIds } : {}, { take: 200, order: { name: "ASC" } })
  const vendorIds = Object.values(actor.vendorScopes ?? {})
  const vendors = vendorIds.length ? await mk.listVendors({ id: vendorIds }) : []
  const businesses = rows.map((t: any) => {
    const vid = actor.platformAdmin ? null : actor.vendorScopes?.[t.id] ?? null
    const v = vendors.find((x: any) => x.id === vid)
    return {
      tenant_id: t.id, handle: t.handle, name: t.name, mode: t.mode, status: t.status, is_test_business: isTestBusiness(t), currency_code: t.default_currency_code,
      role: actor.platformAdmin ? "owner" : actor.memberships[t.id],
      vendor: v ? { id: v.id, name: v.name, name_ar: v.name_ar, status: v.status } : null,
      primary_color: t.theme?.colors?.primary ?? null,
    }
  })
  const [app] = await access.listVendorApplications({ applicant_user_id: actor.id }, { take: 1, order: { created_at: "DESC" } })
  const pendingFilter: any = actor.platformAdmin ? { status: "pending" } : { status: "pending", tenant_id: Object.keys(actor.memberships) }
  const [, pending] = actor.platformAdmin || Object.keys(actor.memberships).length ? await gov.listAndCountApprovalRequests(pendingFilter, { take: 1 }) : [[], 0]
  const [, applicationsPending] = actor.platformAdmin ? await access.listAndCountVendorApplications({ status: "pending" }, { take: 1 }) : [[], 0]
  const status = actor.platformAdmin || businesses.length ? "active" : app?.status === "pending" ? "application_pending" : app?.status === "rejected" ? "application_rejected" : "no_access"
  return {
    user: { id: actor.id, name: [u?.first_name, u?.last_name].filter(Boolean).join(" ") || null, email: /@users\.(sedra|foulad-os)\.invalid$/.test(u?.email ?? "") ? null : u?.email ?? null },
    status,
    is_super_admin: actor.platformAdmin,
    experience: actor.platformAdmin ? "super_admin" : businesses.length ? "merchant" : "applicant",
    businesses,
    application: app ? { id: app.id, kind: app.kind, business_name: app.business_name, status: app.status, created_at: app.created_at, decision_note: app.decision_note } : null,
    pending_approvals: pending,
    pending_applications: actor.platformAdmin ? applicationsPending : undefined,
  }
}
