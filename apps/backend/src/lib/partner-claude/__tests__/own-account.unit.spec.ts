import { findOwnClaudeRow } from "../provider"

const row = (id: string, over: any = {}) => ({
  id,
  category: "ai",
  status: over.status ?? "active",
  metadata: { partner_id: over.partner ?? "partner_a", ...(over.isDefault ? { default_at: "2026-12-20T10:00:00.000Z" } : {}) },
  api_config: { provider: over.provider ?? "anthropic" },
})
const pick = async (rows: any[]) =>
  (await findOwnClaudeRow({ resolve: () => ({ listSocialPlatforms: async () => rows }) }, "partner_a"))?.id

describe("which of the partner's own Claude accounts answers", () => {
  it("the default one, wherever it is in the list", async () => {
    expect(await pick([row("one"), row("two", { isDefault: true }), row("three")])).toBe("two")
  })
  it("a lone account needs no mark", async () => {
    expect(await pick([row("old")])).toBe("old")
  })
  it("a default that is switched off gives way to a working one", async () => {
    expect(await pick([row("off", { isDefault: true, status: "inactive" }), row("on")])).toBe("on")
  })
  it("never another partner's, nor another service's, even marked default", async () => {
    expect(await pick([row("b", { partner: "partner_b", isDefault: true }), row("x", { provider: "openai", isDefault: true })])).toBeUndefined()
  })
})
