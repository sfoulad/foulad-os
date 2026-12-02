import { featureEnabled } from "./feature-flags"
export type Role = "viewer" | "operator" | "manager" | "owner"
export const ROLE_RANK: Record<Role, number> = { viewer: 1, operator: 2, manager: 3, owner: 4 }

/** Every scope an API client can be granted. Capabilities each require one. */
export const ALL_SCOPES = [
  "platform:read",
  // People-only (2026-12-01, D7): app telemetry and similar records written by the signed-in person. Never offered to
  // or granted to API clients or AI connections (PEOPLE_ONLY_SCOPES).
  "platform:write",
  "catalog:read",
  "catalog:write",
  "inventory:read",
  "inventory:write",
  "orders:read",
  "orders:write",
  "customers:read",
  "promotions:read",
  "promotions:write",
  "reports:read",
  "storefront:read",
  "storefront:write",
  "payments:sensitive",
  "operations:read",
  "bookings:read",
  "bookings:write",
  // AI Business Partner: shared business memory, objectives, decisions and continuity (docs/ai-business-partner.md).
  "memory:read",
  "memory:write",
] as const
export type Scope = (typeof ALL_SCOPES)[number]

export const READ_ONLY_SCOPES: Scope[] = ALL_SCOPES.filter((s) => s.endsWith(":read")) as Scope[]

/** Scopes of functionality behind a release flag (feature-flags.ts): not offered or granted while it is off. */
export const WORKSPACE_SCOPES: readonly Scope[] = ["memory:read", "memory:write"]
/** Scopes only people hold (app sessions carry every scope); never offered or granted to credentials. */
export const PEOPLE_ONLY_SCOPES: readonly Scope[] = ["platform:write"]
/** Scopes a credential may be granted: every scope except the people-only ones. */
export const GRANTABLE_SCOPES: Scope[] = ALL_SCOPES.filter((s) => !PEOPLE_ONLY_SCOPES.includes(s))
/** The given scopes minus people-only ones and those whose feature is off (SEDRA_BUSINESS_WORKSPACE unset = memory scopes are not offered). */
export function offeredScopes(scopes: readonly Scope[], env: NodeJS.ProcessEnv = process.env): Scope[] {
  const s = scopes.filter((x) => !PEOPLE_ONLY_SCOPES.includes(x))
  return featureEnabled("business_workspace", env) ? s : s.filter((x) => !WORKSPACE_SCOPES.includes(x))
}

export type Actor = {
  /** "system": Core's own Living Workforce specialist actors (lib/foulad/workforce/actor.ts), server-side only. */
  type: "api_client" | "user" | "device" | "system"
  id: string
  name?: string
  scopes: Scope[] | "*"
  platformAdmin: boolean
  /** tenant_id -> role */
  memberships: Record<string, Role>
  /** tenant_id -> vendor_id for marketplace vendor seats (restricts access to that vendor's data) */
  vendorScopes?: Record<string, string>
  /** "merchant" when the app asked for Merchant View: platform powers are dropped and only memberships count. */
  context?: "merchant"
  /** Signed in with the QA secret (qa-auth.ts): always confined to test businesses, tagged in the audit log. */
  qaSession?: boolean
  /** The app session id of a QA session: credentials issued in it are tagged, so the same session may revoke them. */
  qaSessionId?: string
  /** Developer sign-in (simulator/CI path; never unrestricted in production): QA tooling, so test-business approvals stay visible (qa-visibility.ts). */
  devSession?: boolean
  /** Confined to test businesses (QA sessions, developer sessions on production); kept across approvals. */
  testConfined?: boolean
  /** API credentials: a test credential (qa-scope.ts), usable on permanent QA businesses only. */
  qaCredential?: boolean
  /** API credentials: businesses where a test credential holds a seat but must be refused (403 qa_credential_scope). */
  qaBlockedTenants?: string[]
}

/**
 * Merchant View (X-Sedra-Context: merchant, or ?context=merchant): the same person, evaluated only by their
 * memberships. A platform admin keeps no platform powers in this context.
 */
export function withRequestContext(actor: Actor, headers: Record<string, any> = {}, query: Record<string, any> = {}): Actor {
  const v = String(headers["x-sedra-context"] ?? query?.context ?? "").toLowerCase()
  if (v !== "merchant" || actor.type !== "user") return actor
  return { ...actor, platformAdmin: false, context: "merchant" }
}

export function vendorScopeIn(actor: Actor, tenantId: string): string | null {
  if (actor.platformAdmin) return null
  return actor.vendorScopes?.[tenantId] ?? null
}

export function hasScope(actor: Actor, scope: Scope) {
  return actor.scopes === "*" || actor.scopes.includes(scope)
}

export function roleIn(actor: Actor, tenantId: string): Role | null {
  if (actor.platformAdmin) return "owner"
  return actor.memberships[tenantId] ?? null
}

export function hasRole(actor: Actor, tenantId: string, min: Role) {
  const r = roleIn(actor, tenantId)
  return !!r && ROLE_RANK[r] >= ROLE_RANK[min]
}
