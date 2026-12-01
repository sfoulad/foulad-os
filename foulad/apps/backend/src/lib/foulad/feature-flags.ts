/**
 * Release flags for functionality that is not finished: unset means off. With every flag unset an ordinary business
 * sees no new capability, scope or background work (owner's standing rule; living-office-contracts.md §10).
 * - SEDRA_BUSINESS_WORKSPACE: the Business Workspace capabilities (memory.*), the memory:read / memory:write scopes,
 *   and the workspace housekeeping job.
 * - SEDRA_LIVING_OFFICE: the Living Office capabilities (office.*, except the specialist personalisation already on
 *   main), its commerce-event subscriber and lifecycle job. Even when set, a business is served only after its
 *   activation (native-ai/control.ts officeActivated).
 * - SEDRA_CAMPAIGNS: the Commerce Calendar and campaign capabilities (calendar.*, campaigns.*), their app routes, the
 *   campaign overlay in /store/sedra/site and the sedra-campaigns job. No AI cost.
 */
export type FeatureFlag = "business_workspace" | "living_office" | "campaigns"

const ENV: Record<FeatureFlag, string> = { business_workspace: "SEDRA_BUSINESS_WORKSPACE", living_office: "SEDRA_LIVING_OFFICE", campaigns: "SEDRA_CAMPAIGNS" }

export function featureEnabled(f: FeatureFlag, env: NodeJS.ProcessEnv = process.env): boolean {
  return /^(1|true|on|yes)$/i.test(String(env[ENV[f]] ?? "").trim())
}

export const featureEnv = (f: FeatureFlag) => ENV[f]
