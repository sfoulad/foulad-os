import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { optimiseCatalogImages } from "../lib/foulad/catalog-images"

/**
 * One-time: create responsive WebP sizes next to imported catalog photos (media/<business>/products/*).
 * Writes only new derived files; product records and original images are not changed. Never blocks startup.
 */
export default async function optimiseCatalogImagesOnce({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const r = await optimiseCatalogImages(container)
    logger.info(`[sedra] catalog image sizes: ${JSON.stringify({ ...r, errors: r.errors.slice(0, 5) })}`)
  } catch (e: any) {
    logger.warn(`[sedra] catalog image sizes skipped: ${e?.message ?? e}`)
  }
}
