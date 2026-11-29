import sharp from "sharp"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

/**
 * Responsive WebP sizes for imported catalog photos stored at media/<business>/products/<name>.<png|jpg>.
 * The originals and the product records are never changed: the sizes are written next to the original as
 * <name>-w480.webp, -w960.webp and -w1600.webp, and the storefront offers them through srcset.
 * Library uploads (media/<business>/uploads/<sha>-o.<ext>) already get the same sizes when they are ingested.
 */
export const CATALOG_WIDTHS = [480, 960, 1600] as const
const pub = () => (process.env.MEDIA_PUBLIC_URL || "https://media.sedra.one").replace(/\/$/, "")
export const PRODUCT_IMAGE = /^media\/[a-z0-9][a-z0-9-]{1,62}\/products\/([A-Za-z0-9_-]{1,120})\.(png|jpe?g)$/i

export function catalogVariantKeys(url: string) {
  const p = pub() + "/"
  if (!url?.startsWith(p)) return null
  const key = url.slice(p.length)
  const m = PRODUCT_IMAGE.exec(key)
  if (!m) return null
  const base = key.replace(/\.(png|jpe?g)$/i, "")
  return { key, variants: CATALOG_WIDTHS.map((w) => ({ width: w, key: `${base}-w${w}.webp` })) }
}

async function exists(url: string) {
  const r = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(10_000) }).catch(() => null)
  return !!r?.ok
}

/** Creates the missing sizes for every product photo of the given businesses (all businesses when omitted). */
export async function optimiseCatalogImages(c: any, opts: { tenantHandles?: string[]; dryRun?: boolean } = {}) {
  const ingest = process.env.MEDIA_INGEST_URL?.replace(/\/$/, ""), tok = process.env.MEDIA_INGEST_TOKEN
  const pg = c.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const { rows } = await pg.raw(`select distinct url from image where deleted_at is null and url like ?`, [`${pub()}/media/%/products/%`])
  const out = { images: 0, created: 0, already: 0, skipped: 0, saved_bytes: 0, errors: [] as string[] }
  for (const { url } of rows as { url: string }[]) {
    const k = catalogVariantKeys(url)
    if (!k) { out.skipped++; continue }
    const handle = k.key.split("/")[1]
    if (opts.tenantHandles && !opts.tenantHandles.includes(handle)) continue
    out.images++
    const missing: { width: number; key: string }[] = []
    for (const v of k.variants) if (!(await exists(`${pub()}/${v.key}`))) missing.push(v)
    if (!missing.length) { out.already++; continue }
    if (opts.dryRun || !ingest || !tok) { out.skipped++; continue }
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(20_000) })
      if (!r.ok) throw new Error(`original HTTP ${r.status}`)
      const buf = Buffer.from(await r.arrayBuffer())
      const img = sharp(buf, { failOn: "none" }).rotate()
      for (const v of missing) {
        const body = await img.clone().resize({ width: v.width, withoutEnlargement: true }).webp({ quality: 78 }).toBuffer()
        const put = await fetch(`${ingest}/${v.key}`, { method: "PUT", headers: { authorization: `Bearer ${tok}`, "content-type": "image/webp", "content-length": String(body.length) }, body: new Uint8Array(body), signal: AbortSignal.timeout(20_000) })
        if (!put.ok) throw new Error(`upload ${v.key} HTTP ${put.status}`)
        out.created++
        if (v.width === 480) out.saved_bytes += Math.max(0, buf.length - body.length)
      }
    } catch (e: any) {
      out.errors.push(`${k.key}: ${e?.message ?? e}`)
    }
  }
  return out
}
