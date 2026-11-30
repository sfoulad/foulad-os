/** SFX-09: the Store delivery-options route never offers a vending machine's option as web delivery. */
import { deviceOptionIds, webDeliveryOptions } from "../store-delivery"

const opt = (id: string, enabled = true) => ({ id, kind: "delivery", name: id, enabled })

describe("web delivery options", () => {
  it("drops device options and disabled options, keeps the rest in order", () => {
    const options = [opt("so_standard"), opt("so_vend_qatm"), opt("so_off", false), opt("so_pickup")]
    expect(webDeliveryOptions(options, ["so_vend_qatm"]).map((o) => o.id)).toEqual(["so_standard", "so_pickup"])
  })

  it("reads each device's option id from its record, scoped to the business", async () => {
    const calls: any[] = []
    const container = { resolve: () => ({ listDevices: async (filter: any, cfg: any) => { calls.push({ filter, cfg }); return [{ id: "dev_1", config: { shipping_option_id: "so_vend_1" } }, { id: "dev_2", config: {} }, { id: "dev_3", config: null }] } }) }
    expect(await deviceOptionIds(container, "ten_1")).toEqual(["so_vend_1"])
    expect(calls[0].filter).toEqual({ tenant_id: "ten_1" })
  })

  it("a business without devices keeps all enabled options", () => {
    expect(webDeliveryOptions([opt("a"), opt("b")], []).map((o) => o.id)).toEqual(["a", "b"])
  })
})
