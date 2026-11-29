import { z } from "zod"
import { appRoute } from "../../../../_route"
import { tenantFor } from "../../../../../../../lib/foulad/tenant-access"
import { addressUrl, ensureAddress, setAddress } from "../../../../../../../lib/foulad/website-address"
import { audit } from "../../../../../../../lib/foulad/admin-audit"

/** GET …/website/address — the business's free sedra.one address (created automatically if missing). */
export const GET = appRoute({}, async (req, _b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant)
  const s = await ensureAddress(req.scope, t.id)
  return { address: s.address, url: s.address ? addressUrl(s.address) : null, previous: (s.address_aliases as string[]) ?? [] }
})

/** POST …/website/address { address } — choose another sedra.one address (owner). The old one redirects. Audited. */
export const POST = appRoute({ limit: 20, body: z.object({ address: z.string().min(1).max(60) }).strict() }, async (req, b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "owner")
  const before = (await ensureAddress(req.scope, t.id)).address
  const s = await setAddress(req.scope, t.id, b.address)
  await audit(req.scope, ctx!.actor, t.id, "website.address.set", "write", b, { from: before, to: s.address })
  return { address: s.address, url: addressUrl(s.address!), previous: (s.address_aliases as string[]) ?? [] }
})
