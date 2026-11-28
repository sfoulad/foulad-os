import { fingerprintOf, open, seal } from "../secret-box"

describe("secret box (merchant payment credentials)", () => {
  const secret = { secret_key: "sk_test_abcdefghijklmnop", tranportal_password: "p@ss word" }

  it("never stores plaintext and round-trips with the same binding", () => {
    const { box, key_id } = seal(secret, "sedra-mpa:ten_1:tap:sandbox")
    expect(box).not.toContain("sk_test_")
    expect(box).not.toContain("p@ss")
    expect(box.startsWith("v1.")).toBe(true)
    expect(open(box, key_id, "sedra-mpa:ten_1:tap:sandbox")).toEqual(secret)
  })

  it("uses a fresh IV for every value", () => {
    const a = seal(secret, "x").box
    const b = seal(secret, "x").box
    expect(a).not.toEqual(b)
  })

  it("refuses a ciphertext copied to another business or account", () => {
    const { box, key_id } = seal(secret, "sedra-mpa:ten_1:tap:sandbox")
    expect(() => open(box, key_id, "sedra-mpa:ten_2:tap:sandbox")).toThrow()
  })

  it("detects tampering", () => {
    const { box, key_id } = seal(secret, "a")
    const parts = box.split(".")
    const ct = Buffer.from(parts[3], "base64")
    ct[0] ^= 1
    parts[3] = ct.toString("base64")
    expect(() => open(parts.join("."), key_id, "a")).toThrow()
  })

  it("refuses to store secrets in production without a key", () => {
    const env = { ...process.env }
    try {
      delete process.env.SEDRA_SECRETS_KEY
      ;(process.env as any).NODE_ENV = "production"
      expect(() => seal(secret, "a")).toThrow(/not configured/)
    } finally {
      process.env = env
    }
  })

  it("fingerprints are short, one-way and stable", () => {
    expect(fingerprintOf("sk_test_abc")).toMatch(/^[0-9a-f]{8}$/)
    expect(fingerprintOf("sk_test_abc")).toEqual(fingerprintOf("sk_test_abc"))
    expect(fingerprintOf("sk_test_abc")).not.toEqual(fingerprintOf("sk_test_abd"))
  })
})
