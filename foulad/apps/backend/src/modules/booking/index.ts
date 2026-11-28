import { Module } from "@medusajs/framework/utils"
import BookingModuleService from "./service"

export const BOOKING_MODULE = "foulad_booking"

export default Module(BOOKING_MODULE, { service: BookingModuleService })
