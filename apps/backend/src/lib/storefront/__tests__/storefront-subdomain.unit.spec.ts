import { storefrontSubdomain } from "../storefront-subdomain"

describe("storefrontSubdomain", () => {
  it("drops the internal partner_ prefix and underscores", () => {
    expect(storefrontSubdomain("partner_chittaranjan-sai")).toBe("chittaranjan-sai")
    expect(storefrontSubdomain("ielo_craft")).toBe("ielo-craft")
  })

  it("turns dots, spaces and other characters into single dashes", () => {
    expect(storefrontSubdomain("Jayruparam and sons ")).toBe("jayruparam-and-sons")
    expect(storefrontSubdomain("gof.asia")).toBe("gof-asia")
    expect(storefrontSubdomain("--A__B--")).toBe("a-b")
  })

  it("keeps a valid handle unchanged and caps at 63 characters", () => {
    expect(storefrontSubdomain("gof-asia")).toBe("gof-asia")
    const long = storefrontSubdomain("a".repeat(70))
    expect(long).toHaveLength(63)
    expect(storefrontSubdomain("")).toBe("")
  })
})
