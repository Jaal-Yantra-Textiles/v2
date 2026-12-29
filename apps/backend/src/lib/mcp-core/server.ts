/**
 * Shared MCP core — JSON-RPC server builder.
 *
 * Uses the low-level `Server` + `setRequestHandler` API (not the high-level
 * `McpServer.registerTool`) so tool input schemas stay as plain JSON Schema and
 * we avoid coupling to a specific zod version. Every tool is a loopback proxy
 * to a live route (see dispatch.ts / proxy.ts). The safety rails live in the
 * shared dispatcher, so the JSON-RPC endpoint and the in-app assistant behave
 * identically.
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js"
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js"
import type { McpContext, McpToolDef } from "./types"
import { mcpToolAnnotations, mcpToolTitle } from "./annotations"
import { dispatchMcpTool } from "./dispatch"
import {
  buildToolInputSchema,
  isDangerous,
  isSensitive,
  renderToolGuidance,
} from "./schema"
import { mcpScopeAllows, mcpToolTier } from "./tiers"

export type BuildMcpServerOptions = {
  /** MCP server identity, e.g. { name: "jyt-admin", version: "0.1.0" }. */
  serverInfo: { name: string; version: string }
  /** High-level usage instructions surfaced to MCP clients. */
  instructions: string
  /** Tools that act outside the account (`openWorldHint`). */
  openWorldTools?: ReadonlySet<string>
  /** Leave the injected `context` argument out of every schema. */
  omitContextArg?: boolean
}

const textResult = (text: string, isError = false) => ({
  content: [{ type: "text" as const, text }],
  ...(isError ? { isError: true } : {}),
})

/**
 * Build an MCP `Server` over a registry + context. Tools are filtered by the
 * context's write/dangerous flags so disabled tools never appear in
 * `tools/list` (and are refused at dispatch as a backstop).
 */
export function buildMcpServer(
  ctx: McpContext,
  tools: McpToolDef[],
  opts: BuildMcpServerOptions
): Server {
  const server = new Server(opts.serverInfo, {
    capabilities: { tools: {} },
    instructions: opts.instructions,
  })

  const writeEnabled = ctx.enableWrite !== false
  const dangerousEnabled = ctx.enableDangerous === true
  // Undefined = allowed, so an unscoped surface keeps every sensitive tool.
  const sensitiveEnabled = ctx.enableSensitive !== false
  // A ladder level, when the surface supplies one, decides visibility on its
  // own: it is strictly more expressive than the three flags, which can only
  // include or exclude a whole class (#1306). Surfaces that don't scope leave
  // it undefined and keep the flag behaviour exactly.
  const visibleTools = ctx.scopeLevel
    ? tools.filter((t) => mcpScopeAllows(ctx.scopeLevel!, mcpToolTier(t)))
    : tools.filter(
        (t) =>
          (writeEnabled || !t.write) &&
          (dangerousEnabled || !isDangerous(t)) &&
          (sensitiveEnabled || !isSensitive(t))
      )

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: visibleTools.map((t) => ({
      name: t.name,
      title: mcpToolTitle(t.name),
      annotations: mcpToolAnnotations(t, opts.openWorldTools),
      description:
        t.description +
        (isDangerous(t)
          ? " [dangerous: requires confirm:true AND a reason]"
          : isSensitive(t)
          ? " [sensitive: requires confirm:true]"
          : "") +
        renderToolGuidance(t),
      inputSchema: buildToolInputSchema(t, { omitContext: opts.omitContextArg }),
    })),
  }))

  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const args = (req.params.arguments ?? {}) as Record<string, unknown>
    const result = await dispatchMcpTool(ctx, tools, req.params.name, args)
    return textResult(JSON.stringify(result, null, 2), !result.ok)
  })

  return server
}
