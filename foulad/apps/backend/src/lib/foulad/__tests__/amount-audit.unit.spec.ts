import { AUDIT_COLUMNS, auditColumn, auditSql, exceedsPrecision, significantDecimals } from "../amount-audit"

describe("significantDecimals", () => {
  it.each([["12.500", 1], ["12.250", 2], ["1.0005", 4], ["3", 0], ["3.0", 0], ["0.001", 3], ["-1.25", 2], ["1e-7", 7], ["1.5e1", 0], ["", 0], ["abc", 0]])("%p -> %p", (t, n) => expect(significantDecimals(t)).toBe(n))
})

describe("exceedsPrecision (exact, string based)", () => {
  it("BHD 3 decimals", () => {
    expect(exceedsPrecision("1.005", "bhd")).toBe(false)
    expect(exceedsPrecision("4.030", "BHD")).toBe(false)
    expect(exceedsPrecision("1.0005", "bhd")).toBe(true)
  })
  it("2-decimal and 0-decimal currencies", () => {
    expect(exceedsPrecision("12.34", "sar")).toBe(false)
    expect(exceedsPrecision("12.340", "sar")).toBe(false)
    expect(exceedsPrecision("12.345", "usd")).toBe(true)
    expect(exceedsPrecision("500", "jpy")).toBe(false)
    expect(exceedsPrecision("500.5", "krw")).toBe(true)
  })
})

describe("auditColumn", () => {
  const col = { table: "price", column: "amount", currencyColumn: "currency_code" }
  it("counts over-precise stored amounts per currency without altering them", () => {
    const rows = [
      { currency: "bhd", amount: "1.005", n: 10 }, { currency: "bhd", amount: "1.0005", n: 2 },
      { currency: "sar", amount: "12.50", n: 5 }, { currency: "sar", amount: "12.505", n: 3 }, { currency: "sar", amount: "9.999", n: 1 },
      { currency: null, amount: "1.5", n: 1 }, { currency: "bhd", amount: null, n: 4 },
    ]
    const frozen = JSON.stringify(rows)
    const r = auditColumn(col, rows)
    expect(JSON.stringify(rows)).toBe(frozen)
    expect(r.total).toBe(22)
    expect(r.over_precision).toBe(6)
    expect(r.by_currency.bhd).toMatchObject({ decimals: 3, total: 12, over_precision: 2, examples: ["1.0005"] })
    expect(r.by_currency.sar).toMatchObject({ decimals: 2, total: 9, over_precision: 4, examples: ["12.505", "9.999"] })
    expect(r.by_currency["(none)"]).toMatchObject({ total: 1, over_precision: 0 })
  })
  it("caps examples", () => {
    const rows = Array.from({ length: 9 }, (_, i) => ({ currency: "usd", amount: `1.${100 + i}`, n: 1 }))
    expect(auditColumn(col, rows).by_currency.usd.examples).toHaveLength(5)
  })
})

describe("auditSql", () => {
  it("is a single read-only select per column", () => {
    for (const c of AUDIT_COLUMNS) {
      const q = auditSql(c)
      expect(q).toMatch(/^select /)
      expect(q).not.toMatch(/;|\b(insert|update|delete|drop|alter)\b/i)
      expect(q).toContain(`from ${c.table}`)
    }
  })
  it("includes the filter of fixed promotions only", () => {
    expect(auditSql(AUDIT_COLUMNS.find((c) => c.table === "promotion_application_method")!)).toContain("type = 'fixed'")
  })
})
