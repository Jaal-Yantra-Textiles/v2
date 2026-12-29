import { jsonSchema, tool } from "ai"

import { SELECTABLE_DOMAINS, toolsInDomains } from "../../api/partners/mcp/lib/tool-slice"
import { domainSop } from "../assistant-context/sops"
import type { McpToolDef } from "../mcp-core"

/**
 * `load_partner_tools` for Claude. The definitions themselves follow this
 * result (see withLoadedTools), so it does not repeat them as text.
 */
export const buildClaudeLoadTool = (enabled: McpToolDef[]) =>
  tool({
    description:
      "Load the tools for one or more partner domains when the tool you need is not currently available to you. " +
      `Valid domains: ${SELECTABLE_DOMAINS.join(", ")}. ` +
      "They become callable on your next step. Use this instead of telling the user something is impossible.",
    inputSchema: jsonSchema<{ domains: string[] }>({
      type: "object",
      properties: {
        domains: {
          type: "array",
          items: { type: "string", enum: [...SELECTABLE_DOMAINS] },
          description: "The partner domains to load tools for.",
        },
      },
      required: ["domains"],
      additionalProperties: false,
    }),
    execute: async ({ domains }) => {
      const guidance = (domains ?? []).map((d) => domainSop("partner", d)).filter(Boolean).join("\n\n")
      return {
        ok: true,
        domains: domains ?? [],
        loaded: toolsInDomains(domains ?? [], enabled).length,
        ...(guidance ? { guidance } : {}),
      }
    },
  })
