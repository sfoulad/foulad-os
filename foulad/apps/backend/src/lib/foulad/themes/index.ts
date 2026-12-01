import { loadManifests, latestOf, type ThemeManifestT } from "./manifest"
import retail1 from "./manifests/retail/1.json"
import services1 from "./manifests/services/1.json"
import salon1 from "./manifests/salon/1.json"
import boutique1 from "./manifests/boutique/1.json"
import cafe1 from "./manifests/cafe/1.json"
import noir1 from "./manifests/noir/1.json"
import hybrid1 from "./manifests/hybrid/1.json"

/**
 * Every released theme manifest, in catalogue order. To release a theme or a new version, add its JSON file under
 * manifests/<id>/<version>.json and list it here; never edit a released file (versions are immutable).
 */
export const MANIFESTS: ThemeManifestT[] = loadManifests([
  { file: "retail/1.json", data: retail1 },
  { file: "services/1.json", data: services1 },
  { file: "salon/1.json", data: salon1 },
  { file: "boutique/1.json", data: boutique1 },
  { file: "cafe/1.json", data: cafe1 },
  { file: "noir/1.json", data: noir1 },
  { file: "hybrid/1.json", data: hybrid1 },
])

/** The newest version of each theme. */
export const LATEST: ThemeManifestT[] = latestOf(MANIFESTS)

/** A theme manifest by id, at a given version (default: the newest). */
export function manifestOf(id: string, version?: number | null): ThemeManifestT | undefined {
  if (version == null) return LATEST.find((m) => m.id === id)
  return MANIFESTS.find((m) => m.id === id && m.version === version)
}

export * from "./manifest"
export * from "./resolver"
