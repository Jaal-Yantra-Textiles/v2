import { z } from "@medusajs/framework/zod"

import { OperationContext, OperationDefinition, OperationResult } from "./types"
import { interpolateVariables } from "./utils"

/**
 * producer_reminders — one round of the five reminders to producers
 * (lib/producer-nudges.ts), as a flow node (founder, 2027-01-01: once a night,
 * from a visual flow).
 *
 * The node IS the only door: no job runs the reminders. The flow's Active
 * switch turns them on and off; its schedule is when they go.
 *
 * `start_date`: reminders are only for requests and fabric from that day on
 * (`2027-01-05` = that day in India). Empty, the `PRODUCER_NUDGES` setting is
 * read; with neither, the node sends nothing.
 *
 * Running it twice sends nothing more: every reminder has a fixed key.
 *
 * Output: `{ sent, keys }`: how many reminders went out for the first time.
 */
export const producerRemindersOptionsSchema = z.object({
  start_date: z.string().optional(),
})

export const producerRemindersOperation: OperationDefinition = {
  type: "producer_reminders",
  name: "Send producer reminders",
  description:
    "Sends the reminders to producers that are due now (fabric not picked, price not accepted, fabric reached the maker, price about to end, paid fabric with no place chosen): bell, phone and email. Pair it with a schedule trigger, once a night. Set the start date; without one it sends nothing. Running it again sends nothing twice.",
  icon: "bell-alert",
  category: "communication",
  optionsSchema: producerRemindersOptionsSchema,
  defaultOptions: { start_date: "" },

  execute: async (options: any, context: OperationContext): Promise<OperationResult> => {
    try {
      const parsed = producerRemindersOptionsSchema.parse(options ?? {})
      const start = parsed.start_date ? String(interpolateVariables(parsed.start_date, context.dataChain) ?? "").trim() : ""
      // Loaded when the node runs: the reminders pull in a lot the flow engine
      // does not need. `require`, not `import("….js")`: that form only
      // resolves in the built server and fails in a test that runs the flow.
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { runProducerNudges, nudgesSince } = require("../../../lib/producer-nudges") as typeof import("../../../lib/producer-nudges")
      const given = start || process.env.PRODUCER_NUDGES || ""
      if (!nudgesSince(given)) {
        return {
          success: true,
          data: { sent: 0, keys: [], off: given ? "The start date is not a date like 2027-01-05." : "No start date is set." },
        }
      }
      const keys = await runProducerNudges(context.container as any, new Date(), start || null)
      return { success: true, data: { sent: keys.length, keys } }
    } catch (error: any) {
      return { success: false, error: error?.message ?? "Failed to send producer reminders", errorStack: error?.stack }
    }
  },
}
