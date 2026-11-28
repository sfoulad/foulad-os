import { appRoute } from "../_route"
import { INDUSTRIES, INDUSTRY_SUGGESTIONS, MODULES, MODULE_CATEGORY } from "../../../../lib/foulad/business-modules"

/** GET /sedra/app/modules — module catalog (with honest status), industries and onboarding suggestions. */
export const GET = appRoute({}, async () => ({
  modules: MODULES.map((m) => ({ id: m.id, name: m.name, description: m.description, status: m.status, requires: m.requires ?? [], screens: m.screens, sales_channels: m.sales_channels, category: MODULE_CATEGORY[m.id] ?? "other", availability: m.status, depends_on: m.requires ?? [], operations: m.status === "planned" ? [] : ["enable", "disable"] })),
  industries: INDUSTRIES,
  suggestions: INDUSTRY_SUGGESTIONS,
  note: "Industry is descriptive only. What a business can do is decided by enabled modules and its entitlements.",
}))
