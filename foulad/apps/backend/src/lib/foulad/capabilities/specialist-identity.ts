import { z } from "zod"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { defineCapability } from "../registry"
import { FouladError } from "../errors"
import { audit } from "../admin-audit"
import { BUSINESS_MEMORY_MODULE } from "../../../modules/business-memory"
import { PERSONALISATION, SPECIALIST_DEFAULTS, SPECIALIST_KEYS, UNSAFE_NAME, identityOf, officeSettingsOf, type OfficeSettings } from "../specialist-identity"

/**
 * Specialist identity and name personalisation (Build 13, decision D14): the same capabilities as the Living Office
 * (PR #45, contracts §5.7) without its activation gate, AI or entitlement checks. Not AI, no credits, every plan.
 * Stored in the workspace settings `office` JSON; every write increments `revision` and is audited with the old and
 * new names.
 */
const P = PERSONALISATION
const Specialist = z.enum(SPECIALIST_KEYS)
const Palette = z.object({
  skin: z.number().int().min(P.skin.min).max(P.skin.max).optional(), hair: z.number().int().min(P.hair.min).max(P.hair.max).optional(),
  shirt: z.number().int().min(P.shirt.min).max(P.shirt.max).optional(), hair_style: z.enum(P.hair_style).optional(), accessory: z.enum(P.accessory).optional(),
}).strict()
// 1-24 characters after trimming, any script, no control or invisible formatting characters.
export const DisplayName = z.string().trim().min(P.display_name.min).max(P.display_name.max).refine((v) => !UNSAFE_NAME.test(v), "no control characters")
const Lang = z.enum(["en", "ar"]).default("en")
const BASE = { tenantScoped: true as const, scope: "platform:read" as const }

const revisionOf = (o: OfficeSettings) => (Number.isInteger(o.revision) ? (o.revision as number) : 0)

function view(tenantId: string, office: OfficeSettings, lang: "en" | "ar") {
  return {
    // PR #45 fields, unchanged.
    specialists: office.specialists ?? {}, seasonal_decorations: office.seasonal_decorations ?? false, options: PERSONALISATION, keys: SPECIALIST_KEYS,
    // Build 13 additions.
    identities: SPECIALIST_DEFAULTS.map((d) => identityOf(tenantId, d, office, lang)),
    revision: revisionOf(office),
  }
}

defineCapability({
  name: "office.personalisation.get",
  title: "Specialist names and looks",
  description: "The business's six specialists: permanent key, stable id, role label, default personal name, the merchant's display name if set, the resolved name, look and whether it was customised; plus the revision to pass when changing them.",
  ...BASE,
  action: "read",
  minRole: "viewer",
  input: z.object({ lang: Lang.optional() }).strict(),
  handler: async (ctx, i) => {
    const { office } = await officeSettingsOf(ctx.container, ctx.tenantId!)
    return view(ctx.tenantId!, office, i.lang ?? "en")
  },
})

defineCapability({
  name: "office.personalisation.set",
  title: "Rename specialists and change their looks",
  description: "A manager or owner renames specialists (1-24 characters) or changes their looks (fixed lists), or switches seasonal decorations. display_name: null restores the default name; a specialist set to null restores all its defaults. Pass if_revision from the last read; a stale revision is refused. only_if_default: true applies each name only where none is customised in Core (one-time migration of names stored in the app; skipped keys are listed). Renaming never changes keys, roles, skills, permissions or history.",
  ...BASE,
  action: "write",
  minRole: "manager",
  humanOnly: true,
  input: z.object({
    if_revision: z.number().int().min(0).optional(),
    /** One-time migration of names the app stored locally: apply each only where Core has no customised name. */
    only_if_default: z.boolean().optional(),
    specialists: z.partialRecord(Specialist, z.object({ display_name: DisplayName.nullable().optional(), palette: Palette.nullable().optional() }).strict().nullable()).optional(),
    seasonal_decorations: z.boolean().optional(),
    lang: Lang.optional(),
  }).strict().refine((i) => !i.only_if_default || Object.values(i.specialists ?? {}).every((v) => v && v.display_name !== null && v.palette !== null), { message: "only_if_default applies names and looks; restores (null) are not allowed" }),
  handler: async (ctx, i) => {
    const tenantId = ctx.tenantId!
    const { row, office: cur } = await officeSettingsOf(ctx.container, tenantId)
    const rev = revisionOf(cur)
    if (i.if_revision !== undefined && i.if_revision !== rev) throw new FouladError("conflict", "The specialists were changed since you read them. Read them again and reapply your change.", { reason: "revision_mismatch", current_revision: rev })

    const next: OfficeSettings = { ...cur, specialists: { ...(cur.specialists ?? {}) }, seasonal_decorations: cur.seasonal_decorations ?? false }
    const changes: Array<{ key: string; display_name: { old: string | null; new: string | null }; palette_changed: boolean }> = []
    const applied: string[] = []
    const skipped: Array<{ key: string; reason: "core_customised" }> = []
    for (const [k, v] of Object.entries(i.specialists ?? {})) {
      const prev = next.specialists![k] ?? {}
      // Migration: a name already customised in Core wins over the app's locally stored one.
      if (i.only_if_default && prev.display_name) { skipped.push({ key: k, reason: "core_customised" }); continue }
      applied.push(k)
      let after: any
      if (v === null) after = {}
      else {
        after = { ...prev, ...(v.display_name !== undefined ? { display_name: v.display_name } : {}), ...(v.palette !== undefined ? { palette: v.palette } : {}) }
        for (const f of ["display_name", "palette"]) if (after[f] === null) delete after[f]
      }
      if (Object.keys(after).length) next.specialists![k] = after
      else delete next.specialists![k]
      changes.push({ key: k, display_name: { old: prev.display_name ?? null, new: after.display_name ?? null }, palette_changed: JSON.stringify(prev.palette ?? null) !== JSON.stringify(after.palette ?? null) })
    }
    if (i.seasonal_decorations !== undefined) next.seasonal_decorations = i.seasonal_decorations
    // Nothing to change (e.g. a migration where every name was already customised): no write, revision unchanged.
    if (!applied.length && i.seasonal_decorations === undefined) {
      await audit(ctx.container, ctx.actor, tenantId, "office.personalisation.changed", "write", { channel: ctx.channel, request_id: ctx.requestId, source: i.only_if_default ? "app_migration" : "merchant" }, { revision: rev, changes: [], skipped })
      return { ...view(tenantId, cur, i.lang ?? "en"), applied, skipped }
    }
    next.revision = rev + 1

    // Atomic compare-and-set on the stored revision: two concurrent writers can never both succeed.
    if (row) {
      const pg = ctx.container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
      const res = await pg.raw(
        `update "foulad_business_workspace_settings" set office = ?::jsonb, updated_by = ?, updated_at = now() where id = ? and tenant_id = ? and deleted_at is null and coalesce((office->>'revision')::int, 0) = ? returning id`,
        [JSON.stringify(next), ctx.actor.id, row.id, tenantId, rev]
      )
      if (!res?.rows?.length) throw new FouladError("conflict", "The specialists were changed since you read them. Read them again and reapply your change.", { reason: "revision_mismatch" })
    } else {
      try {
        await ctx.container.resolve(BUSINESS_MEMORY_MODULE).createWorkspaceSettings({ tenant_id: tenantId, office: next, updated_by: ctx.actor.id })
      } catch (e: any) {
        if (e?.code === "23505" || /unique|duplicate/i.test(String(e?.message))) throw new FouladError("conflict", "The specialists were changed since you read them. Read them again and reapply your change.", { reason: "revision_mismatch" })
        throw e
      }
    }

    // Merchant activity history: who changed which names, old -> new, and through which channel (no secrets).
    await audit(ctx.container, ctx.actor, tenantId, "office.personalisation.changed", "write", { channel: ctx.channel, request_id: ctx.requestId, source: i.only_if_default ? "app_migration" : "merchant" },
      { revision: next.revision, changes, ...(i.seasonal_decorations !== undefined ? { seasonal_decorations: i.seasonal_decorations } : {}) })
    return { ...view(tenantId, next, i.lang ?? "en"), applied, skipped }
  },
})
