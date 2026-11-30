/** Stock store customer writes cannot set Sedra's server-owned metadata (sedra_* / foulad_*). */
import { reservedMetadataKeys, storeCustomerMetadataGuard } from "../store-customer-metadata-guard"
import middlewares from "../../../api/middlewares"

const run = (body: any) => {
  const res: any = { statusCode: 200, status(n: number) { this.statusCode = n; return this }, json(b: any) { this.body = b; return this } }
  const next = jest.fn()
  storeCustomerMetadataGuard({ body } as any, res, next)
  return { res, next }
}

describe("store customer metadata guard", () => {
  it("refuses sedra_qa_identity, sedra_tokens_valid_after and foulad_* keys (any case)", () => {
    for (const metadata of [{ sedra_qa_identity: true }, { sedra_tokens_valid_after: 0 }, { Foulad_x: 1 }, { ok: 1, SEDRA_account_notice: null }]) {
      const { res, next } = run({ first_name: "A", metadata })
      expect([res.statusCode, next.mock.calls.length]).toEqual([400, 0])
    }
  })
  it("lets ordinary writes and ordinary metadata through", () => {
    for (const body of [{ first_name: "A" }, { metadata: { favourite: "oud" } }, { metadata: null }, undefined]) {
      const { res, next } = run(body)
      expect([res.statusCode, next.mock.calls.length]).toEqual([200, 1])
    }
    expect(reservedMetadataKeys({ metadata: ["sedra_x"] })).toEqual([])
  })
  it("is registered on every stock store customer write route", () => {
    const routes = (middlewares as any).routes.filter((r: any) => r.middlewares?.includes(storeCustomerMetadataGuard))
    expect(routes.map((r: any) => [r.matcher, r.methods])).toEqual([
      ["/store/customers", ["POST"]], ["/store/customers/me", ["POST"]], ["/store/customers/me/addresses", ["POST"]], ["/store/customers/me/addresses/:address_id", ["POST"]],
    ])
  })
})
