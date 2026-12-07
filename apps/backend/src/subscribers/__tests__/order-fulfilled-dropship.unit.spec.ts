const mockReconcile = jest.fn()
jest.mock("../../lib/reconcile-provenance-runs", () => ({
  reconcileProvenanceRunsForOrderLines: (...args: any[]) => mockReconcile(...args),
}))
jest.mock("../../workflows/email/send-notification-email", () => ({
  sendOrderFulfillmentEmail: jest.fn(),
}))
jest.mock("../../workflows/email/workflows/send-partner-order-email", () => ({
  sendPartnerOrderFulfilledWorkflow: jest.fn(),
}))

import handler from "../order-fullfilled"

const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() }

function containerWith(locationMetadata: Record<string, unknown> | null) {
  const graph = jest.fn(async ({ entity }: any) => {
    if (entity === "fulfillment") {
      return {
        data: [{ id: "ful_1", location_id: "sloc_1", items: [{ line_item_id: "ordli_1" }] }],
      }
    }
    if (entity === "stock_location") {
      return { data: [{ id: "sloc_1", metadata: locationMetadata }] }
    }
    return { data: [] }
  })
  return {
    resolve: (key: string) => (key === "logger" ? logger : { graph }),
  } as any
}

const event = { data: { order_id: "order_1", fulfillment_id: "ful_1", no_notification: true } }

describe("order.fulfillment_created — provenance runs (#2732)", () => {
  beforeEach(() => mockReconcile.mockReset())

  it("mints no run when the fulfilment ships from a maker's drop-ship point", async () => {
    await handler({
      event,
      container: containerWith({ dropship_supplier_partner_id: "partner_maker" }),
    } as any)
    expect(mockReconcile).not.toHaveBeenCalled()
  })

  it("still reconciles a fulfilment from the seller's own location", async () => {
    await handler({ event, container: containerWith({}) } as any)
    expect(mockReconcile).toHaveBeenCalledTimes(1)
    expect(mockReconcile.mock.calls[0][1]).toEqual({ orderId: "order_1", lineItemIds: ["ordli_1"] })
  })
})
