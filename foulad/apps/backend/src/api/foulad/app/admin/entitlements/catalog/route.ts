import { appRoute } from "../../../_route"
import { entitlementCatalog, PLAN_CLASS_LABEL } from "../../../../../../lib/foulad/entitlement-catalog"

/**
 * GET /sedra/app/admin/entitlements/catalog — every entitlement key with kind (module | feature | limit), name {en, ar},
 * description, category, value_type (boolean | integer_or_unlimited: null = unlimited), bounds, availability,
 * enforcement (enforced | recorded | planned) and depends_on. Use it to build plan and custom-allowance editors.
 */
export const GET = appRoute({ superAdmin: true }, async () => ({ entitlements: entitlementCatalog(), plan_classifications: PLAN_CLASS_LABEL }))
