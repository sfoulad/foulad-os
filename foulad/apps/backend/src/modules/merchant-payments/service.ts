import { MedusaService } from "@medusajs/framework/utils"
import { MerchantPaymentAccount } from "./models/account"
import { MerchantPaymentEvent } from "./models/event"

class MerchantPaymentsModuleService extends MedusaService({ MerchantPaymentAccount, MerchantPaymentEvent }) {}

export default MerchantPaymentsModuleService
