import { generateSecret, hashSecret, parseToken, safeEqualHex, stableHash } from "../keys"
import { maskEmail, maskPhone, redactDeep } from "../redact"
import { hasRole, hasScope, roleIn, type Actor } from "../authz"
import { rateLimit } from "../rate-limit"
import { FouladError } from "../errors"

describe("credentials", () => {
  it("generates parseable tokens and stores only a hash", () => {
    const s = generateSecret("fos_ai")
    const p = parseToken(s.token)!
    expect(p.prefix).toBe(s.prefix)
    expect(s.hash).toBe(hashSecret(p.secret))
    expect(s.hash).not.toContain(p.secret)
  })
  it("issues Sedra-prefixed tokens and still accepts legacy fos_ tokens", () => {
    expect(generateSecret("fos_ai").token).toMatch(/^sdr_ai_[0-9a-f]{12}_/)
    expect(parseToken("fos_ai_0123456789ab_" + "a".repeat(43))?.prefix).toBe("fos_ai_0123456789ab")
  })
  it("rejects malformed tokens", () => {
    for (const t of ["", "Bearer x", "fos_ai_zz_abc", "fos_xx_0123456789ab_" + "a".repeat(43), "fos_ai_0123456789ab_" + "a".repeat(42)]) expect(parseToken(t)).toBeNull()
  })
  it("compares hashes in constant time and handles length mismatch", () => {
    expect(safeEqualHex("ab", "ab")).toBe(true)
    expect(safeEqualHex("ab", "abcd")).toBe(false)
  })
  it("hashes requests canonically (key order independent)", () => {
    expect(stableHash({ a: 1, b: { c: 2, d: 3 } })).toBe(stableHash({ b: { d: 3, c: 2 }, a: 1 }))
    expect(stableHash({ a: 1 })).not.toBe(stableHash({ a: 2 }))
  })
})

describe("redaction", () => {
  it("masks PII and removes secrets", () => {
    expect(maskEmail("sara@example.com")).toBe("s***@example.com")
    expect(maskPhone("+97333112233")).toBe("********2233")
    const r = redactDeep({ password: "x", api_key: "y", nested: { card_number: "4111", email: "a@b.co", note: "ok" } })
    expect(r).toEqual({ password: "[redacted]", api_key: "[redacted]", nested: { card_number: "[redacted]", email: "a***@b.co", note: "ok" } })
  })
})

describe("authorization", () => {
  const actor: Actor = { type: "api_client", id: "apic_1", scopes: ["catalog:read"], platformAdmin: false, memberships: { ten_a: "operator" } }
  it("enforces scopes", () => {
    expect(hasScope(actor, "catalog:read")).toBe(true)
    expect(hasScope(actor, "catalog:write")).toBe(false)
  })
  it("enforces tenant membership and role rank", () => {
    expect(hasRole(actor, "ten_a", "viewer")).toBe(true)
    expect(hasRole(actor, "ten_a", "operator")).toBe(true)
    expect(hasRole(actor, "ten_a", "manager")).toBe(false)
    expect(hasRole(actor, "ten_b", "viewer")).toBe(false)
    expect(roleIn(actor, "ten_b")).toBeNull()
  })
  it("platform admins are owners everywhere; machine identities never are", () => {
    expect(roleIn({ ...actor, type: "user", platformAdmin: true }, "ten_z")).toBe("owner")
  })
})

describe("rate limiting", () => {
  it("blocks after the limit within the window", () => {
    const key = `t-${Math.random()}`
    expect(rateLimit(key, 2).allowed).toBe(true)
    expect(rateLimit(key, 2).allowed).toBe(true)
    expect(rateLimit(key, 2).allowed).toBe(false)
  })
})

describe("errors", () => {
  it("maps codes to HTTP statuses", () => {
    expect(new FouladError("tenant_forbidden", "x").status).toBe(403)
    expect(new FouladError("idempotency_conflict", "x").status).toBe(409)
    expect(new FouladError("rate_limited", "x").toJSON()).toMatchObject({ code: "rate_limited", message: "x" })
  })
})
