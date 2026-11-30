import jwt from "jsonwebtoken"
import { Modules } from "@medusajs/framework/utils"
import { FouladError } from "./errors"

/**
 * Shared step-up gate for shopper sessions.
 *
 * TODO(#77): PR #77 adds the authoritative version of this file (`requireStrongRecentSignIn(ctx)`, customer tokens
 * carrying `sedra_amr` and `auth_time`, 403 `step_up_required` with `methods`). This is a stub of that exact API so
 * that phone sign-in (ADR 0018, PR #80) builds on it instead of a parallel mechanism. When #77 merges, delete this file
 * and keep #77's; the call sites (shopper-phone/step-up.ts) do not change.
 *
 * Stub semantics: a session whose sign-in was a phone code (`sedra_amr: "phone"`, or a cookie session made with the
 * phone method) is not strong and gets 403 `step_up_required` with the `methods` that can step it up.
 * requireStrongRecentSignIn also needs the sign-in (`auth_time`) within the last 10 minutes (reason
 * `recent_auth_required`); requireStrongSignIn is the same without the recency rule.
 */
export type StepUpCtx = { scope: any; headers: Record<string, any>; auth_context?: any; customerId: string }
export type Amr = "email_code" | "google" | "apple" | "phone" | "emailpass"
export const AMR_OF_PROVIDER: Record<string, Amr> = { sedra_email: "email_code", sedra_google: "google", sedra_apple: "apple", sedra_phone: "phone", emailpass: "emailpass" }

export function tokenClaims(headers: Record<string, any>): any {
  const raw = String(headers?.authorization ?? "").replace(/^Bearer\s+/i, "")
  // The token was verified by the authenticate middleware; only its claims are read here.
  return raw ? (jwt.decode(raw) as any) ?? {} : {}
}

/** How this session signed in: the token's `sedra_amr`, else the sign-in method behind a cookie session. */
export async function sessionAmr(ctx: StepUpCtx): Promise<Amr | null> {
  const t = tokenClaims(ctx.headers)
  if (typeof t.sedra_amr === "string") return t.sedra_amr as Amr
  const ac = ctx.auth_context ?? {}
  const provider = t.auth_provider ?? ac.auth_provider
  if (provider) return AMR_OF_PROVIDER[provider] ?? null
  if (!ac.auth_identity_id) return null
  const ai = await ctx.scope.resolve(Modules.AUTH).retrieveAuthIdentity(ac.auth_identity_id, { relations: ["provider_identities"] }).catch(() => null)
  const p = ai?.provider_identities?.[0]?.provider
  return p ? AMR_OF_PROVIDER[p] ?? null : null
}

/** The methods that can step this account up: its own email code, Google or Apple; or add one; or support. */
export async function stepUpMethods(ctx: StepUpCtx): Promise<string[]> {
  const auth = ctx.scope.resolve(Modules.AUTH)
  const ais = await auth.listAuthIdentities({ app_metadata: { customer_id: ctx.customerId } } as any, { relations: ["provider_identities"], take: 50 }).catch(() => [])
  const have = [...new Set(ais.flatMap((a: any) => a.provider_identities ?? []).map((p: any) => AMR_OF_PROVIDER[p.provider]).filter((a: any) => a && a !== "phone" && a !== "emailpass"))] as string[]
  return have.length ? have : ["email_code", "google", "apple", "support"]
}

export const stepUpRequired = (methods: string[], extra: Record<string, unknown> = {}) =>
  new FouladError("forbidden", "Confirm it is you with your email, Google or Apple first", { reason: "step_up_required", methods, ...extra })

export async function requireStrongSignIn(ctx: StepUpCtx) {
  if ((await sessionAmr(ctx)) === "phone") throw stepUpRequired(await stepUpMethods(ctx))
}

export const RECENT_SIGN_IN_S = 600
export async function requireStrongRecentSignIn(ctx: StepUpCtx) {
  await requireStrongSignIn(ctx)
  const t = Number(tokenClaims(ctx.headers).auth_time)
  if (!Number.isFinite(t) || t <= 0 || Date.now() / 1000 - t > RECENT_SIGN_IN_S) {
    throw new FouladError("forbidden", "Please sign in again to continue", { reason: "recent_auth_required", max_age_minutes: RECENT_SIGN_IN_S / 60 })
  }
}
