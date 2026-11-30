import type { ExecArgs } from "@medusajs/framework/types"
import { liveCatalogImageDeps, optimiseCatalogImages } from "../lib/foulad/catalog-images"

/**
 * Responsive WebP sizes next to imported catalog photos (media/<business>/products/*). Operator script, never run
 * automatically (not a migration script): `npx medusa exec ./src/scripts/optimise-catalog-images.ts`.
 *
 * - Dry run by default: lists how many sizes are missing and writes nothing.
 * - SEDRA_CATALOG_IMAGES_APPLY=1 writes the missing sizes to R2 through the media Worker ingest
 *   (MEDIA_INGEST_URL, MEDIA_INGEST_TOKEN). Needs owner approval (R2 free tier) and the media Worker version that
 *   accepts products/<name>-w<width>.webp keys, deployed first.
 * - SEDRA_CATALOG_IMAGES_TENANTS=handle1,handle2 limits the run; SEDRA_CATALOG_IMAGES_MAX=<n> caps the images.
 * Product records and original images are never changed. Turn the storefront's CATALOG_IMAGE_SIZES on only after
 * an applied run reports errors=0 and a following dry run reports missing_sizes=0.
 */
export default async function optimiseCatalogImagesScript({ container }: ExecArgs) {
  const apply = process.env.SEDRA_CATALOG_IMAGES_APPLY === "1"
  const tenantHandles = process.env.SEDRA_CATALOG_IMAGES_TENANTS?.split(",").map((s) => s.trim()).filter(Boolean)
  const max = Number(process.env.SEDRA_CATALOG_IMAGES_MAX)
  const r = await optimiseCatalogImages(await liveCatalogImageDeps(container), { apply, tenantHandles, maxImages: Number.isInteger(max) && max > 0 ? max : undefined })
  container.resolve("logger").info(`[sedra] catalog image sizes (${apply ? "APPLIED" : "dry run"}): ${JSON.stringify({ ...r, errors: r.errors.slice(0, 10), error_count: r.errors.length })}`)
}
