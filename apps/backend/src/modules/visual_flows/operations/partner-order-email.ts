import { z } from "@medusajs/framework/zod"

import { OperationContext, OperationDefinition, OperationResult } from "./types"
import { interpolateVariables } from "./utils"

/**
 * partner_order_email — email one inventory order to the partner it was sent
 * to, with the private no-sign-in link (lib/partner-order-link.ts).
 *
 * Meant for the event `inventory_order_assigned_to_partner`, which only
 * "send to partner" emits: its payload carries both ids.
 *
 * Once per order and partner. A second run answers `already_sent` and sends
 * nothing, so a flow fired twice cannot mail twice.
 *
 * Output: `{ sent, reason?, link_id?, to? }`.
 */
export const partnerOrderEmailOptionsSchema = z.object({
  inventory_order_id: z.string(),
  partner_id: z.string(),
})

export const partnerOrderEmailOperation: OperationDefinition = {
  type: "partner_order_email",
  name: "Email the order to the partner",
  description:
    "Emails an inventory order to the partner it was sent to: the lines, the total, where to deliver, and Confirm / Cancel / Ship buttons that open the order with no sign-in. Goes once per order and partner. Use it after the trigger 'inventory_order_assigned_to_partner'.",
  icon: "envelope",
  category: "communication",
  optionsSchema: partnerOrderEmailOptionsSchema,
  defaultOptions: {
    inventory_order_id: "{{ $trigger.payload.inventory_order_id }}",
    partner_id: "{{ $trigger.payload.partner_id }}",
  },

  execute: async (options: any, context: OperationContext): Promise<OperationResult> => {
    try {
      const parsed = partnerOrderEmailOptionsSchema.parse(options ?? {})
      const id = (v: string) => String(interpolateVariables(v, context.dataChain) ?? "").trim()
      const inventory_order_id = id(parsed.inventory_order_id)
      const partner_id = id(parsed.partner_id)
      if (!inventory_order_id || !partner_id || inventory_order_id.includes("{{") || partner_id.includes("{{")) {
        return { success: false, error: "partner_order_email needs the order and the partner it was sent to" }
      }
      // Loaded when the node runs, not with the flow engine. `require`, not
      // `import("….js")`: that form only resolves in the built server, so the
      // node would fail in every test that runs a flow for real.
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { emailOrderToPartner } = require("../../../lib/partner-order-link") as typeof import("../../../lib/partner-order-link")
      const outcome = await emailOrderToPartner(context.container as any, { inventory_order_id, partner_id })
      return { success: true, data: outcome }
    } catch (error: any) {
      return { success: false, error: error?.message ?? "Failed to email the order", errorStack: error?.stack }
    }
  },
}
