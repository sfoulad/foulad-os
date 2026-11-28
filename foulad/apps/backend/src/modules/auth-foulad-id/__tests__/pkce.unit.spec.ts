import crypto from "crypto"
import { pkcePair } from "../service"

describe("Foulad ID PKCE", () => {
  it("creates an S256 challenge from a high-entropy verifier", () => {
    const { verifier, challenge } = pkcePair()
    expect(verifier.length).toBeGreaterThanOrEqual(43)
    expect(challenge).toBe(crypto.createHash("sha256").update(verifier).digest("base64url"))
  })
})
