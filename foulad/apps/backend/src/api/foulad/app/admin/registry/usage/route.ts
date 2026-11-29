import { appRoute } from "../../../_route"
import { registryUsage } from "../../../../../../lib/foulad/onboarding/business-registry"

/**
 * GET /sedra/app/admin/registry/usage — registry providers (enabled, mode, unit cost), live calls today and this
 * month, units used, provider balance when the provider offers a free balance check, and the configured limits.
 * Change the order and limits with POST /sedra/app/admin/onboarding/policy { key: "registry_providers" }.
 */
export const GET = appRoute({ superAdmin: true }, async (req) => registryUsage(req.scope))
