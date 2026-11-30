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

describe("Google web audiences (GOOGLE_WEB_AUDIENCES) need the bound nonce; the iOS client does not", () => {
  const WEB = "159424665790-web.apps.googleusercontent.com"
  const IOS = "159424665790-ios.apps.googleusercontent.com"
  const prev = { aud: process.env.GOOGLE_AUDIENCES, web: process.env.GOOGLE_WEB_AUDIENCES }
  let warn: jest.SpyInstance
  beforeAll(() => { process.env.GOOGLE_AUDIENCES = `${IOS}, ${WEB}`; process.env.GOOGLE_WEB_AUDIENCES = WEB })
  afterAll(() => { process.env.GOOGLE_AUDIENCES = prev.aud; process.env.GOOGLE_WEB_AUDIENCES = prev.web })
  beforeEach(() => { warn = jest.spyOn(console, "warn").mockImplementation(() => {}) })
  afterEach(() => warn.mockRestore())
  const web = { iss: "https://accounts.google.com", aud: WEB, azp: WEB, nonce: "bound-nonce-0123456789", email_verified: true }
  const ios = { iss: "https://accounts.google.com", aud: IOS, azp: IOS, email_verified: true }

  it("refuses a web-audience token posted without a nonce (no direct replay at Core)", async () => {
    await expect(verifyGoogle(sign(web))).rejects.toThrow(/nonce/)
    await expect(verifyGoogle(sign(web), "")).rejects.toThrow(/nonce/)
    await expect(verifyGoogle(sign({ ...web, nonce: undefined }))).rejects.toThrow(/nonce/)
  })
  it("refuses a web-audience token with the wrong nonce", async () => {
    await expect(verifyGoogle(sign(web), "another-nonce-0123456789")).rejects.toThrow(/nonce/)
    await expect(verifyGoogle(sign({ ...web, nonce: undefined }), web.nonce)).rejects.toThrow(/nonce/)
  })
  it("accepts a web-audience token with the bound nonce", async () => {
    await expect(verifyGoogle(sign(web), web.nonce)).resolves.toMatchObject({ provider: "google", subject: "user-1" })
  })
  it("requires the nonce when only the authorized party is the web client", async () => {
    await expect(verifyGoogle(sign({ ...ios, azp: WEB }))).rejects.toThrow(/nonce/)
  })
  it("still accepts an iOS-audience token without a nonce, as today", async () => {
    await expect(verifyGoogle(sign(ios))).resolves.toMatchObject({ provider: "google", subject: "user-1", emailVerified: true })
    await expect(verifyGoogle(sign({ ...ios, azp: undefined }))).resolves.toMatchObject({ provider: "google" })
  })
  it("leaves behaviour unchanged while GOOGLE_WEB_AUDIENCES is unset", async () => {
    delete process.env.GOOGLE_WEB_AUDIENCES
    try { await expect(verifyGoogle(sign(web))).resolves.toMatchObject({ provider: "google" }) }
    finally { process.env.GOOGLE_WEB_AUDIENCES = WEB }
  })
  it("refuses a token whose authorized party (azp) is not an allowed client", async () => {
    await expect(verifyGoogle(sign({ ...ios, azp: "999-foreign.apps.googleusercontent.com" }))).rejects.toThrow("Invalid Google ID token")
    await expect(verifyGoogle(sign({ ...web, azp: "999-foreign.apps.googleusercontent.com" }), web.nonce)).rejects.toThrow("Invalid Google ID token")
  })
})

describe("Rejected provider tokens never echo the library error (it names the configured audiences)", () => {
  const WEB = "159424665790-web.apps.googleusercontent.com"
  const prev = { g: process.env.GOOGLE_AUDIENCES, a: process.env.APPLE_AUDIENCES }
  let warn: jest.SpyInstance
  beforeAll(() => { process.env.GOOGLE_AUDIENCES = WEB; process.env.APPLE_AUDIENCES = "com.sedra.web,one.sedra.app" })
  afterAll(() => { process.env.GOOGLE_AUDIENCES = prev.g; process.env.APPLE_AUDIENCES = prev.a })
  beforeEach(() => { warn = jest.spyOn(console, "warn").mockImplementation(() => {}) })
  afterEach(() => warn.mockRestore())
  const messageOf = (p: Promise<unknown>) => p.then(() => { throw new Error("expected a rejection") }, (e: any) => String(e?.message))

  it("returns a fixed message for a wrong audience, issuer, signature or azp; details go to the server log only", async () => {
    const bad = [
      verifyGoogle(sign({ iss: "https://accounts.google.com", aud: "other.apps.googleusercontent.com" })),
      verifyGoogle(sign({ iss: "https://evil.example", aud: WEB })),
      verifyGoogle(sign({ iss: "https://accounts.google.com", aud: WEB }, other.privateKey)),
      verifyGoogle(sign({ iss: "https://accounts.google.com", aud: WEB, azp: "foreign" })),
    ]
    for (const p of bad) {
      const m = await messageOf(p)
      expect(m).toBe("Invalid Google ID token")
      expect(m).not.toMatch(/expected|apps\.googleusercontent|jwt|audience|issuer|signature/i)
    }
    const apple = await messageOf(verifyApple(sign({ iss: "https://appleid.apple.com", aud: "com.other.app", nonce: sha("raw-nonce") }), "raw-nonce"))
    expect(apple).toBe("Invalid Apple identity token")
    expect(apple).not.toMatch(/expected|com\.sedra\.web|one\.sedra\.app|jwt|audience/i)
    // The detail is logged server-side, without the token.
    const logged = warn.mock.calls.map((c) => String(c[0])).join("\n")
    expect(logged).toMatch(/audience invalid/)
    expect(logged).not.toMatch(/eyJ/)
  })
})
