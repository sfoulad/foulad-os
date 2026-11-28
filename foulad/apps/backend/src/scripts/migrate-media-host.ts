import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

/**
 * Rewrites product thumbnail/image URLs from one media host to another (idempotent).
 *   MEDIA_FROM=https://old.example MEDIA_TO=https://media.sedra.one npx medusa exec ./src/scripts/migrate-media-host.js
 */
export default async function migrateMediaHost({ container }: ExecArgs) {
  const from = process.env.MEDIA_FROM, to = process.env.MEDIA_TO
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  if (!from || !to) throw new Error("MEDIA_FROM and MEDIA_TO are required")
  const products: any = container.resolve(Modules.PRODUCT)
  const rows = await products.listProducts({}, { take: 5000, select: ["id", "thumbnail"] })
  let n = 0
  for (const p of rows) {
    if (p.thumbnail?.startsWith(from)) {
      await products.updateProducts(p.id, { thumbnail: to + p.thumbnail.slice(from.length) })
      n++
    }
  }
  logger.info(`[sedra] media host migrated for ${n} product(s): ${from} -> ${to}`)
}
