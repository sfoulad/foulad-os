import { ONBOARDING_MODULE } from "../../../modules/onboarding"
import { FouladError } from "../errors"
import { countryOf, getPolicy } from "./policy"
import { kvIncr } from "./kv"

/**
 * Sedra Business Registry: provider-independent, on-demand lookups of official business registrations.
 *
 * A provider adapts one official registry (Bahrain: Sijilat). Results are cached with a timestamp and source
 * attribution; Sedra never copies or crawls a registry. Providers must use authorized access only: no CAPTCHA
 * bypass, no reverse-engineered private endpoints, no circumvention of authentication or usage terms.
 *
 * Bahrain status (2026-11-29): Sijilat publishes no API, open dataset or third-party integration programme that we
 * could find; the public website is a human search page. The only automated route seen (a private backend used by
 * the website's own scripts) is not authorized access and is NOT used. The bh_sijilat provider therefore runs in
 * "manual" mode: lookups return manual_only with the official search link, and verification goes to manual review
 * with the registration certificate. When MOIC/iGA grant authorized machine access, implement fetchRegistration in
 * a provider and set SEDRA_REGISTRY_BH_SIJILAT=authorized; nothing else changes.
 */
type C = any
const svc = (c: C) => c.resolve(ONBOARDING_MODULE)

export type RegistryRecord = {
  registration_number: string
  branch_number: string | null
  name_en: string | null
  name_ar: string | null
  status: "active" | "inactive" | "expired" | "cancelled" | "suspended" | "unknown"
  status_label: string | null
  registered_at: string | null
  expires_at: string | null
  legal_entity_type: string | null
  activities: Array<{ code: string | null; name: string }>
  address: string | null
  official_reference: string | null
  /** People listed as owners/partners/signatories, only when the registry exposes them under its terms. */
  listed_people?: Array<{ name: string; role: string }>
}
export type LookupOutcome = "found" | "not_found" | "unavailable" | "manual_only"
export type LookupResult = {
  outcome: LookupOutcome
  records: RegistryRecord[]
  source: { provider: string; name: string; url: string | null; mode: "authorized_api" | "manual" }
  fetched_at: string
  cached: boolean
  message: string
}

export interface RegistryProvider {
  id: string
  name: string
  country: string
  publicUrl: string | null
  /** "authorized" only when Sedra has documented, permitted machine access to the registry. */
  mode(): "authorized_api" | "manual"
  fetchRegistration?(registration: string, branch: string | null): Promise<{ outcome: "found" | "not_found"; records: RegistryRecord[] }>
}

const providers = new Map<string, RegistryProvider>()
export function registerRegistryProvider(p: RegistryProvider) { providers.set(p.id, p) }

registerRegistryProvider({
  id: "bh_sijilat",
  name: "Sijilat (Ministry of Industry and Commerce, Kingdom of Bahrain)",
  country: "bh",
  publicUrl: "https://www.sijilat.bh/",
  mode: () => (process.env.SEDRA_REGISTRY_BH_SIJILAT === "authorized" ? "authorized_api" : "manual"),
})

/** Test-only provider (local and CI): deterministic fixtures for registration numbers 9900001-9900099. */
const TEST_FIXTURES: Record<string, Omit<RegistryRecord, "registration_number">[]> = {
  "9900001": [{ branch_number: "1", name_en: "QA Trading W.L.L.", name_ar: "كيو إيه للتجارة ذ.م.م", status: "active", status_label: "Active", registered_at: "2020-01-15", expires_at: "2027-01-15", legal_entity_type: "With Limited Liability Company", activities: [{ code: "4719", name: "Retail sale in non-specialized stores" }], address: "Manama", official_reference: "QA-9900001-1", listed_people: [{ name: "QA Owner", role: "owner", phone_e164: "+12025550101" } as any] }],
  "9900002": [{ branch_number: "1", name_en: "QA Expired Co", name_ar: null, status: "expired", status_label: "Expired", registered_at: "2015-03-01", expires_at: "2024-03-01", legal_entity_type: "Individual Establishment", activities: [{ code: "4719", name: "Retail sale" }], address: null, official_reference: "QA-9900002-1" }],
  "9900003": [
    { branch_number: "1", name_en: "QA Multi Branch", name_ar: null, status: "active", status_label: "Active", registered_at: "2019-05-01", expires_at: "2027-05-01", legal_entity_type: "Individual Establishment", activities: [{ code: "9602", name: "Hairdressing and other beauty treatment" }], address: "Riffa", official_reference: "QA-9900003-1" },
    { branch_number: "2", name_en: "QA Multi Branch", name_ar: null, status: "active", status_label: "Active", registered_at: "2021-05-01", expires_at: "2027-05-01", legal_entity_type: "Individual Establishment", activities: [{ code: "4719", name: "Retail sale" }], address: "Muharraq", official_reference: "QA-9900003-2" },
  ],
}
const testRegistryEnabled = () => process.env.NODE_ENV !== "production" || process.env.SEDRA_TEST_REGISTRY === "1"
registerRegistryProvider({
  id: "test_registry", name: "Sedra test registry (fictional data)", country: "bh", publicUrl: null,
  mode: () => "authorized_api",
  async fetchRegistration(reg, branch) {
    const rows = (TEST_FIXTURES[reg] ?? []).filter((r) => !branch || r.branch_number === branch)
    if (reg === "9900099") throw new Error("simulated registry outage")
    return rows.length ? { outcome: "found", records: rows.map((r) => ({ registration_number: reg, ...r })) } : { outcome: "not_found", records: [] }
  },
})
export const isTestRegistration = (reg: string) => /^99000\d{2}$/.test(reg)

function providerFor(registryId: string, registration: string) {
  if (isTestRegistration(registration) && testRegistryEnabled()) return providers.get("test_registry")!
  const p = providers.get(registryId)
  if (!p) throw new FouladError("conflict", "No business registry is configured for this licence type", { reason: "registry_not_configured" })
  return p
}

const FOUND_TTL_MS = 24 * 3600e3, MISS_TTL_MS = 3600e3, FAIL_TTL_MS = 5 * 60e3

/**
 * On-demand lookup (cached, rate-limited per account). Returns only what the registry publishes; never invents
 * results. outcome: found | not_found | unavailable (registry error; try later or continue with manual review) |
 * manual_only (no authorized automated access: verify with documents).
 */
export async function lookupRegistration(c: C, i: { country: string; licence_type: string; registration_number: string; branch_number?: string | null }, requestedBy: string | null, opts: { fresh?: boolean } = {}): Promise<LookupResult> {
  const policy = await getPolicy(c)
  const country = countryOf(policy, i.country)
  if (!country) throw new FouladError("invalid_input", "This country is not supported", { reason: "country_not_supported" })
  const lt = country.licence_types.find((l) => l.key === i.licence_type && l.enabled)
  if (!lt) throw new FouladError("invalid_input", "Choose a supported licence type", { reason: "licence_type_not_supported" })
  const reg = String(i.registration_number ?? "").trim()
  if (!new RegExp(lt.number_pattern).test(reg)) throw new FouladError("invalid_input", "Enter the registration number as it appears on the certificate", { reason: "invalid_registration_number" })
  const branch = lt.branch && i.branch_number ? String(i.branch_number).trim() : null
  if (branch && !/^[0-9]{1,4}$/.test(branch)) throw new FouladError("invalid_input", "Enter a valid branch number", { reason: "invalid_branch_number" })
  if (!lt.registry) {
    return { outcome: "manual_only", records: [], source: { provider: "none", name: "No public registry for this licence type", url: null, mode: "manual" }, fetched_at: new Date().toISOString(), cached: false, message: "This licence is checked by the Sedra team from your documents." }
  }
  const p = providerFor(lt.registry, reg)
  const source = { provider: p.id, name: p.name, url: p.publicUrl, mode: p.mode() }
  if (p.mode() !== "authorized_api" || !p.fetchRegistration) {
    return { outcome: "manual_only", records: [], source, fetched_at: new Date().toISOString(), cached: false, message: "Automatic registry checks are not available for this registry yet. Your registration will be checked by the Sedra team from your certificate. You can view your record on the official registry website." }
  }
  const s = svc(c)
  if (!opts.fresh) {
    const [hit] = await s.listRegistryLookups({ country_code: country.code, registration_number: reg, branch_number: branch, provider: p.id }, { take: 1, order: { fetched_at: "DESC" } })
    if (hit && new Date(hit.expires_at).getTime() > Date.now()) {
      return { outcome: hit.outcome, records: hit.result?.records ?? [], source, fetched_at: new Date(hit.fetched_at).toISOString(), cached: true, message: messageFor(hit.outcome) }
    }
  }
  if (requestedBy && (await kvIncr(c, `sedra:registry:${requestedBy}`, 3600)) > 30) throw new FouladError("rate_limited", "Too many registry lookups. Try again later.", { reason: "registry_rate_limited", retry_after_ms: 3600e3 })
  let outcome: LookupOutcome, records: RegistryRecord[] = []
  try {
    const r = await p.fetchRegistration(reg, branch)
    outcome = r.outcome
    records = r.records
  } catch {
    outcome = "unavailable"
  }
  const now = new Date()
  const ttl = outcome === "found" ? FOUND_TTL_MS : outcome === "not_found" ? MISS_TTL_MS : FAIL_TTL_MS
  await s.createRegistryLookups({ country_code: country.code, registration_number: reg, branch_number: branch, provider: p.id, outcome, result: { records }, fetched_at: now, expires_at: new Date(now.getTime() + ttl), requested_by: requestedBy })
  return { outcome, records, source, fetched_at: now.toISOString(), cached: false, message: messageFor(outcome) }
}

function messageFor(o: LookupOutcome) {
  return o === "found" ? "Registration found in the official registry."
    : o === "not_found" ? "No registration with this number was found. Check the number and branch."
      : o === "unavailable" ? "The registry could not be reached. Try again later, or continue and the Sedra team will check your documents."
        : "Checked by the Sedra team from your documents."
}

/** Official registry link for a registration (for people to open themselves). */
export function officialRegistryUrl(registryId: string | null | undefined) {
  if (!registryId) return null
  return providers.get(registryId)?.publicUrl ?? null
}
