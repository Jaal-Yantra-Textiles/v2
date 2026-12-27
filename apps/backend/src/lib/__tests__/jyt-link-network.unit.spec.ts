import { jytSendsBuyersTo, recordNetworkStatus, sendsBuyers } from "../jyt-link-network"

function container(seed: any[] = []) {
  const rows = [...seed]
  const svc = {
    listLinkAccounts: jest.fn(async (f: any) => rows.filter((r) => r.partner_id === f.partner_id)),
    createLinkAccounts: jest.fn(async (d: any) => rows.push({ id: "lacc_new", ...d })),
    updateLinkAccounts: jest.fn(async (d: any) => Object.assign(rows.find((r) => r.id === d.id), d)),
  }
  return { c: { resolve: () => svc } as any, svc, rows }
}

const now = new Date("2026-12-27T12:00:00Z")

describe("sendsBuyers", () => {
  it("only to a store reporting sales and heard from in the last 3 days", () => {
    expect(sendsBuyers({ network_report_sales: true, network_reported_at: "2026-12-26T12:00:00Z" }, now)).toBe(true)
    expect(sendsBuyers({ network_report_sales: false, network_reported_at: "2026-12-27T11:00:00Z" }, now)).toBe(false)
    expect(sendsBuyers({ network_report_sales: true, network_reported_at: "2026-12-23T12:00:00Z" }, now)).toBe(false)
    expect(sendsBuyers(null, now)).toBe(false)
  })
})

describe("recordNetworkStatus", () => {
  it("updates the seller's account, keeping its credit limit", async () => {
    const { c, rows } = container([{ id: "lacc_1", partner_id: "p1", credit_limit: 5000 }])
    await recordNetworkStatus(c, "p1", { share_products: true, report_sales: true }, now)
    expect(rows[0]).toMatchObject({ credit_limit: 5000, network_share_products: true, network_report_sales: true })
    expect(await jytSendsBuyersTo(c, "p1", now)).toBe(true)
  })
  it("makes a pay-first account for a store JYT has not heard from", async () => {
    const { c, svc } = container()
    await recordNetworkStatus(c, "p2", { share_products: false, report_sales: false }, now)
    expect(svc.createLinkAccounts).toHaveBeenCalledWith(expect.objectContaining({ partner_id: "p2", credit_limit: 0, network_report_sales: false }))
    expect(await jytSendsBuyersTo(c, "p2", now)).toBe(false)
  })
})
