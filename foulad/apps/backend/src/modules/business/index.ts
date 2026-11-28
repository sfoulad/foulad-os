import { Module } from "@medusajs/framework/utils"
import BusinessModuleService from "./service"

export const BUSINESS_MODULE = "foulad_business"

export default Module(BUSINESS_MODULE, { service: BusinessModuleService })
