import { Module } from "@medusajs/framework/utils"
import MerchantPaymentsModuleService from "./service"

export const MERCHANT_PAYMENTS_MODULE = "foulad_merchant_payments"

export default Module(MERCHANT_PAYMENTS_MODULE, { service: MerchantPaymentsModuleService })
