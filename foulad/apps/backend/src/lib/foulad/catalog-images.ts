import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

/**
 * Responsive WebP sizes for imported catalog photos stored at media/<business>/products/<name>.<png|jpg>.
 *
 * The originals and the product records are never changed. The sizes are written next to the original as
 * <name>-w480.webp, -w960.webp and -w1600.webp (the same widths the media library makes for uploads). The storefront
 * offers them through srcset only when its CATALOG_IMAGE_SIZES switch is on, which is turned on after this run
 * reports no errors and no missing sizes.
 *
 * Runs only from the operator script src/scripts/optimise-catalog-images.ts (never at startup or as a migration).
 * Dry run by default: it reads and reports, and writes nothing unless apply is true.
 */
/** Same widths as media-library VARIANT_WIDTHS and the media Worker key pattern (kept local so this file stays light). */
export const CATALOG_WIDTHS = [480, 960, 1600] as const
export const PRODUCT_IMAGE = /^media\/[a-z0-9][a-z0-9-]{1,62}\/products\/([A-Za-z0-9_-]{1,120})\.(png|jpe?g)$/i

export const mediaPublicBase = (env: Record<string, string | undefined> = process.env) =>
  (env.MEDIA_PUBLIC_URL || "https://media.sedra.one").replace(/\/$/, "")

/** The object key of a catalog photo URL on our media host, and the keys of its sizes; null for anything else. */
export function catalogVariantKeys(url: string, base: string) {
  const p = base + "/"
  if (typeof url !== "string" || !url.startsWith(p)) return null
  const key = url.slice(p.length)
  if (key.includes("..") || !PRODUCT_IMAGE.test(key)) return null
  const stem = key.replace(/\.(png|jpe?g)$/i, "")
  return { key, handle: key.split("/")[1], variants: CATALOG_WIDTHS.map((width) => ({ width, key: `${stem}-w${width}.webp` })) }
}

export type CatalogImageDeps = {
  /** URLs of product images (deduplicated). */
  listImageUrls: () => Promise<string[]>
  /** True when the public object exists. */
  exists: (url: string) => Promise<boolean>
  /** Downloads the original. */
  download: (url: string) => Promise<Buffer>
  /** Makes one WebP size. */
  resize: (original: Buffer, width: number) => Promise<Buffer>
  /** Writes one object (R2 through the media Worker's authenticated ingest). */
  put: (key: string, body: Buffer) => Promise<void>
}

export type CatalogImageOptions = { apply?: boolean; tenantHandles?: string[]; base?: string; maxImages?: number }

export async function optimiseCatalogImages(deps: CatalogImageDeps, o: CatalogImageOptions = {}) {
  const base = o.base ?? mediaPublicBase()
  const out = { mode: o.apply ? "apply" : "dry_run", images: 0, complete: 0, missing_sizes: 0, created: 0, skipped_not_catalog: 0, errors: [] as string[] }
  for (const url of [...new Set(await deps.listImageUrls())]) {
    const k = catalogVariantKeys(url, base)
    if (!k) { out.skipped_not_catalog++; continue }
    if (o.tenantHandles && !o.tenantHandles.includes(k.handle)) continue
    if (o.maxImages !== undefined && out.images >= o.maxImages) break
    out.images++
    const missing: typeof k.variants = []
    for (const v of k.variants) if (!(await deps.exists(`${base}/${v.key}`))) missing.push(v)
    if (!missing.length) { out.complete++; continue }
    out.missing_sizes += missing.length
    if (!o.apply) continue
    try {
      const original = await deps.download(url)
      for (const v of missing) {
        await deps.put(v.key, await deps.resize(original, v.width))
        out.created++
      }
    } catch (e: any) {
      out.errors.push(`${k.key}: ${String(e?.message ?? e).slice(0, 200)}`)
    }
  }
  return out
}

/** Real dependencies: Postgres for image URLs, the public media host for reads, sharp and the media ingest for writes. */
export async function liveCatalogImageDeps(c: any, env: Record<string, string | undefined> = process.env): Promise<CatalogImageDeps> {
  const base = mediaPublicBase(env)
  const ingest = env.MEDIA_INGEST_URL?.replace(/\/$/, "")
  const token = env.MEDIA_INGEST_TOKEN
  const sharp = (await import("sharp")).default
  const pg = c.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  return {
    listImageUrls: async () => {
      const { rows } = await pg.raw(`select distinct url from image where deleted_at is null and url like ?`, [`${base}/media/%/products/%`])
      return rows.map((r: any) => String(r.url))
    },
    exists: async (url) => !!(await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(10_000) }).catch(() => null))?.ok,
    download: async (url) => {
      const r = await fetch(url, { signal: AbortSignal.timeout(20_000), redirect: "error" })
      if (!r.ok) throw new Error(`original HTTP ${r.status}`)
      return Buffer.from(await r.arrayBuffer())
    },
    resize: async (buf, width) => sharp(buf, { failOn: "none" }).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: 78 }).toBuffer(),
    put: async (key, body) => {
      if (!ingest || !token) throw new Error("MEDIA_INGEST_URL and MEDIA_INGEST_TOKEN are not set")
      const r = await fetch(`${ingest}/${key}`, { method: "PUT", headers: { authorization: `Bearer ${token}`, "content-type": "image/webp" }, body: new Uint8Array(body), signal: AbortSignal.timeout(20_000) })
      if (!r.ok) throw new Error(`upload HTTP ${r.status}`)
    },
  }
}
