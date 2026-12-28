/**
 * #3104 review — two "Yes" taps (or a tap and the portal's Book button) racing
 * to book ONE order's label must book ONE waybill.
 */
jest.mock("../dropship-supplier", () => ({
  ...jest.requireActual("../dropship-supplier"),
  loadSupplierShipments: jest.fn(),
}))
jest.mock("../dropship-supplier-pay", () => ({
  ...jest.requireActual("../dropship-supplier-pay"),
  lockSupplierPayBestEffort: jest.fn(async () => ({ total: 59500 })),
}))
jest.mock("../seller-store-settlement", () => ({
  ...jest.requireActual("../seller-store-settlement"),
  syncStoreFeeLedger: jest.fn(async () => undefined),
}))
jest.mock("../dropship", () => ({
  ...jest.requireActual("../dropship"),
  ensureDropshipManualOption: jest.fn(async () => undefined),
}))
jest.mock("../dropship-buyer-email", () => ({ emailBuyerDropshipPreparing: jest.fn(async () => undefined) }))
jest.mock("../../workflows/orders/fulfillment-context", () => ({ ensureOrderFulfillment: jest.fn(async () => "ful_1") }))
jest.mock("../../workflows/orders/shiprocket-shipment", () => ({ createShiprocketShipmentForFulfillment: jest.fn() }))

import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { bookDropshipLabel } from "../dropship-maker-actions"
import { loadSupplierShipments } from "../dropship-supplier"
import { createShiprocketShipmentForFulfillment } from "../../workflows/orders/shiprocket-shipment"

const load = loadSupplierShipments as jest.Mock
const book = createShiprocketShipmentForFulfillment as jest.Mock

/** One order whose label state is the truth the code reads. */
const order = () => {
  let awb: string | null = null
  const view = () => ({
    order_id: "order_1",
    display_id: 1043,
    status: awb ? "label_booked" : "accepted",
    can_book: !awb,
    blocked_reason: null,
    ship_from: { location_id: "sloc_1", name: "Point" },
    shipment: awb ? { awb, fulfillment_id: "ful_1" } : null,
  })
  return { view, setAwb: (a: string) => (awb = a) }
}

/** A Postgres stand-in whose advisory locks really exclude, per key. */
const pgWithLocks = () => {
  const held = new Map<string, Promise<void>>()
  return {
    transaction: async (fn: (trx: any) => Promise<any>) => {
      let release = () => {}
      const trx = {
        raw: async (_sql: string, [key]: [string]) => {
          while (held.has(key)) await held.get(key)
          held.set(key, new Promise<void>((r) => (release = () => {
            held.delete(key)
            r()
          })))
        },
      }
      try {
        return await fn(trx)
      } finally {
        release()
      }
    },
  }
}

const containerWith = (pg: any) => ({
  resolve: (key: string) => {
    if (key === ContainerRegistrationKeys.PG_CONNECTION) return pg
    if (key === ContainerRegistrationKeys.QUERY) return { graph: async () => ({ data: [{ id: "p", admins: [{ email: "m@x" }] }] }) }
    throw new Error(`unexpected resolve ${key}`)
  },
})

describe("bookDropshipLabel books one waybill per order, however many callers race", () => {
  beforeEach(() => {
    load.mockReset()
    book.mockReset()
  })

  it("two concurrent calls: one books, the other is told 'already booked' with the AWB", async () => {
    const o = order()
    load.mockImplementation(async () => [o.view()])
    let calls = 0
    book.mockImplementation(async () => {
      calls++
      // The courier takes a moment; the waybill lands only when it answers.
      await new Promise((r) => setTimeout(r, 30))
      o.setAwb(`AWB${calls}`)
    })
    const c = containerWith(pgWithLocks())
    const body = { carrier: "delhivery", weight_grams: 900 }

    const results = await Promise.allSettled([
      bookDropshipLabel(c, "partner_1", "order_1", body),
      bookDropshipLabel(c, "partner_1", "order_1", body),
    ])

    expect(book).toHaveBeenCalledTimes(1)
    const ok = results.filter((r) => r.status === "fulfilled")
    const refused = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[]
    expect(ok).toHaveLength(1)
    expect(refused).toHaveLength(1)
    expect(String(refused[0].reason?.message)).toBe("A label is already booked for this order: AWB AWB1.")
  })

  it("different orders are not held up by each other's lock", async () => {
    const a = order()
    const b = order()
    load.mockImplementation(async (_c: any, _p: string, { orderId }: any) => [
      { ...(orderId === "order_b" ? b : a).view(), order_id: orderId },
    ])
    book.mockImplementation(async ({ orderId }: any) => {
      await new Promise((r) => setTimeout(r, 30))
      ;(orderId === "order_b" ? b : a).setAwb(`AWB-${orderId}`)
    })
    const c = containerWith(pgWithLocks())
    const body = { carrier: "delhivery", weight_grams: 900 }
    const results = await Promise.allSettled([
      bookDropshipLabel(c, "partner_1", "order_a", body),
      bookDropshipLabel(c, "partner_1", "order_b", body),
    ])
    expect(results.map((r) => r.status)).toEqual(["fulfilled", "fulfilled"])
    expect(book).toHaveBeenCalledTimes(2)
  })
})

import { claimConversationAsk } from "../dropship-whatsapp-actions"

describe("claimConversationAsk — two messages answering one ask: one wins", () => {
  const scopeWith = (store: { metadata: Record<string, any> }) => {
    const pg = pgWithLocks()
    const messaging = {
      retrieveMessagingConversation: async () => {
        await new Promise((r) => setTimeout(r, 10))
        return { id: "conv_1", metadata: { ...store.metadata } }
      },
      updateMessagingConversations: async ({ metadata }: any) => {
        await new Promise((r) => setTimeout(r, 10))
        store.metadata = metadata
      },
    }
    return {
      resolve: (k: string) =>
        k === ContainerRegistrationKeys.PG_CONNECTION ? pg : k === "messaging" ? messaging : (() => { throw new Error(k) })(),
    }
  }

  it("two concurrent claims of the same ask: exactly one true, and the ask is gone", async () => {
    const store = { metadata: { other: 1, pending_dropship_confirm: { order_id: "o", asked_at: "2026-12-28T10:00:00.000Z" } } }
    const scope = scopeWith(store)
    const out = await Promise.all([
      claimConversationAsk(scope, "conv_1", "pending_dropship_confirm", "2026-12-28T10:00:00.000Z"),
      claimConversationAsk(scope, "conv_1", "pending_dropship_confirm", "2026-12-28T10:00:00.000Z"),
    ])
    expect(out.filter(Boolean)).toHaveLength(1)
    expect(store.metadata).toEqual({ other: 1, pending_dropship_confirm: null })
  })

  it("an ask replaced by a newer one is not taken by the old message", async () => {
    const store = { metadata: { pending_dropship_confirm: { order_id: "o", asked_at: "2026-12-28T10:05:00.000Z" } } }
    expect(await claimConversationAsk(scopeWith(store), "conv_1", "pending_dropship_confirm", "2026-12-28T10:00:00.000Z")).toBe(false)
    expect(store.metadata.pending_dropship_confirm).not.toBeNull()
  })
})
