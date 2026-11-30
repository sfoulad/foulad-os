import { Modules } from "@medusajs/framework/utils"

/**
 * Identities reserved for the automated QA suites (foulad/tools/e2e). Distinct from every other reserved QA identity
 * (qa-sedra-app-* for Sedra-App, qa-sedra-owner-*, the QA reviewer, ...), so a suite's clean-up can never reach a
 * business or credential that another tester or app uses.
 */
export const QA_SUITE_PREFIX = "qa-sedra-suite-"
export const QA_SUITE_EMAIL = /^qa-sedra-suite-[a-z0-9-]{1,50}@example\.com$/
export const isQaSuiteIdentity = (email: unknown) => typeof email === "string" && QA_SUITE_EMAIL.test(email.toLowerCase())

/** Whether the user `userId` (e.g. an API client's created_by) is a QA suite identity. */
export async function isQaSuiteUser(c: any, userId: string | null | undefined) {
  if (!userId) return false
  const [u] = await c.resolve(Modules.USER).listUsers({ id: userId }, { take: 1 })
  return isQaSuiteIdentity(u?.email)
}
