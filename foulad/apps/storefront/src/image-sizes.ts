/**
 * Responsive image sources (pure, no imports; unit-tested with node --test).
 * - Media library uploads (<sha>-o.<ext>): WebP sizes 480/960/1600 always exist (made at upload).
 * - Imported catalog photos (media.sedra.one/media/<business>/products/<name>.<png|jpg>): sizes are made by the
 *   backend operator script, so they are offered only when the Worker's CATALOG_IMAGE_SIZES switch is "1". The
 *   original stays the src in every case.
 */
export const IMAGE_WIDTHS = [480, 960, 1600] as const
const LIBRARY = /^(.*)-o\.(png|jpg|webp)$/
const CATALOG = /^(https:\/\/media\.sedra\.one\/media\/[a-z0-9][a-z0-9-]{1,62}\/products\/[A-Za-z0-9_-]{1,120})\.(png|jpe?g)$/i

let catalogSizes = false
/** Set once per request from the Worker environment. */
export function setCatalogImageSizes(on: boolean) { catalogSizes = on }

export function responsiveSrcset(src: string, catalog: boolean = catalogSizes): string | null {
  const m = LIBRARY.exec(src) ?? (catalog ? CATALOG.exec(src) : null)
  return m ? IMAGE_WIDTHS.map((w) => `${m[1]}-w${w}.webp ${w}w`).join(", ") : null
}
