jest.mock("../../helpers", () => ({
  tryGetPartnerStore: jest.fn().mockResolvedValue({ partner: { id: "p1" }, store: { id: "store_1" } }),
  getPartnerStore: jest.fn(),
}))

import { GET } from "../route"

describe("GET /partners/customers", () => {
  it("drops null rows from a store→customer link whose customer is gone", async () => {
    const graph = jest.fn().mockResolvedValue({
      data: [{ customers: [{ id: "cus_1", email: "a@x.com" }, null, { id: "cus_2", email: null }] }],
    })
    const req: any = { query: {}, scope: { resolve: () => ({ graph }) }, auth_context: {} }
    const json = jest.fn()
    await GET(req, { json } as any)
    const body = json.mock.calls[0][0]
    expect(body.customers.map((c: any) => c.id)).toEqual(["cus_1", "cus_2"])
    expect(body.count).toBe(2)
  })
})
