jest.mock("../scope", () => ({ TenantScope: {}, tenantCategoryIds: jest.fn(), scopedProductIds: jest.fn(), assertScopedProduct: jest.fn(), assertScopedOrder: jest.fn(), vendorOrderShares: jest.fn(), vendorProductIds: jest.fn() }))
import { hasAtMostDecimals } from "../money-precision"
import { getCapability } from "../capabilities"
import { assertExpenseAmount } from "../expenses"

/** D13: three-decimal (BHD) amount validators accept every valid fee and still reject a fourth decimal. */

describe("hasAtMostDecimals", () => {
  it.each([1.005, 4.03, 0.001, 0, 1, 12.5, 999.999, 0.1 + 0.2 - 0.2, 1.1, 2.675, 1000, 8.2, 33.333, 1.015, 4.035])("accepts %p with 3 decimals", (n) => {
    expect(hasAtMostDecimals(n, 3)).toBe(true)
  })

  it.each([1.0005, 0.0005, 0.0015, 4.0301, 1.0001, 0.1234, 999.9995])("rejects %p with 3 decimals", (n) => {
    expect(hasAtMostDecimals(n, 3)).toBe(false)
  })

  it("treats negative values like positive ones (sign is the caller's rule)", () => {
    expect(hasAtMostDecimals(-1.005, 3)).toBe(true)
    expect(hasAtMostDecimals(-4.03, 3)).toBe(true)
    expect(hasAtMostDecimals(-1.0005, 3)).toBe(false)
  })

  it("holds for large amounts where double spacing is wider than the absolute tolerance", () => {
    expect(hasAtMostDecimals(99_999_999.999, 3)).toBe(true)
    expect(hasAtMostDecimals(100_000_000, 3)).toBe(true)
    expect(hasAtMostDecimals(12_345_678.901, 3)).toBe(true)
    expect(hasAtMostDecimals(99_999_999.9995, 3)).toBe(false)
    expect(hasAtMostDecimals(12_345_678.9015, 3)).toBe(false)
  })

  it("honours other precisions (USD 2, whole units 0)", () => {
    expect(hasAtMostDecimals(1.01, 2)).toBe(true)
    expect(hasAtMostDecimals(4.35, 2)).toBe(true)
    expect(hasAtMostDecimals(1.005, 2)).toBe(false)
    expect(hasAtMostDecimals(3, 0)).toBe(true)
    expect(hasAtMostDecimals(3.5, 0)).toBe(false)
  })

  it("rejects non-finite and non-number input", () => {
    expect(hasAtMostDecimals(NaN, 3)).toBe(false)
    expect(hasAtMostDecimals(Infinity, 3)).toBe(false)
    expect(hasAtMostDecimals(-Infinity, 3)).toBe(false)
    expect(hasAtMostDecimals("1.005" as any, 3)).toBe(false)
  })
})

describe("delivery options amount (BHD, 3 decimals)", () => {
  const create = getCapability("delivery.options.create")!
  const update = getCapability("delivery.options.update")!
  const base = { kind: "delivery", name: "Standard" }

  it.each([1.005, 4.03, 0.001, 0, 1, 2.5, 999.999, 1000])("create accepts a fee of %p", (amount) => {
    expect(create.input.safeParse({ ...base, amount }).success).toBe(true)
  })

  it.each([1.0005, 0.0005, 4.0301, -1, -0.001, 1000.001, 1001])("create rejects a fee of %p", (amount) => {
    expect(create.input.safeParse({ ...base, amount }).success).toBe(false)
  })

  it("update uses the same rule", () => {
    expect(update.input.safeParse({ id: "so_1", amount: 1.005 }).success).toBe(true)
    expect(update.input.safeParse({ id: "so_1", amount: 4.03 }).success).toBe(true)
    expect(update.input.safeParse({ id: "so_1", amount: 1.0005 }).success).toBe(false)
  })

  it("defaults to a free option", () => {
    const r: any = create.input.safeParse(base)
    expect(r.success && r.data.amount).toBe(0)
  })
})

describe("expense amount uses the same helper (BHD 3, USD 2)", () => {
  it("accepts 1.005 and 4.03 BHD, rejects 1.0005 BHD and 1.005 USD", () => {
    expect(assertExpenseAmount(1.005, "bhd")).toBe("1.005")
    expect(assertExpenseAmount(4.03, "bhd")).toBe("4.030")
    expect(assertExpenseAmount(0.001, "bhd")).toBe("0.001")
    expect(() => assertExpenseAmount(1.0005, "bhd")).toThrow(/At most 3 decimals/)
    expect(() => assertExpenseAmount(1.005, "usd")).toThrow(/At most 2 decimals/)
    expect(() => assertExpenseAmount(-1.005, "bhd")).toThrow(/more than zero/)
    expect(assertExpenseAmount(99_999_999.999, "bhd")).toBe("99999999.999")
  })
})
