import { z } from "zod"
import { appRoute } from "../../../_route"
import { tenantFor } from "../../../../../../lib/foulad/tenant-access"
import { storeMerchantImage } from "../../../../../../lib/foulad/profile"
import { runCap } from "../../../_cap"

/**
 * POST /sedra/app/businesses/:tenant/media { image_base64, content_type?, purpose? } — upload a logo, banner or
 * product photo (operators and above). PNG, JPEG or WebP (checked by content), at most 5 MB. Returns { url } on
 * media.sedra.one for use in products (thumbnail, images) and the website (branding.logo_url, sections).
 */
export const POST = appRoute({
  limit: 30,
  body: z.object({ image_base64: z.string().min(16).max(7_200_000), content_type: z.enum(["image/png", "image/jpeg", "image/webp"]).optional(), purpose: z.enum(["product", "logo", "favicon", "banner", "other"]).optional() }).strict(),
}, async (req, b, ctx) => {
  const t = await tenantFor(req.scope, ctx!.actor, req.params.tenant, "operator")
  return storeMerchantImage(req.scope, ctx!.actor, t, b.image_base64, b.content_type, b.purpose)
})

/**
 * GET /sedra/app/businesses/:tenant/media?q&source&missing_alt&unused&limit&offset — the media library with storage usage.
 * Each item: id, url, srcset, width, height, bytes, alt {en,ar}, source (upload|import|ai), created_at.
 */
export const GET = appRoute({ limit: 60 }, async (req, _b, ctx) => {
  const q = req.query as any
  const lim = Math.min(Number(q.limit ?? 30) || 30, 100), off = Number(q.offset ?? 0) || 0
  const list = q.unused === "true"
    ? await runCap(req, ctx, "media.unused", { limit: 200 })
    : await runCap(req, ctx, "media.search", { q: q.q || undefined, source: q.source || undefined, missing_alt: q.missing_alt === "true" || undefined, limit: lim, offset: off })
  return { items: list.assets, count: list.count, usage: await runCap(req, ctx, "media.usage", {}) }
})
