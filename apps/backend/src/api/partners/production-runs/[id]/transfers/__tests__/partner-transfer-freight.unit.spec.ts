/**
 * #2949 (founder 2026-12-25) — a partner chooses who pays the freight on
 * their run's "Send onwards", with the same fields and refusals as admin.
 * Made-up values.
 */
const mockCreateTransfer = jest.fn(async (..._a: any[]) => ({ transfer_id: "gtrf_1", status: "draft" }))
jest.mock("../../../../../../workflows/production-runs/create-production-run-transfer", () => ({
  createProductionRunTransfer: (...a: any[]) => mockCreateTransfer(...a),
}))

import { POST } from "../route"
import { PRODUCTION_RUNS_MODULE } from "../../../../../../modules/production_runs"

const BILLING = {
  name: "Test Buyer",
  company: "Acme Textiles",
  consignor: "Test Weaver",
  address: "9 Loom Street",
  city: "Bhuj",
  state: "Gujarat",
  pincode: "370001",
  phone: "9111111111",
}

const RUN = {
  id: "prod_run_1",
  partner_id: "partner_1",
  send_to_kind: "customer",
  send_to_order_id: "order_1",
}

const req = (body: any, actor = "partner_1") =>
  ({
    params: { id: "prod_run_1" },
    auth_context: { actor_id: actor },
    body,
    scope: {
      resolve: (k: string) =>
        k === PRODUCTION_RUNS_MODULE
          ? { retrieveProductionRun: async () => RUN }
          : k === "fullfilled_orders"
            ? { listGoodsTransfers: async () => [] } // nothing sent yet: the piece cap allows the send
            : undefined,
    },
  }) as any

const res = () => {
  const r: any = {}
  r.status = jest.fn(() => r)
  r.json = jest.fn(() => r)
  return r
}

beforeEach(() => mockCreateTransfer.mockClear())

describe("POST /partners/production-runs/:id/transfers — freight", () => {
  it("passes freight_mode and billing_address to the transfer", async () => {
    await POST(req({ carrier: "delhivery", freight_mode: "fod", billing_address: BILLING }), res())
    expect(mockCreateTransfer).toHaveBeenCalledTimes(1)
    const input = mockCreateTransfer.mock.calls[0][1]
    expect(input).toMatchObject({
      productionRunId: "prod_run_1",
      toOrderId: "order_1",
      freightMode: "fod",
      billingAddress: BILLING,
      audience: "partner",
    })
  })

  it("leaves them out when not sent (freight on our account)", async () => {
    await POST(req({ carrier: "delhivery" }), res())
    const input = mockCreateTransfer.mock.calls[0][1]
    expect(input.freightMode).toBeUndefined()
    expect(input.billingAddress).toBeUndefined()
  })

  it("refuses an unknown freight option, before anything is created", async () => {
    await expect(POST(req({ carrier: "delhivery", freight_mode: "cash" }), res())).rejects.toThrow(
      "Invalid body"
    )
    expect(mockCreateTransfer).not.toHaveBeenCalled()
  })

  it("stays scoped to the partner's own run", async () => {
    await expect(
      POST(req({ freight_mode: "fod", billing_address: BILLING }, "partner_other"), res())
    ).rejects.toThrow("Production run prod_run_1 not found")
    expect(mockCreateTransfer).not.toHaveBeenCalled()
  })
})
