import crypto from "crypto"
import { apnsPrivateKey } from "../push"

describe("APNs private key normalisation", () => {
  const { privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" })
  const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString()
  const body = pem.replace(/-----[^-]+-----/g, "").trim()
  const prev = process.env.APNS_PRIVATE_KEY
  afterAll(() => { process.env.APNS_PRIVATE_KEY = prev })
  it.each([["full PEM", pem], ["PEM with literal \\n", pem.replace(/\n/g, "\\n")], ["bare base64 body", body], ["body on one line", body.replace(/\s+/g, "")]])("accepts %s", (_n, v) => {
    process.env.APNS_PRIVATE_KEY = v
    expect(() => crypto.createPrivateKey(apnsPrivateKey())).not.toThrow()
  })
})
