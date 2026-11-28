import { bucketOf } from "../reporting"

describe("report buckets", () => {
  const late = new Date("2026-03-31T22:30:00Z") // 01:30 on 1 April in Bahrain (UTC+3)
  it("uses the requested timezone's calendar", () => {
    expect(bucketOf(late, "day", "UTC")).toBe("2026-03-31")
    expect(bucketOf(late, "day", "Asia/Bahrain")).toBe("2026-04-01")
    expect(bucketOf(late, "month", "Asia/Bahrain")).toBe("2026-04")
    expect(bucketOf(late, "quarter", "UTC")).toBe("2026-Q1")
    expect(bucketOf(late, "quarter", "Asia/Bahrain")).toBe("2026-Q2")
    expect(bucketOf(new Date("2026-12-31T21:00:00Z"), "year", "Asia/Bahrain")).toBe("2027")
  })
  it("weeks start on Monday", () => {
    expect(bucketOf(new Date("2026-11-29T12:00:00Z"), "week", "UTC")).toBe("2026-11-23") // Sunday -> previous Monday
    expect(bucketOf(new Date("2026-11-30T00:00:00Z"), "week", "UTC")).toBe("2026-11-30")
  })
})
