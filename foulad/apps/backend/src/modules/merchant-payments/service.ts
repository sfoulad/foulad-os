import { MedusaService } from "@medusajs/framework/utils"
import { MerchantPaymentAccount } from "./models/account"
import { MerchantPaymentEvent } from "./models/event"
import { PaymentAttachment, PaymentRecord } from "./models/payment-record"

class MerchantPaymentsModuleService extends MedusaService({ MerchantPaymentAccount, MerchantPaymentEvent, PaymentRecord, PaymentAttachment }) {}

export default MerchantPaymentsModuleService
