/**
 * Sign in with Apple and Google ID tokens: signature, issuer, audience and nonce are all verified by Core (the MCP
 * gateway only forwards the token and the nonce bound to the authorization). The provider JWKS is replaced by a local
 * key; no network.
 */
import crypto from "crypto"
import jwt from "jsonwebtoken"

const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 })
const other = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 })
jest.mock("jwks-rsa", () => () => ({ getSigningKey: (_kid: string, cb: any) => cb(null, { getPublicKey: () => publicKey.export({ type: "spki", format: "pem" }) }) }))
jest.mock("../actor", () => ({ actorFromUser: jest.fn() }))
import { verifyApple, verifyGoogle } from "../app-auth"

const sign = (claims: Record<string, unknown>, key: crypto.KeyObject = privateKey) => jwt.sign({ sub: "user-1", email: "a@b.co", ...claims }, key.export({ type: "pkcs8", format: "pem" }) as string, { algorithm: "RS256", keyid: "k1", expiresIn: 300 })
const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex")

describe("Sign in with Apple: issuer, audience, nonce and signature", () => {
  const prev = process.env.APPLE_AUDIENCES
  beforeAll(() => { process.env.APPLE_AUDIENCES = "one.sedra.web,one.sedra.app" })
  afterAll(() => { process.env.APPLE_AUDIENCES = prev })
  const ok = { iss: "https://appleid.apple.com", aud: "one.sedra.web", nonce: sha("raw-nonce") }
  it("accepts a token from Apple for a configured Services ID with the bound nonce", async () => {
    await expect(verifyApple(sign(ok), "raw-nonce")).resolves.toMatchObject({ provider: "apple", subject: "user-1" })
  })
  it("refuses another issuer, another audience, a different or missing nonce, and a foreign signature", async () => {
    await expect(verifyApple(sign({ ...ok, iss: "https://evil.example" }), "raw-nonce")).rejects.toThrow(/Invalid Apple identity token/)
    await expect(verifyApple(sign({ ...ok, aud: "com.other.app" }), "raw-nonce")).rejects.toThrow(/Invalid Apple identity token/)
    await expect(verifyApple(sign(ok), "other-nonce")).rejects.toThrow(/nonce/)
    await expect(verifyApple(sign(ok), undefined)).rejects.toThrow(/nonce/)
    await expect(verifyApple(sign({ ...ok, nonce: undefined }), "raw-nonce")).rejects.toThrow(/nonce/)
    await expect(verifyApple(sign(ok, other.privateKey), "raw-nonce")).rejects.toThrow(/Invalid Apple identity token/)
  })
})

describe("Google ID token: issuer, audience, nonce and signature", () => {
  const prev = process.env.GOOGLE_AUDIENCES
  beforeAll(() => { process.env.GOOGLE_AUDIENCES = "web.apps.googleusercontent.com" })
  afterAll(() => { process.env.GOOGLE_AUDIENCES = prev })
  const ok = { iss: "https://accounts.google.com", aud: "web.apps.googleusercontent.com", nonce: "bound-nonce-0123456789", email_verified: true }
  it("accepts both Google issuer forms for the configured web client with the bound nonce", async () => {
    await expect(verifyGoogle(sign(ok), "bound-nonce-0123456789")).resolves.toMatchObject({ provider: "google", subject: "user-1" })
    await expect(verifyGoogle(sign({ ...ok, iss: "accounts.google.com" }), "bound-nonce-0123456789")).resolves.toMatchObject({ provider: "google" })
  })
  it("refuses another issuer, another audience, a different or missing nonce, and a foreign signature", async () => {
    await expect(verifyGoogle(sign({ ...ok, iss: "https://evil.example" }), ok.nonce)).rejects.toThrow(/Invalid Google ID token/)
    await expect(verifyGoogle(sign({ ...ok, aud: "other.apps.googleusercontent.com" }), ok.nonce)).rejects.toThrow(/Invalid Google ID token/)
    await expect(verifyGoogle(sign(ok), "another-nonce-0123456789")).rejects.toThrow(/nonce/)
    // The gateway always sends the authorization's nonce: a token without one is refused.
    await expect(verifyGoogle(sign({ ...ok, nonce: undefined }), ok.nonce)).rejects.toThrow(/nonce/)
    await expect(verifyGoogle(sign(ok, other.privateKey), ok.nonce)).rejects.toThrow(/Invalid Google ID token/)
  })
})
