import { partnerOrderEmailOperation } from "../partner-order-email"
import { producerRemindersOperation } from "../producer-reminders"

const ctx = (payload: any = {}): any => ({
  container: {},
  dataChain: { $trigger: { payload, timestamp: "" }, $accountability: {}, $env: {}, $last: null },
  flowId: "f",
  executionId: "e",
  operationId: "o",
  operationKey: "k",
})

describe("partner_order_email node", () => {
  it("reads the order and partner from the event by default", () => {
    expect(partnerOrderEmailOperation.type).toBe("partner_order_email")
    expect(partnerOrderEmailOperation.defaultOptions).toEqual({
      inventory_order_id: "{{ $trigger.payload.inventory_order_id }}",
      partner_id: "{{ $trigger.payload.partner_id }}",
    })
  })

  // Before anything is loaded or sent: an event without the ids fails the node, loudly.
  it("fails, and sends nothing, without the order or the partner", async () => {
    const options = partnerOrderEmailOperation.defaultOptions
    for (const payload of [{}, { inventory_order_id: "inv_order_01FAKE" }, { partner_id: "partner_01FAKE" }, { inventory_order_id: " ", partner_id: "partner_01FAKE" }]) {
      const res = await partnerOrderEmailOperation.execute(options, ctx(payload))
      expect(res.success).toBe(false)
      expect(res.error).toContain("needs the order and the partner")
    }
    expect((await partnerOrderEmailOperation.execute({}, ctx())).success).toBe(false)
  })
})

describe("producer_reminders node", () => {
  it("has no start date of its own", () => {
    expect(producerRemindersOperation.type).toBe("producer_reminders")
    expect(producerRemindersOperation.defaultOptions).toEqual({ start_date: "" })
  })
})
