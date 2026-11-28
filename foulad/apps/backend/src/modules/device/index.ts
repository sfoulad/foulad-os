import { Module } from "@medusajs/framework/utils"
import DeviceModuleService from "./service"

export const DEVICE_MODULE = "foulad_device"

export default Module(DEVICE_MODULE, { service: DeviceModuleService })
