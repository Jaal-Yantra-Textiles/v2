import { adminFulfilCarrierGuard, carrierBookedByProvider } from "../admin-fulfil-carrier-guard"

describe("carrierBookedByProvider", () => {
  it("names the carrier a provider books on its own", () => {
    expect(carrierBookedByProvider("delhivery_delhivery")).toBe("delhivery")
    expect(carrierBookedByProvider("dtdc_dtdc")).toBe("dtdc")
  })
  it("manual and empty book nothing", () => {
    expect(carrierBookedByProvider("manual_manual")).toBeNull()
    expect(carrierBookedByProvider("")).toBeNull()
    expect(carrierBookedByProvider(undefined)).toBeNull()
  })
})

/** Run the middleware against a fake scope; returns what next() got. */
async function run(opts: {
  body: Record<string, any>
  orderOptionIds?: string[]
  options: { id: string; name: string; provider_id: string }[]
  partnerFee: boolean
}) {
  const graph = jest.fn(async ({ entity, filters }: any) => {
    if (entity === "order") {
      return { data: [{ id: "order_1", shipping_methods: (opts.orderOptionIds ?? []).map((id) => ({ shipping_option_id: id })) }] }
    }
    if (entity === "shipping_option") {
      return { data: opts.options.filter((o) => filters.id.includes(o.id)) }
    }
    return { data: [] }
  })
  const scope = {
    resolve: (key: string) =>
      key === "query"
        ? { graph }
        : { findFeeForOrder: async () => (opts.partnerFee ? { id: "fee_1" } : null) },
  }
  const req: any = { params: { id: "order_1" }, body: opts.body, scope }
  let got: any = "not-called"
  await adminFulfilCarrierGuard()(req, {} as any, (e?: any) => {
    got = e
  })
  return got
}

const DELHIVERY = { id: "so_std", name: "Standard Shipping", provider_id: "delhivery_delhivery" }
const MANUAL = { id: "so_self", name: "Self-ship", provider_id: "manual_manual" }

describe("adminFulfilCarrierGuard", () => {
  it("refuses a partner order whose option books Delhivery (Neelkala #5026)", async () => {
    const err = await run({ body: { shipping_option_id: "so_std" }, options: [DELHIVERY], partnerFee: true })
    expect(err?.message).toMatch(/books Delhivery by itself/)
    expect(err?.message).toMatch(/allow_carrier_booking/)
  })

  it("refuses when no option is sent and the order's own method is a carrier", async () => {
    const err = await run({ body: {}, orderOptionIds: ["so_std"], options: [DELHIVERY], partnerFee: true })
    expect(err?.message).toMatch(/Standard Shipping/)
  })

  it("lets it through with additional_data.allow_carrier_booking", async () => {
    const err = await run({
      body: { shipping_option_id: "so_std", additional_data: { allow_carrier_booking: true } },
      options: [DELHIVERY],
      partnerFee: true,
    })
    expect(err).toBeUndefined()
  })

  it("lets a Self-ship (manual) option through", async () => {
    const err = await run({ body: { shipping_option_id: "so_self" }, options: [MANUAL], partnerFee: true })
    expect(err).toBeUndefined()
  })

  it("leaves our own (non-partner) orders alone", async () => {
    const err = await run({ body: { shipping_option_id: "so_std" }, options: [DELHIVERY], partnerFee: false })
    expect(err).toBeUndefined()
  })
})
