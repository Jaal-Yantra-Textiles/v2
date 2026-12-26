import {
  isNetworkRoute,
  isStoreInstance,
  networkOnly,
  NOT_ON_THIS_STORE,
  storeInstanceRouteGuard,
} from "../instance-profile"
import tokenRefreshJob from "../../jobs/token-refresher"
import orderPlacedAccrueFee from "../../subscribers/order-placed-accrue-fee"

const ORIGINAL = process.env.JYT_INSTANCE_PROFILE
afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.JYT_INSTANCE_PROFILE
  else process.env.JYT_INSTANCE_PROFILE = ORIGINAL
})

// A container that fails the moment anything is resolved: a skipped handler
// must not touch it at all.
const explodingContainer = {
  resolve: (key: string) => {
    throw new Error(`resolved ${key}`)
  },
} as any

describe("instance profile (#343)", () => {
  it("is full unless JYT_INSTANCE_PROFILE=store", () => {
    delete process.env.JYT_INSTANCE_PROFILE
    expect(isStoreInstance()).toBe(false)
    process.env.JYT_INSTANCE_PROFILE = "STORE"
    expect(isStoreInstance()).toBe(false)
    process.env.JYT_INSTANCE_PROFILE = "store"
    expect(isStoreInstance()).toBe(true)
  })

  it("matches network routes by whole path segment", () => {
    expect(isNetworkRoute("/partners/designs")).toBe(true)
    expect(isNetworkRoute("/partners/designs/des_1/tasks?x=1")).toBe(true)
    expect(isNetworkRoute("/partners/production-runs")).toBe(true)
    expect(isNetworkRoute("/admin/crm/contacts")).toBe(true)
    expect(isNetworkRoute("/partners/designs-foo")).toBe(false)
    expect(isNetworkRoute("/partners/orders")).toBe(false)
    // #3062: the partner's balance with JYT is not a maker-network route.
    expect(isNetworkRoute("/partners/jyt-balance/topup")).toBe(false)
    expect(isNetworkRoute("/partners/stores/s_1/products")).toBe(false)
    expect(isNetworkRoute("/partners")).toBe(false)
    expect(isNetworkRoute("/store/designs")).toBe(false)
    expect(isNetworkRoute("/admin/orders")).toBe(false)
  })

  it("networkOnly runs the handler on JYT and skips it on a store", async () => {
    const handler = jest.fn(async (n: number) => n * 2)
    const wrapped = networkOnly(handler)
    expect(wrapped.name).toBe(handler.name)

    delete process.env.JYT_INSTANCE_PROFILE
    await expect(wrapped(2)).resolves.toBe(4)

    process.env.JYT_INSTANCE_PROFILE = "store"
    await expect(wrapped(2)).resolves.toBeUndefined()
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it("a wrapped job and subscriber touch nothing on a store instance", async () => {
    process.env.JYT_INSTANCE_PROFILE = "store"
    await expect(tokenRefreshJob(explodingContainer)).resolves.toBeUndefined()
    await expect(
      orderPlacedAccrueFee({ event: { data: { id: "order_1" } }, container: explodingContainer } as any)
    ).resolves.toBeUndefined()

    // …and on JYT the same job really runs (and so reaches the container).
    delete process.env.JYT_INSTANCE_PROFILE
    await expect(tokenRefreshJob(explodingContainer)).rejects.toThrow("resolved")
  })

  it("the guard answers 404 only for network routes on a store", () => {
    const run = (url: string) => {
      const res: any = { status: jest.fn(() => res), json: jest.fn(() => res) }
      const next = jest.fn()
      storeInstanceRouteGuard({ originalUrl: url } as any, res, next)
      return { res, next }
    }

    delete process.env.JYT_INSTANCE_PROFILE
    expect(run("/partners/designs").next).toHaveBeenCalled()

    process.env.JYT_INSTANCE_PROFILE = "store"
    const blocked = run("/partners/designs?limit=5")
    expect(blocked.next).not.toHaveBeenCalled()
    expect(blocked.res.status).toHaveBeenCalledWith(404)
    expect(blocked.res.json).toHaveBeenCalledWith({ type: "not_found", message: NOT_ON_THIS_STORE })
    expect(run("/partners/orders").next).toHaveBeenCalled()
  })
})
