import { describeCatalogue } from "../../../../lib/storefront-shell"
import { isSensitive } from "../../../../lib/mcp-core"
import { PARTNER_MCP_TOOLS } from "../../mcp/lib/registry"
import {
  applyShellOpsSchema,
  publishShellSchema,
  restoreShellSchema,
} from "../shell/validators"

/**
 * The partner's assistant reaches the store shell through these tools and no
 * others. This pins the contract a model depends on, so a later edit cannot
 * quietly drop a field, un-gate publish or leave a core error pointing at a
 * tool that does not exist.
 */
const SHELL_TOOLS = [
  "get_storefront_shell",
  "describe_storefront_shell",
  "describe_storefront_styles",
  "list_storefront_media",
  "list_storefront_products",
  "list_storefront_collections",
  "apply_storefront_shell_ops",
  "publish_storefront_shell",
  "list_storefront_shell_versions",
  "get_storefront_shell_version",
  "restore_storefront_shell_version",
]

const tool = (name: string) => {
  const found = PARTNER_MCP_TOOLS.filter((t) => t.name === name)
  expect([name, found.length]).toEqual([name, 1])
  return found[0]
}

describe("partner store shell tools", () => {
  it("are exactly these, each once, all on the partner's own shell routes", () => {
    const onShell = PARTNER_MCP_TOOLS.filter((t) => t.path?.startsWith("/partners/storefront/shell"))
    expect(onShell.map((t) => t.name).sort()).toEqual([...SHELL_TOOLS].sort())
    for (const t of onShell) {
      // No tool takes a website or partner id: the route takes it from the session.
      expect(Object.keys(t.inputSchema.properties ?? {})).not.toEqual(
        expect.arrayContaining(["website_id"])
      )
      expect(JSON.stringify(t.inputSchema)).not.toMatch(/partner_id|website_id|domain/)
    }
  })

  it("only three write, and only publish reaches the live shop, behind confirm", () => {
    const writes = SHELL_TOOLS.filter((n) => tool(n).write)
    expect(writes.sort()).toEqual([
      "apply_storefront_shell_ops",
      "publish_storefront_shell",
      "restore_storefront_shell_version",
    ])
    expect(isSensitive(tool("publish_storefront_shell"))).toBe(true)
    expect(isSensitive(tool("apply_storefront_shell_ops"))).toBe(false)
    expect(isSensitive(tool("restore_storefront_shell_version"))).toBe(false)
    expect(tool("publish_storefront_shell").description).toMatch(/never on your own judgment/)
    for (const name of SHELL_TOOLS) {
      const t = tool(name)
      expect([name, t.method ?? "GET"]).toEqual([name, t.write ? "POST" : "GET"])
    }
  })

  it("every write forwards exactly what its route accepts", () => {
    const keys = (schema: any) => Object.keys(schema.shape).sort()
    expect([...tool("apply_storefront_shell_ops").bodyParams!].sort()).toEqual(keys(applyShellOpsSchema))
    expect([...tool("publish_storefront_shell").bodyParams!].sort()).toEqual(keys(publishShellSchema))
    expect([...tool("restore_storefront_shell_version").bodyParams!].sort()).toEqual(keys(restoreShellSchema))
  })

  it("rehearses with `preview`, which reaches the route, not `dry_run`, which does not", () => {
    const apply = tool("apply_storefront_shell_ops")
    expect(apply.bodyParams).toContain("preview")
    expect(apply.bodyParams).not.toContain("dry_run")
    expect(apply.inputSchema.properties.preview.description).toMatch(/not dry_run/)
    expect(apply.inputSchema.required).toEqual(["based_on", "ops"])
  })

  it("changes made through the tools are recorded as the assistant's", () => {
    expect(tool("apply_storefront_shell_ops").defaultQuery).toEqual({ via: "assistant" })
    expect(tool("restore_storefront_shell_version").defaultQuery).toEqual({ via: "assistant" })
  })

  it("every tool the catalogue and the core errors name really exists", () => {
    const text = JSON.stringify(describeCatalogue())
    const named = new Set(text.match(/\b(?:get|list|describe|apply|publish|restore)_storefront_[a-z_]+/g) ?? [])
    expect(named.size).toBeGreaterThanOrEqual(4)
    for (const name of named) tool(name)
    for (const name of Object.keys((describeCatalogue() as any).read_tools ?? {})) tool(name)
  })
})
