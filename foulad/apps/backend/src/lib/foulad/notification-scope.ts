import { TENANT_MODULE } from "../../modules/tenant"
import type { Actor } from "./authz"

/**
 * Tenant isolation for notifications (P0, 2026-12-05). One place decides who may RECEIVE a notification and who may
 * SEE it afterwards; every sender (push.ts notifyUsers) and every inbox read (list, counts, summary, mark, archive)
 * goes through it. docs/security-standards.md "Tenant authorization".
 *
 * - A business's notification goes only to people holding an active membership in that business. Platform
 *   administrators are NOT recipients of merchant business events because of their platform role.
 * - Platform notifications (PLATFORM_AUDIENCE_TYPES) go to platform administrators only, and are visible to them only
 *   outside Merchant View.
 * - Account-level notifications (no business) belong to the person.
 * - Visibility is evaluated on every read against the CURRENT memberships (loaded per request), so a revoked
 *   membership hides that business's notifications at once, including ones delivered earlier.
 */
type C = any

/** Notifications addressed to the platform team (may name a business), never to its merchants. */
export const PLATFORM_AUDIENCE_TYPES = ["verification_review", "application", "platform_alert", "qa_monitoring"] as const
/** About the person themself (their sign-in, phone): always theirs, whatever business they were in. */
export const PERSONAL_TYPES = ["account_security"] as const

const isPlatformType = (t: string) => (PLATFORM_AUDIENCE_TYPES as readonly string[]).includes(t)
const isPersonalType = (t: string) => (PERSONAL_TYPES as readonly string[]).includes(t)

/**
 * The recipients among `userIds` who may receive a notification of `type` about `tenantId`. Fails closed: when the
 * membership lookup fails, nobody receives a business notification.
 */
export async function authorizedRecipients(c: C, tenantId: string | null | undefined, userIds: string[], type: string): Promise<string[]> {
  const ids = [...new Set(userIds)].filter(Boolean)
  if (!ids.length) return []
  const tenants = c.resolve(TENANT_MODULE)
  if (isPlatformType(type)) {
    const admins = await tenants.listPlatformAdmins({ user_id: ids }, { take: ids.length })
    const set = new Set<string>(admins.map((a: any) => a.user_id))
    return ids.filter((id) => set.has(id))
  }
  if (!tenantId || isPersonalType(type)) return ids
  const members = await tenants.listTenantMembers({ tenant_id: tenantId, actor_type: "user", actor_id: ids }, { take: ids.length * 2 })
  const set = new Set<string>(members.map((m: any) => m.actor_id))
  return ids.filter((id) => set.has(id))
}

/** The businesses whose notifications this actor may see now: current memberships only (vendor seats included). */
export function visibleTenantIds(actor: Actor): string[] {
  return Object.keys(actor.memberships ?? {})
}

/**
 * SQL predicate (no alias; columns tenant_id and type of foulad_app_notification) for the rows this actor may see,
 * with its bindings. Always combined with `user_id = <the caller>`.
 */
export function inboxVisibilitySql(actor: Actor): { sql: string; bindings: any[] } {
  const ids = visibleTenantIds(actor)
  const parts = ["tenant_id is null", `type in (${PERSONAL_TYPES.map(() => "?").join(", ")})`]
  const bindings: any[] = [...PERSONAL_TYPES]
  if (ids.length) (parts.push(`tenant_id in (${ids.map(() => "?").join(", ")})`), bindings.push(...ids))
  if (actor.platformAdmin) (parts.push(`type in (${PLATFORM_AUDIENCE_TYPES.map(() => "?").join(", ")})`), bindings.push(...PLATFORM_AUDIENCE_TYPES))
  return { sql: `(${parts.join(" or ")})`, bindings }
}

/** The same rule as a module-service filter (for listAppNotifications / listAndCountAppNotifications). */
export function inboxVisibilityFilter(actor: Actor): Record<string, any> {
  const ids = visibleTenantIds(actor)
  const or: any[] = [{ tenant_id: null }, { type: [...PERSONAL_TYPES] }]
  if (ids.length) or.push({ tenant_id: ids })
  if (actor.platformAdmin) or.push({ type: [...PLATFORM_AUDIENCE_TYPES] })
  return { $or: or }
}

/** Whether `tenantId` (a business id, "account" or null) is one this actor may read notifications of. */
export function mayReadTenantInbox(actor: Actor, tenantId: string | null | undefined): boolean {
  if (tenantId === undefined || tenantId === null || tenantId === "account") return true
  return visibleTenantIds(actor).includes(tenantId)
}
