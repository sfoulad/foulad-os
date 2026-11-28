import { z } from "zod"
import { appRoute } from "../../_route"
import { FouladError } from "../../../../../lib/foulad/errors"
import { resolveTenant } from "../../../../../lib/foulad/pipeline"
import { registerDevice } from "../../../../../lib/foulad/devices"
import { audit } from "../../../../../lib/foulad/admin-audit"
import { limitOf, nextOffsetCursor, offsetFrom, sortOf } from "../../../../../lib/foulad/paging"
import { DEVICE_MODULE } from "../../../../../modules/device"

/** GET /sedra/app/admin/devices?tenant=&status=active|maintenance|disabled&limit=&cursor=&sort=code|last_seen_at|created_at */
export const GET = appRoute({ superAdmin: true }, async (req) => {
  const q = req.query as Record<string, string | undefined>
  const limit = limitOf(q), offset = offsetFrom(q)
  const filters: any = {}
  if (q.status) filters.status = String(q.status).slice(0, 20)
  if (q.tenant) {
    const t = await resolveTenant(req.scope, q.tenant)
    if (!t) throw new FouladError("not_found", "Business not found")
    filters.tenant_id = t.id
  }
  const [rows, count] = await (req.scope as any).resolve(DEVICE_MODULE).listAndCountDevices(filters, { take: limit, skip: offset, order: sortOf(q, ["code", "last_seen_at", "created_at"], "code") })
  return {
    devices: rows.map((d: any) => ({ id: d.id, tenant_id: d.tenant_id, code: d.code, name: d.name, kind: d.kind, status: d.status, last_seen_at: d.last_seen_at, key_prefix: d.key_prefix, created_at: d.created_at })),
    count,
    next_cursor: nextOffsetCursor(offset, rows.length, count),
  }
})

/** POST /sedra/app/admin/devices { tenant, code, name, city? } — register a machine. The device secret is returned once. */
export const POST = appRoute(
  { superAdmin: true, limit: 10, body: z.object({ tenant: z.string(), code: z.string().regex(/^[A-Z0-9-]{3,32}$/), name: z.string().min(1).max(80), city: z.string().max(80).optional() }).strict() },
  async (req, b, ctx) => {
    const t = await resolveTenant(req.scope, b.tenant)
    if (!t) throw new FouladError("not_found", "Business not found")
    const existing = await (req.scope as any).resolve(DEVICE_MODULE).listDevices({ code: b.code }, { take: 1 })
    if (existing.length) throw new FouladError("conflict", "Device code already in use")
    const r: any = await registerDevice(req.scope, t.id, { code: b.code, name: b.name, city: b.city })
    await audit(req.scope, ctx!.actor, t.id, "admin.devices.register", "sensitive", { code: b.code, name: b.name }, { device_id: r.device?.id ?? r.id })
    return r
  }
)
