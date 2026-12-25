process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || Buffer.alloc(32, 7).toString("base64")

const runComplete = jest.fn()
jest.mock("@medusajs/medusa/core-flows", () => ({
  completeCartWorkflow: () => ({ run: runComplete }),
}))

import { sealSecret } from "../../lib/secrets/secret-box"
import {
  inReconcileWindow,
  reconcilePendingPayuSessions,
  selectPendingPayuSessions,
  type PendingPayuSession,
} from "../reconcile-pending-payu-payments"

/**
 * The safety net places orders with nobody watching. It must only ask about
 * sessions 15 min – 48 h old, ask PayU with the RIGHT account (the partner's
 * row, or JYT's), and only complete — through the shared completePayuCart —
 * what PayU verifies as paid.
 */

const NOW = new Date("2026-12-25T12:00:00Z")
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString()

const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
const env = { PAYU_MERCHANT_KEY: "JYTKEY", PAYU_MERCHANT_SALT: "jyt-salt", PAYU_MODE: "live" }

function container(opts: { completed?: Set<string> } = {}) {
  const completed = opts.completed ?? new Set<string>()
  const orders = new Map<string, string>()
  const configs = [
    {
      id: "ppc_1",
      partner_id: "partner_1",
      provider_id: "pp_payu_payu",
      is_active: true,
      credentials: { merchant_key: "PKEY", merchant_salt_sealed: sealSecret("psalt"), mode: "test" },
    },
  ]
  const query = {
    graph: jest.fn(async ({ entity, filters }: any) => {
      if (entity === "cart") {
        return {
          data: [
            {
              id: filters.id,
              completed_at: completed.has(filters.id) ? NOW.toISOString() : null,
              payment_collection: { id: "pc", payment_sessions: [{ id: "ps", provider_id: "pp_payu_payu" }] },
            },
          ],
        }
      }
      if (entity === "order_cart") {
        const o = orders.get(filters.cart_id)
        return { data: o ? [{ order_id: o }] : [] }
      }
      return { data: [] }
    }),
  }
  const pg = { raw: jest.fn(async () => ({ rows: [] })) }
  runComplete.mockImplementation(async ({ input }: any) => {
    completed.add(input.id)
    orders.set(input.id, `order_${input.id}`)
    return { result: { id: `order_${input.id}` } }
  })
  return {
    resolve: (k: string) =>
      ({
        logger,
        query,
        __pg_connection__: pg,
        partner_payment_config: {
          listPartnerPaymentConfigs: async (f: any) =>
            configs.filter((r: any) => Object.entries(f).every(([k2, v]) => r[k2] === v)),
        },
      } as Record<string, any>)[k],
    pg,
  } as any
}

const row = (over: Partial<PendingPayuSession> = {}): PendingPayuSession => ({
  session_id: "payses_1",
  cart_id: "cart_1",
  amount: "1050",
  data: { txnid: "txn_1" },
  created_at: ago(30),
  ...over,
})

beforeEach(() => runComplete.mockReset())

describe("reconcile window", () => {
  it("15 min to 48 h old only", () => {
    expect(inReconcileWindow(ago(5), NOW)).toBe(false) // buyer may still be paying
    expect(inReconcileWindow(ago(14.9), NOW)).toBe(false)
    expect(inReconcileWindow(ago(15), NOW)).toBe(true)
    expect(inReconcileWindow(ago(60 * 24), NOW)).toBe(true)
    expect(inReconcileWindow(ago(60 * 48), NOW)).toBe(true)
    expect(inReconcileWindow(ago(60 * 48 + 1), NOW)).toBe(false)
    expect(inReconcileWindow("not a date", NOW)).toBe(false)
  })

  it("the query asks for pending PayU sessions on open carts in that window, bounded", async () => {
    const c = container()
    await selectPendingPayuSessions(c, 50)
    const [sql, params] = c.pg.raw.mock.calls[0]
    expect(sql).toMatch(/provider_id like 'pp_payu%'/)
    expect(sql).toMatch(/ps\.status = 'pending'/)
    expect(sql).toMatch(/c\.completed_at is null/)
    expect(sql).toMatch(/ps\.created_at <= now\(\) - make_interval\(mins => \?\)/)
    expect(sql).toMatch(/ps\.created_at >= now\(\) - make_interval\(hours => \?\)/)
    expect(sql).toMatch(/limit \?/)
    expect(params).toEqual([15, 48, 50])
  })
})

describe("reconcilePendingPayuSessions", () => {
  const paid = jest.fn(async () => ({ paid: true, status: "success", amount: 1050, raw: {} }))
  const unpaid = jest.fn(async () => ({ paid: false, status: "pending", amount: null, raw: {} }))
  beforeEach(() => {
    paid.mockClear()
    unpaid.mockClear()
  })

  it("completes a JYT-account session PayU verifies, through completePayuCart", async () => {
    const c = container()
    const counts = await reconcilePendingPayuSessions(c, [row()], { verify: paid, env, now: NOW })
    expect(paid).toHaveBeenCalledWith({ key: "JYTKEY", salt: "jyt-salt", mode: "live", txnid: "txn_1", minAmount: 1050 })
    expect(runComplete).toHaveBeenCalledWith({ input: { id: "cart_1" } })
    expect(counts.completed).toBe(1)
  })

  it("asks with the partner's own row (salt from the row) for a partner session", async () => {
    const c = container()
    await reconcilePendingPayuSessions(
      c,
      [row({ data: { txnid: "txn_1", partner_merchant_key: "PKEY" } })],
      { verify: paid, env, now: NOW }
    )
    expect(paid).toHaveBeenCalledWith({ key: "PKEY", salt: "psalt", mode: "test", txnid: "txn_1", minAmount: 1050 })
    expect(runComplete).toHaveBeenCalledTimes(1)
  })

  it("skips a partner session whose key has no active row", async () => {
    const c = container()
    const counts = await reconcilePendingPayuSessions(
      c,
      [row({ data: { txnid: "txn_1", partner_merchant_key: "UNKNOWN" } })],
      { verify: paid, env, now: NOW }
    )
    expect(counts.no_account).toBe(1)
    expect(paid).not.toHaveBeenCalled()
  })

  it("on a dedicated instance a non-partner session has no account to ask with", async () => {
    const c = container()
    const counts = await reconcilePendingPayuSessions(c, [row()], {
      verify: paid,
      env: { ...env, JYT_INSTANCE_PROFILE: "store" },
      now: NOW,
    })
    expect(counts.no_account).toBe(1)
    expect(runComplete).not.toHaveBeenCalled()
  })

  it("on a dedicated instance a partner session is reconciled", async () => {
    const c = container()
    const counts = await reconcilePendingPayuSessions(
      c,
      [row({ data: { txnid: "txn_1", partner_merchant_key: "PKEY" } })],
      { verify: paid, env: { JYT_INSTANCE_PROFILE: "store" }, now: NOW }
    )
    expect(counts.completed).toBe(1)
  })

  it("never completes what PayU does not verify as paid", async () => {
    const c = container()
    const counts = await reconcilePendingPayuSessions(c, [row()], { verify: unpaid, env, now: NOW })
    expect(counts.not_paid).toBe(1)
    expect(runComplete).not.toHaveBeenCalled()
  })

  it("never touches a session outside the window, even if the query returned it", async () => {
    const c = container()
    const counts = await reconcilePendingPayuSessions(
      c,
      [row({ created_at: ago(5) }), row({ session_id: "old", cart_id: "cart_old", created_at: ago(60 * 49) })],
      { verify: paid, env, now: NOW }
    )
    expect(counts.outside_window).toBe(2)
    expect(paid).not.toHaveBeenCalled()
    expect(runComplete).not.toHaveBeenCalled()
  })

  it("is idempotent: a cart completed meanwhile returns its order, nothing runs twice", async () => {
    const c = container()
    const first = await reconcilePendingPayuSessions(c, [row()], { verify: paid, env, now: NOW })
    const again = await reconcilePendingPayuSessions(c, [row()], { verify: paid, env, now: NOW })
    expect(first.completed).toBe(1)
    expect(again.already_completed).toBe(1)
    expect(runComplete).toHaveBeenCalledTimes(1)
  })

  it("a session without a server txnid is skipped", async () => {
    const c = container()
    const counts = await reconcilePendingPayuSessions(c, [row({ data: {} })], { verify: paid, env, now: NOW })
    expect(counts.no_txnid).toBe(1)
    expect(paid).not.toHaveBeenCalled()
  })

  it("one failing cart does not stop the batch", async () => {
    const c = container()
    runComplete.mockImplementationOnce(async () => {
      throw new Error("inventory gone")
    })
    const counts = await reconcilePendingPayuSessions(
      c,
      [row(), row({ session_id: "payses_2", cart_id: "cart_2" })],
      { verify: paid, env, now: NOW }
    )
    expect(counts.errors).toBe(1)
    expect(counts.completed).toBe(1)
  })
})
