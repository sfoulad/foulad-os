import { z } from "zod"
import { FouladError } from "./errors"
import { SPECIALIST_KEYS } from "./office"
import { senderFrom, targetOf } from "./notification-meta"
import { officeSettingsOf } from "./specialist-identity"
import { APP_ACCESS_MODULE } from "../../modules/app-access"

/**
 * The signed-in person's notification inbox (docs/notifications.md). Every query is filtered by the caller's own
 * user_id first: ids or filters naming another person's notifications match nothing.
 */

type C = { resolve: (k: string) => any }

/** Group filters: tenant_id ("account" or null = account-level), specialist ("general" = Sedra's own), before. */
const FilterFields = {
  tenant_id: z.string().min(1).max(100).nullable().optional(),
  specialist: z.enum([...SPECIALIST_KEYS, "general"] as [string, ...string[]]).optional(),
  before: z.iso.datetime({ offset: true }).optional(),
}

export const MarkBody = z
  .object({ ids: z.array(z.string().min(1).max(100)).max(200).optional(), all: z.boolean().optional(), ...FilterFields })
  .strict()
  .refine((b) => b.all || b.ids?.length || b.tenant_id !== undefined || b.specialist || b.before, { message: "ids, all or a filter (tenant_id, specialist, before) is required" })

function groupFilters(base: Record<string, any>, f: { tenant_id?: string | null; specialist?: string; before?: string }) {
  const out = { ...base }
  if (f.tenant_id !== undefined) out.tenant_id = f.tenant_id === null || f.tenant_id === "account" ? null : f.tenant_id
  if (f.specialist) out.specialist = f.specialist === "general" ? null : f.specialist
  if (f.before) out.created_at = { $lt: new Date(f.before) }
  return out
}

/** Marks the caller's notifications read or unread by ids and/or filters (intersection). Returns the count changed. */
export async function markNotifications(c: C, userId: string, b: z.infer<typeof MarkBody>, read: boolean) {
  if (!userId) throw new FouladError("unauthenticated", "Sign in required")
  const access = c.resolve(APP_ACCESS_MODULE)
  // user_id is set last so nothing in the body can widen it.
  const filters: any = { ...groupFilters({}, b), read_at: read ? null : { $ne: null }, user_id: userId }
  if (b.ids?.length) filters.id = b.ids
  let changed = 0
  const at = read ? new Date() : null
  // Batches of 1000 until nothing matches (the filter excludes rows already changed).
  for (let i = 0; i < 50; i++) {
    const rows = await access.listAppNotifications(filters, { take: 1000, select: ["id"] })
    if (!rows.length) break
    await access.updateAppNotifications(rows.map((n: any) => ({ id: n.id, read_at: at })))
    changed += rows.length
    if (rows.length < 1000) break
  }
  return changed
}

const ListQuery = z.object({
  unread: z.string().optional(),
  requires_action: z.string().optional(),
  ...FilterFields,
  tenant_id: z.string().min(1).max(100).optional(),
}).passthrough()

/** List filters for GET /notifications (unread, requires_action, tenant_id, specialist), always the caller's own. */
export function listFilters(userId: string, q: Record<string, any>) {
  const p = ListQuery.safeParse(q ?? {})
  if (!p.success) throw new FouladError("invalid_input", "Invalid request", z.treeifyError(p.error))
  const f: any = groupFilters({}, { tenant_id: p.data.tenant_id, specialist: p.data.specialist })
  if (p.data.unread === "1") f.read_at = null
  if (p.data.requires_action === "1") { f.requires_action = true; f.action_resolved_at = null }
  f.user_id = userId
  return f
}

/** One inbox item as the app sees it. Older rows (before CORE-105) get sender and target computed on read. */
export async function inboxItems(c: C, rows: any[]) {
  const offices = new Map<string, Promise<any>>()
  const officeOf = (t: string) => {
    if (!offices.has(t)) offices.set(t, officeSettingsOf(c, t).then((r) => r.office, () => ({})))
    return offices.get(t)!
  }
  return Promise.all(rows.map(async (n: any) => {
    const raw = (n.data ?? {}) as Record<string, any>
    const { display_name: _flat, ...rest } = raw
    const specialist = n.specialist ?? (typeof raw.specialist === "string" ? raw.specialist : null)
    const data: Record<string, any> = { ...rest }
    if (!data.sender) data.sender = senderFrom(specialist, n.tenant_id, n.tenant_id && specialist ? await officeOf(n.tenant_id) : undefined)
    if (!data.target) data.target = targetOf({ type: n.type, ...raw })
    return {
      id: n.id, type: n.type, title: n.title, body: n.body, data, tenant_id: n.tenant_id ?? null, created_at: n.created_at, read_at: n.read_at,
      specialist: specialist ?? null,
      severity: n.severity ?? "info",
      requires_action: !!n.requires_action && !n.action_resolved_at,
      action_resolved_at: n.action_resolved_at ?? null,
      target: data.target,
    }
  }))
}

/**
 * Unread and requires_action counts per group (specialist or tenant) for the caller only. One grouped query over the
 * caller's unread or action-required rows (index user_id, read_at).
 */
export async function inboxSummary(c: C, userId: string, groupBy: "specialist" | "tenant") {
  if (!userId) throw new FouladError("unauthenticated", "Sign in required")
  const { ContainerRegistrationKeys } = require("@medusajs/framework/utils")
  const col = groupBy === "specialist" ? `coalesce(specialist, data->>'specialist')` : `tenant_id`
  const { rows } = await c.resolve(ContainerRegistrationKeys.PG_CONNECTION).raw(
    `select ${col} as grp,
            count(*) filter (where read_at is null)::int as unread,
            count(*) filter (where requires_action and action_resolved_at is null)::int as requires_action
       from foulad_app_notification
      where deleted_at is null and user_id = ? and (read_at is null or (requires_action and action_resolved_at is null))
      group by 1`,
    [userId]
  )
  const groups = (rows as any[])
    .map((r) => ({
      key: groupBy === "specialist" ? (r.grp && (SPECIALIST_KEYS as string[]).includes(r.grp) ? r.grp : "general") : r.grp ?? "account",
      ...(groupBy === "tenant" ? { tenant_id: r.grp ?? null } : {}),
      unread: Number(r.unread), requires_action: Number(r.requires_action),
    }))
  // Merge rows that map to the same key (e.g. an unknown specialist folded into "general").
  const merged = new Map<string, any>()
  for (const g of groups) {
    const m = merged.get(g.key)
    if (m) { m.unread += g.unread; m.requires_action += g.requires_action } else merged.set(g.key, { ...g })
  }
  const list = [...merged.values()].sort((a, b) => b.requires_action - a.requires_action || b.unread - a.unread || String(a.key).localeCompare(String(b.key)))
  return {
    group_by: groupBy,
    groups: list,
    totals: { unread: list.reduce((s, g) => s + g.unread, 0), requires_action: list.reduce((s, g) => s + g.requires_action, 0) },
  }
}
