import { Module } from "@medusajs/framework/utils"
import AppAccessModuleService from "./service"

export const APP_ACCESS_MODULE = "foulad_app_access"
export default Module(APP_ACCESS_MODULE, { service: AppAccessModuleService })
