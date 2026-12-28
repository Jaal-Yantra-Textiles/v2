import { updateStoresWorkflow } from "@medusajs/medusa/core-flows"

import { makeGraph, STORE_A } from "../../../lib/__tests__/partner-store-defaults.fixture"
import { POST as updateStore } from "../stores/[id]/route"
import { validatePartnerStoreAccess } from "../helpers"

jest.mock("../helpers", () => ({ validatePartnerStoreAccess: jest.fn() }))
jest.mock("@medusajs/medusa/core-flows", () => ({ updateStoresWorkflow: jest.fn() }))
jest.mock("../../../links/partner-region", () => ({
  __esModule: true,
  default: { entryPoint: "partner_region" },
}))
jest.mock("../../../links/partner-stock-location", () => ({
  __esModule: true,
  default: { entryPoint: "partner_stock_location" },
}))

/**
 * `POST /partners/stores/:id` runs the rule in `src/lib/partner-store-defaults.ts`
 * BEFORE it writes: a refused default id means the store is not touched.
 */
const graph = makeGraph()
const scope = { resolve: () => ({ graph }) } as any
const run = jest.fn()

const request = (body: any) =>
  ({ auth_context: { actor_id: "partner_a" }, scope, params: { id: "store_a" }, body }) as any
const response = () => {
  const res: any = { status: jest.fn(() => res), json: jest.fn() }
  return res
}

beforeEach(() => {
  run.mockReset()
  run.mockResolvedValue({ result: [{ id: "store_a" }] })
  ;(updateStoresWorkflow as unknown as jest.Mock).mockReset()
  ;(updateStoresWorkflow as unknown as jest.Mock).mockReturnValue({ run })
  ;(validatePartnerStoreAccess as jest.Mock).mockResolvedValue({
    partner: { id: "partner_a" },
    store: { ...STORE_A },
  })
})

describe("POST /partners/stores/:id", () => {
  it("renames the store", async () => {
    const res = response()
    await updateStore(request({ name: "New name" }), res)
    expect(run).toHaveBeenCalledWith({
      input: { selector: { id: "store_a" }, update: { name: "New name" } },
    })
    expect(res.json).toHaveBeenCalledWith({ store: { id: "store_a" } })
  })

  it("saves the form's unchanged defaults and the partner's own region and location", async () => {
    const body = {
      name: "New name",
      default_sales_channel_id: "sc_a",
      default_region_id: "reg_a2",
      default_location_id: "loc_a2",
    }
    await updateStore(request(body), response())
    expect(run).toHaveBeenCalledWith({ input: { selector: { id: "store_a" }, update: body } })
  })

  it.each([
    [{ default_sales_channel_id: "sc_b" }],
    [{ default_sales_channel_id: "sc_missing" }],
    [{ default_region_id: "reg_b" }],
    [{ default_region_id: "reg_missing" }],
    [{ default_location_id: "loc_b" }],
    [{ default_location_id: "loc_missing" }],
  ])("refuses %p and writes nothing, not even the name sent with it", async (defaults) => {
    await expect(
      updateStore(request({ name: "New name", ...defaults }), response())
    ).rejects.toMatchObject({ type: "not_found" })
    expect(updateStoresWorkflow).not.toHaveBeenCalled()
    expect(run).not.toHaveBeenCalled()
  })
})
