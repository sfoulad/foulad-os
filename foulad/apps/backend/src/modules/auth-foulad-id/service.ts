import crypto from "crypto"
import { AbstractAuthModuleProvider, MedusaError } from "@medusajs/framework/utils"
import type {
  AuthenticationInput,
  AuthenticationResponse,
  AuthIdentityProviderService,
} from "@medusajs/framework/types"
import jwt from "jsonwebtoken"

type Options = {
  issuer: string
  clientId: string
  clientSecret?: string
  callbackUrl: string
  scope?: string
}

type Discovery = {
  authorization_endpoint: string
  token_endpoint: string
  jwks_uri: string
  issuer: string
}

export function pkcePair() {
  const verifier = crypto.randomBytes(32).toString("base64url")
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url")
  return { verifier, challenge }
}

/**
 * Foulad ID auth provider: standard OAuth 2.0 authorization-code + PKCE with
 * OpenID Connect ID tokens. Independent Foulad code (it does not use Medusa's
 * Enterprise-licensed OIDC package). Enabled only when FOULAD_ID_ISSUER is set.
 * Not yet tested against the live Foulad ID server; see docs/identity.md.
 */
export default class FouladIdAuthProvider extends AbstractAuthModuleProvider {
  static identifier = "foulad-id"
  static DISPLAY_NAME = "Foulad ID"
  protected config_: Options
  private discovery_?: Discovery
  private jwks_: any

  static validateOptions(options: Record<string, any>) {
    for (const k of ["issuer", "clientId", "callbackUrl"]) {
      if (!options?.[k]) throw new Error(`Foulad ID: option ${k} is required`)
    }
  }

  constructor(container: any, options: Options) {
    // @ts-ignore
    super(...arguments)
    this.config_ = options
  }

  private async discovery(): Promise<Discovery> {
    if (this.discovery_) return this.discovery_
    const url = `${this.config_.issuer.replace(/\/$/, "")}/.well-known/openid-configuration`
    const res = await fetch(url)
    if (!res.ok) throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, `Foulad ID discovery failed (${res.status})`)
    this.discovery_ = (await res.json()) as Discovery
    return this.discovery_
  }

  async register(): Promise<AuthenticationResponse> {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Register through Foulad ID, then authenticate.")
  }

  async authenticate(
    req: AuthenticationInput,
    authIdentityService: AuthIdentityProviderService
  ): Promise<AuthenticationResponse> {
    const d = await this.discovery()
    const stateKey = crypto.randomBytes(32).toString("hex")
    const { verifier, challenge } = pkcePair()
    const nonce = crypto.randomBytes(16).toString("hex")
    const callback_url = (req.body as any)?.callback_url ?? this.config_.callbackUrl
    await authIdentityService.setState(stateKey, { callback_url, verifier, nonce })
    const u = new URL(d.authorization_endpoint)
    u.searchParams.set("response_type", "code")
    u.searchParams.set("client_id", this.config_.clientId)
    u.searchParams.set("redirect_uri", callback_url)
    u.searchParams.set("scope", this.config_.scope ?? "openid email profile")
    u.searchParams.set("state", stateKey)
    u.searchParams.set("nonce", nonce)
    u.searchParams.set("code_challenge", challenge)
    u.searchParams.set("code_challenge_method", "S256")
    return { success: true, location: u.toString() }
  }

  async validateCallback(
    req: AuthenticationInput,
    authIdentityService: AuthIdentityProviderService
  ): Promise<AuthenticationResponse> {
    const q = (req.query ?? {}) as Record<string, string>
    if (q.error) return { success: false, error: String(q.error) }
    if (!q.code) return { success: false, error: "No code provided" }
    const state = (await authIdentityService.getState(q.state)) as any
    if (!state) return { success: false, error: "No state provided, or session expired" }
    const d = await this.discovery()
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code: q.code,
      redirect_uri: state.callback_url,
      client_id: this.config_.clientId,
      code_verifier: state.verifier,
    })
    if (this.config_.clientSecret) body.set("client_secret", this.config_.clientSecret)
    const tokenRes = await fetch(d.token_endpoint, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
    })
    if (!tokenRes.ok) return { success: false, error: `Token exchange failed (${tokenRes.status})` }
    const tokens = (await tokenRes.json()) as any
    const claims = await this.verifyIdToken(tokens.id_token, d, state.nonce)
    const entity_id = String(claims.sub)
    let authIdentity
    try {
      authIdentity = await authIdentityService.retrieve({ entity_id })
    } catch (e: any) {
      if (e.type !== MedusaError.Types.NOT_FOUND) throw e
      authIdentity = await authIdentityService.create({
        entity_id,
        user_metadata: { email: claims.email, name: claims.name },
      })
    }
    return { success: true, authIdentity }
  }

  private async verifyIdToken(idToken: string, d: Discovery, nonce: string): Promise<any> {
    if (!idToken) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Missing id_token")
    if (!this.jwks_) {
      const jwksClient = require("jwks-rsa")
      this.jwks_ = jwksClient({ jwksUri: d.jwks_uri, cache: true, rateLimit: true })
    }
    const getKey = (header: any, cb: any) =>
      this.jwks_.getSigningKey(header.kid, (err: any, key: any) => cb(err, key?.getPublicKey()))
    const claims: any = await new Promise((resolve, reject) =>
      jwt.verify(
        idToken,
        getKey,
        { algorithms: ["RS256", "ES256"], audience: this.config_.clientId, issuer: d.issuer },
        (err, decoded) => (err ? reject(err) : resolve(decoded))
      )
    )
    if (claims.nonce !== nonce) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Invalid nonce")
    return claims
  }
}
