import { Module } from "@medusajs/framework/utils"
import AppRegistryModuleService from "./service"

export const APP_REGISTRY_MODULE = "foulad_app_registry"

export default Module(APP_REGISTRY_MODULE, { service: AppRegistryModuleService })
