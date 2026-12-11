import { minimalAdoptedCustomer } from "../minimal-customer"

describe("minimalAdoptedCustomer", () => {
  it("returns only id, email, first_name, last_name, phone", () => {
    const out = minimalAdoptedCustomer({
      id: "cus_1",
      email: "a@b.com",
      first_name: "Original",
      last_name: "Owner",
      phone: "+91",
      company_name: "Other Store Co",
      metadata: { secret: "x" },
      addresses: [{ id: "addr_1" }],
      groups: [{ id: "cusgroup_1" }],
      has_account: true,
      created_by: "user_1",
    })
    expect(out).toEqual({
      id: "cus_1",
      email: "a@b.com",
      first_name: "Original",
      last_name: "Owner",
      phone: "+91",
    })
  })

  it("fills missing fields with null", () => {
    expect(minimalAdoptedCustomer({ id: "cus_2" })).toEqual({
      id: "cus_2",
      email: null,
      first_name: null,
      last_name: null,
      phone: null,
    })
  })
})
