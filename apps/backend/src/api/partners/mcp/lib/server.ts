/**
 * Builds the Partner MCP server — thin wrapper over the shared mcp-core.
 *
 * The generic JSON-RPC server (tools/list + tools/call over a registry, with
 * the dry_run/confirm rails in the shared dispatcher) lives in `lib/mcp-core`.
 * This module supplies the Partner registry, server identity and instructions,
 * and stamps the "partner" surface.
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js"
import { buildMcpServer, isWithheldInDirectory } from "../../../../lib/mcp-core"
import { PARTNER_MCP_TOOLS } from "./registry"
import type { PartnerMcpContext } from "./dispatch"
import { PARTNER_OPEN_WORLD_TOOLS } from "./open-world"

const SERVER_INFO = { name: "jyt-partner", version: "0.1.0" } as const

const INSTRUCTIONS =
  "JYT Partner MCP — drive the partner portal via the Partner API. Tools cover " +
  "profile & persona/onboarding, UI layout personalization, and reads across " +
  "orders, products, stores, designs and inventory. All tools accept a " +
  "`dry_run` flag to preview the request (and, for writes, the current object) " +
  "without executing. Sensitive/destructive tools (deletes, resets) require an " +
  "explicit `confirm: true` — surface them to the user for approval rather than " +
  "confirming on their behalf. Start by calling get_partner_profile. For a job " +
  "that takes several steps (making a design, shipping an order, a quote, a " +
  "return, getting paid), call list_recipes and follow the one that fits."

export function buildPartnerMcpServer(
  ctx: PartnerMcpContext,
  opts: { directory?: boolean } = {}
): Server {
  // Withheld tools are left out of the list the server is built from, so a call
  // by name is refused too, not only hidden.
  const tools = opts.directory
    ? PARTNER_MCP_TOOLS.filter((t) => !isWithheldInDirectory(t.name))
    : PARTNER_MCP_TOOLS
  return buildMcpServer({ ...ctx, surface: "partner" }, tools, {
    serverInfo: SERVER_INFO,
    instructions: INSTRUCTIONS,
    openWorldTools: PARTNER_OPEN_WORLD_TOOLS,
    omitContextArg: opts.directory,
  })
}
