import crypto from "crypto"

/**
 * Secret format: `<kind>_<prefix>_<secret>` e.g. `sdr_ai_3f9a1c2b7d4e_<43 chars>`.
 * New credentials use the Sedra prefix `sdr_`; legacy `fos_` credentials remain valid.
 * Only sha256(secret) is persisted; the prefix is a public lookup handle.
 */
export type SecretKind = "ai" | "dev" | "int"
export function generateSecret(kindIn: SecretKind | "fos_ai" | "fos_dev" | "fos_int") {
  const kind = `sdr_${String(kindIn).replace(/^fos_/, "")}`
  const prefix = crypto.randomBytes(6).toString("hex")
  const secret = crypto.randomBytes(32).toString("base64url")
  return { token: `${kind}_${prefix}_${secret}`, prefix: `${kind}_${prefix}`, hash: hashSecret(secret) }
}

export function hashSecret(secret: string) {
  return crypto.createHash("sha256").update(secret).digest("hex")
}

export function parseToken(token: string | undefined | null) {
  if (!token) return null
  const m = /^((?:fos|sdr)_(?:ai|dev|int)_[0-9a-f]{12})_([A-Za-z0-9_-]{43})$/.exec(token.trim())
  if (!m) return null
  return { prefix: m[1], secret: m[2] }
}

export function safeEqualHex(a: string, b: string) {
  const ba = Buffer.from(a, "hex")
  const bb = Buffer.from(b, "hex")
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb)
}

export function stableHash(value: unknown) {
  const canon = (v: any): any =>
    Array.isArray(v)
      ? v.map(canon)
      : v && typeof v === "object"
        ? Object.keys(v).sort().reduce((o: any, k) => ((o[k] = canon(v[k])), o), {})
        : v
  return crypto.createHash("sha256").update(JSON.stringify(canon(value))).digest("hex")
}
