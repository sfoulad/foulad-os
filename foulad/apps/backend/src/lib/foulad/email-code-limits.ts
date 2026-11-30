import crypto from "crypto"
import { FouladError } from "./errors"
import { kvCount, kvIncr } from "./onboarding/kv"

/**
 * Abuse limits for email sign-in codes (shoppers "cust" and merchant accounts "app"), on top of the per-IP route
 * limit and the 30-second resend wait in startEmailSignIn. They apply only to codes that are really emailed (test
 * credentials are exempt) and use the shared cache (Redis in production), so they hold across processes.
 *
 * - Per address: at most 5 codes per hour and 10 per day. Stops mail-bombing one inbox from many IPs and keeps a
 *   single address from draining the provider quota.
 * - Per address: at most 15 wrong codes per day, across codes. Each new code resets the 5-attempt counter of the
 *   previous one, so without this an attacker could keep asking for new codes and guess indefinitely.
 * - Whole deployment: SEDRA_EMAIL_DAILY_BUDGET codes per day (default 500). Keeps a flood under the provider's daily
 *   quota (Resend free: 100 per day; Cloudflare: account quota) so it does not lock everyone out, and caps cost.
 *
 * Counters are fixed windows and not atomic (get then set), so a burst can pass a limit by a few; that is accepted.
 */
type C = any
type Env = Record<string, string | undefined>
const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex")
export const EMAIL_CODE_LIMITS = { perHour: 5, perDay: 10, failuresPerDay: 15, defaultDailyBudget: 500 }

const dailyBudget = (env: Env) => {
  const n = Number(env.SEDRA_EMAIL_DAILY_BUDGET)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : EMAIL_CODE_LIMITS.defaultDailyBudget
}
const day = () => new Date().toISOString().slice(0, 10)
const limited = (reason: string, message: string, retryMs: number) => new FouladError("rate_limited", message, { reason, retry_after_ms: retryMs })

/** Checks and counts one code about to be emailed. Throws rate_limited when a limit is reached (nothing is sent). */
export async function emailCodeSendAllowed(c: C, ns: string, email: string, env: Env = process.env) {
  const a = sha(email)
  if ((await kvCount(c, `sedra:${ns}:otp:fail:${a}`)) >= EMAIL_CODE_LIMITS.failuresPerDay)
    throw limited("too_many_attempts", "Too many wrong codes for this address today. Try again tomorrow.", 24 * 3600_000)
  if ((await kvCount(c, `sedra:${ns}:otp:h:${a}`)) >= EMAIL_CODE_LIMITS.perHour)
    throw limited("address_hourly_limit", "Too many codes for this address. Try again in an hour.", 3600_000)
  if ((await kvCount(c, `sedra:${ns}:otp:d:${a}`)) >= EMAIL_CODE_LIMITS.perDay)
    throw limited("address_daily_limit", "Too many codes for this address today. Try again tomorrow.", 24 * 3600_000)
  const global = `sedra:otp:budget:${day()}`
  if ((await kvCount(c, global)) >= dailyBudget(env))
    throw limited("daily_budget_reached", "Sign-in codes are temporarily unavailable. Try again later or use another sign-in method.", 3600_000)
  await kvIncr(c, `sedra:${ns}:otp:h:${a}`, 3600)
  await kvIncr(c, `sedra:${ns}:otp:d:${a}`, 24 * 3600)
  await kvIncr(c, global, 26 * 3600)
}

/** Refuses verification once an address had too many wrong codes today (before the code is even compared). */
export async function emailCodeVerifyAllowed(c: C, ns: string, email: string) {
  if ((await kvCount(c, `sedra:${ns}:otp:fail:${sha(email)}`)) >= EMAIL_CODE_LIMITS.failuresPerDay)
    throw new FouladError("unauthenticated", "Too many wrong codes for this address today. Try again tomorrow.", { reason: "too_many_attempts" })
}

export async function recordEmailCodeFailure(c: C, ns: string, email: string) {
  await kvIncr(c, `sedra:${ns}:otp:fail:${sha(email)}`, 24 * 3600)
}
