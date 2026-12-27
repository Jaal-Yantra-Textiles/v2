import { networkView, sendNetworkStatus, statusDue, switchesOf } from "../jyt-network"

jest.mock("../jyt-link", () => ({ isLinkConfigured: () => true, linkRequest: jest.fn() }))

function container(seed: any[] = []) {
  const rows = [...seed]
  const svc = {
    listJytNetworkSettings: jest.fn(async () => rows.slice(0, 1)),
    createJytNetworkSettings: jest.fn(async (d: any) => {
      const r = { id: "jnet_new", ...d }
      rows.push(r)
      return r
    }),
    updateJytNetworkSettings: jest.fn(async (d: any) => {
      const r = rows.find((x) => x.id === d.id)
      Object.assign(r, d)
      return r
    }),
  }
  return { c: { resolve: () => svc } as any, svc, rows }
}

describe("switches", () => {
  it("sharing off and reporting on by default", () => {
    expect(switchesOf({})).toEqual({ share_products: false, report_sales: true })
    expect(networkView(null, false)).toMatchObject({ linked: false, share_products: false, report_sales: true })
  })
  it("tells JYT when the switches changed or after 12 hours", () => {
    const now = new Date("2026-12-27T12:00:00Z")
    expect(statusDue({ share_products: true }, now)).toBe(true)
  })
})

describe("sendNetworkStatus", () => {
  it("makes the settings row, sends the switches, and stops repeating itself", async () => {
    const { c, svc, rows } = container()
    const request = jest.fn(async () => ({ recorded: true }))
    const now = new Date("2026-12-27T12:00:00Z")
    expect(await sendNetworkStatus(c, { request: request as any, now })).toMatchObject({ sent: true })
    expect(svc.createJytNetworkSettings).toHaveBeenCalledWith({ share_products: false, report_sales: true })
    expect((request.mock.calls[0] as any)[1].body).toEqual({ share_products: false, report_sales: true })
    // Nothing changed, an hour later: no second call.
    expect(await sendNetworkStatus(c, { request: request as any, now: new Date("2026-12-27T13:00:00Z") })).toMatchObject({ sent: false })
    // The seller switched reporting off: told straight away.
    rows[0].report_sales = false
    expect(await sendNetworkStatus(c, { request: request as any, now: new Date("2026-12-27T13:05:00Z") })).toMatchObject({ sent: true, report_sales: false })
    expect(request).toHaveBeenCalledTimes(2)
  })

  it("keeps the error for the seller instead of throwing", async () => {
    const { c, rows } = container([{ id: "jnet_1", share_products: true, report_sales: true }])
    const request = jest.fn(async () => {
      throw new Error("JYT unreachable")
    })
    expect(await sendNetworkStatus(c, { request: request as any })).toMatchObject({ sent: false, reason: "error" })
    expect(rows[0].last_error).toBe("JYT unreachable")
  })
})
