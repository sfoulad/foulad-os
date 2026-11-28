import { z } from "zod"
import { ThemeTokens } from "../theme"

describe("theme tokens (storefront.content.update)", () => {
  it("accepts a partial set of colors", () => {
    expect(ThemeTokens.safeParse({ primary: "#112233" }).success).toBe(true)
  })
  it("rejects unknown tokens and non-hex values", () => {
    expect(ThemeTokens.safeParse({ primary: "red" }).success).toBe(false)
    expect(ThemeTokens.safeParse({ glow: "#112233" }).success).toBe(false)
  })
  it("publishes no required token list in JSON Schema", () => {
    expect((z.toJSONSchema(ThemeTokens, { target: "draft-2020-12", io: "input" }) as any).required).toBeUndefined()
  })
})
