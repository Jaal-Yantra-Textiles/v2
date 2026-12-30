import { adminUpdatePageBlockSchema } from "../../../partners/[id]/storefront/pages/validators"
import { ADMIN_MCP_TOOLS } from "../registry"

/**
 * A page made in a partner's Pages section could be read by nobody and
 * corrected by nobody through the admin tools: the shell tools do not see it
 * and refuse its address. A wrong claim stayed on a live page because of it.
 */
const tool = (name: string) => {
  const found = ADMIN_MCP_TOOLS.find((t) => t.name === name)
  if (!found) throw new Error(`tool ${name} is not registered`)
  return found
}

describe("partner website page tools", () => {
  it("reads freely and writes only behind confirm", () => {
    expect(tool("list_partner_storefront_pages").write).toBeFalsy()
    expect(tool("list_partner_storefront_page_blocks").write).toBeFalsy()
    expect(tool("update_partner_storefront_page_block").sensitive).toBe(true)
    expect(tool("upload_partner_storefront_media").sensitive).toBe(true)
  })

  it("warns that a page has no draft, and points at the edit that keeps videos", () => {
    const t = tool("update_partner_storefront_page_block")
    expect(t.description).toMatch(/LIVE at once/)
    expect(t.description).toMatch(/replace_text/)
  })
})

describe("the block edit's body", () => {
  const ok = (b: unknown) => adminUpdatePageBlockSchema.safeParse(b).success
  it("takes one kind of text change, and never a new type or page", () => {
    expect(ok({ replace_text: [{ find: "old words", replace: "new words" }] })).toBe(true)
    expect(ok({ content: { title: "About" } })).toBe(true)
    expect(ok({ status: "Inactive" })).toBe(true)
    expect(ok({})).toBe(false)
    expect(ok({ content: { title: "a" }, replace_text: [{ find: "old words", replace: "" }] })).toBe(false)
    expect(ok({ type: "Hero" })).toBe(false)
    expect(ok({ page_id: "other" })).toBe(false)
  })
})
