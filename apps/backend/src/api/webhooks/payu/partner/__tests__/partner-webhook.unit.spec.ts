process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || Buffer.alloc(32, 7).toString("base64")

import crypto from "crypto"

const runComplete = jest.fn()
jest.mock("@medusajs/medusa/core-flows", () => ({
  completeCartWorkflow: () => ({ run: runComplete }),
}))

import { sealSecret } from "../../../../../lib/secrets/secret-box"
import PayUPaymentProviderService from "../../../../../modules/payu-payment/service"
import { processPartnerPayuWebhook } from "../lib"

/**
 * A payment to a partner's OWN PayU account is confirmed by PayU's webhook
 * only when: the key picks one active partner row, the hash checks out with
 * THAT row's salt, the session matches, and PayU's verify_payment says paid.
 * Then it completes through completePayuCart (the buyer-return path), once.
 */

const P_KEY = "PARTNERKEY"
const P_SALT = "partner-salt"
const JYT_KEY = "JYTKEY"
const JYT_SALT = "jyt-salt"

const reverseHash = (d: Record<string, string>, key: string, salt: string) =>
  crypto
    .createHash("sha512")
    .update(
      `${salt}|${d.status}||||||${d.udf5 || ""}|${d.udf4 || ""}|${d.udf3 || ""}|${d.udf2 || ""}|${d.udf1 || ""}|${d.email || ""}|${d.firstname || ""}|${d.productinfo || ""}|${d.amount || ""}|${d.txnid || ""}|${key}`
    )
    .digest("hex")

const payload = (over: Record<string, string> = {}, salt = P_SALT, key = P_KEY) => {
  const d: Record<string, string> = {
    key,
    status: "success",
    txnid: "medusa_1_ab",
    amount: "1050.00",
    productinfo: "Order medusa_1_ab",
    firstname: "Asha",
    email: "asha@example.test",
    udf1: "payses_1",
    mihpayid: "403993715",
    ...over,
  }
  d.hash = reverseHash(d, key, salt)
  return d
}

const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }

function world(opts: { configs?: any[]; session?: any } = {}) {
  const state = { completed_at: null as string | null, order_id: null as string | null }
  const configs = opts.configs ?? [
    {
      id: "ppc_1",
      partner_id: "partner_1",
      provider_id: "pp_payu_payu",
      is_active: true,
      credentials: { merchant_key: P_KEY, merchant_salt_sealed: sealSecret(P_SALT), mode: "live" },
    },
  ]
  const session = opts.session ?? {
    id: "payses_1",
    provider_id: "pp_payu_payu",
    status: "pending",
    amount: 1050,
    payment_collection_id: "pay_col_1",
    data: { txnid: "medusa_1_ab", partner_merchant_key: P_KEY, partner_merchant_salt_sealed: sealSecret(P_SALT) },
  }
  const query = {
    graph: jest.fn(async ({ entity, filters }: any) => {
      switch (entity) {
        case "payment_session":
          return { data: filters.id === session.id ? [session] : [] }
        case "cart_payment_collection":
          return { data: filters.payment_collection_id === "pay_col_1" ? [{ cart_id: "cart_1" }] : [] }
        case "cart":
          return {
            data: [
              {
                id: "cart_1",
                completed_at: state.completed_at,
                payment_collection: { id: "pay_col_1", payment_sessions: [session] },
              },
            ],
          }
        case "order_cart":
          return { data: state.order_id ? [{ cart_id: "cart_1", order_id: state.order_id }] : [] }
      }
      return { data: [] }
    }),
  }
  const service = {
    listPartnerPaymentConfigs: jest.fn(async (f: any) =>
      configs.filter((r) => Object.entries(f).every(([k, v]) => r[k] === v))
    ),
  }
  const scope = {
    resolve: (k: string) =>
      ({ logger, query, partner_payment_config: service } as Record<string, any>)[k],
  }
  runComplete.mockImplementation(async () => {
    state.completed_at = new Date().toISOString()
    state.order_id = "order_1"
    return { result: { id: "order_1" } }
  })
  return { scope, state, query }
}

const paid = jest.fn(async () => ({ paid: true, status: "success", amount: 1050, raw: {} }))
const unpaid = jest.fn(async () => ({ paid: false, status: "pending", amount: null, raw: {} }))
const env = { PAYU_MERCHANT_KEY: JYT_KEY, PAYU_MERCHANT_SALT: JYT_SALT }

beforeEach(() => {
  runComplete.mockReset()
  paid.mockClear()
  unpaid.mockClear()
})

describe("partner PayU webhook", () => {
  it("completes the cart when hash (partner salt) + session + verify_payment all agree", async () => {
    const { scope } = world()
    const out = await processPartnerPayuWebhook(scope, payload(), { verify: paid, env })
    expect(out).toMatchObject({ completed: true, reason: "completed", order_id: "order_1" })
    expect(paid).toHaveBeenCalledWith({
      key: P_KEY,
      salt: P_SALT,
      mode: "live",
      txnid: "medusa_1_ab",
      minAmount: 1050,
    })
    expect(runComplete).toHaveBeenCalledWith({ input: { id: "cart_1" } })
  })

  it("refuses a payload signed with the wrong salt (JYT's, or anyone's)", async () => {
    const { scope } = world()
    for (const salt of [JYT_SALT, "guess"]) {
      const out = await processPartnerPayuWebhook(scope, payload({}, salt), { verify: paid, env })
      expect(out).toEqual({ completed: false, reason: "bad_hash" })
    }
    expect(paid).not.toHaveBeenCalled()
    expect(runComplete).not.toHaveBeenCalled()
  })

  it("refuses a payload with no hash", async () => {
    const { scope } = world()
    const p = payload()
    delete (p as any).hash
    expect((await processPartnerPayuWebhook(scope, p, { verify: paid, env })).reason).toBe("bad_hash")
    expect(runComplete).not.toHaveBeenCalled()
  })

  it("never completes without a successful verify_payment, even with a good hash", async () => {
    const { scope } = world()
    const out = await processPartnerPayuWebhook(scope, payload(), { verify: unpaid, env })
    expect(out).toEqual({ completed: false, reason: "not_verified" })
    expect(runComplete).not.toHaveBeenCalled()
  })

  it("never completes when verify_payment is unreachable", async () => {
    const { scope } = world()
    const down = jest.fn(async () => {
      throw new Error("ECONNRESET")
    })
    const out = await processPartnerPayuWebhook(scope, payload(), { verify: down as any, env })
    expect(out.reason).toBe("verify_unavailable")
    expect(runComplete).not.toHaveBeenCalled()
  })

  it("is idempotent: PayU's second webhook returns the same order and completes nothing again", async () => {
    const { scope } = world()
    const first = await processPartnerPayuWebhook(scope, payload(), { verify: paid, env })
    const second = await processPartnerPayuWebhook(scope, payload(), { verify: paid, env })
    expect(first).toMatchObject({ completed: true, order_id: "order_1", already_completed: false })
    expect(second).toMatchObject({ completed: true, order_id: "order_1", already_completed: true })
    expect(runComplete).toHaveBeenCalledTimes(1)
  })

  it("refuses an unknown key, a duplicate key, and an inactive row", async () => {
    const base = {
      provider_id: "pp_payu_payu",
      credentials: { merchant_key: P_KEY, merchant_salt_sealed: sealSecret(P_SALT) },
    }
    const cases: Array<[any[], string]> = [
      [[], "account_missing"],
      [[{ ...base, id: "a", partner_id: "p1", is_active: false }], "account_missing"],
      [
        [
          { ...base, id: "a", partner_id: "p1", is_active: true },
          { ...base, id: "b", partner_id: "p2", is_active: true },
        ],
        "account_duplicate",
      ],
    ]
    for (const [configs, reason] of cases) {
      const { scope } = world({ configs })
      expect((await processPartnerPayuWebhook(scope, payload(), { verify: paid, env })).reason).toBe(reason)
    }
    expect(runComplete).not.toHaveBeenCalled()
  })

  it("refuses when the session's own txnid is not the payload's", async () => {
    const { scope } = world()
    const out = await processPartnerPayuWebhook(scope, payload({ txnid: "medusa_OTHER" }), { verify: paid, env })
    expect(out.reason).toBe("txnid_mismatch")
    expect(runComplete).not.toHaveBeenCalled()
  })

  it("refuses when the session was opened on a different account", async () => {
    const { scope } = world({
      session: {
        id: "payses_1",
        provider_id: "pp_payu_payu",
        amount: 1050,
        payment_collection_id: "pay_col_1",
        data: { txnid: "medusa_1_ab" }, // a JYT-account session
      },
    })
    const out = await processPartnerPayuWebhook(scope, payload(), { verify: paid, env })
    expect(out.reason).toBe("account_mismatch")
    expect(runComplete).not.toHaveBeenCalled()
  })

  it("leaves JYT's own account to the core hook", async () => {
    const { scope } = world()
    const out = await processPartnerPayuWebhook(scope, payload({}, JYT_SALT, JYT_KEY), { verify: paid, env })
    expect(out.reason).toBe("jyt_account")
    expect(runComplete).not.toHaveBeenCalled()
  })

  it("a failure webhook does nothing", async () => {
    const { scope } = world()
    const out = await processPartnerPayuWebhook(scope, payload({ status: "failure" }), { verify: paid, env })
    expect(out.reason).toBe("not_success")
    expect(paid).not.toHaveBeenCalled()
  })
})

describe("JYT-account webhook (core /hooks/payment/payu_payu) is unchanged", () => {
  const provider = () =>
    new PayUPaymentProviderService({ logger } as any, {
      merchant_key: JYT_KEY,
      merchant_salt: JYT_SALT,
      mode: "test",
      auto_capture: true,
    })

  it("a JYT-signed success is still captured for the session in udf1", async () => {
    const data = payload({}, JYT_SALT, JYT_KEY)
    const out = await provider().getWebhookActionAndData({ data, rawData: "", headers: {} })
    expect(out).toEqual({ action: "captured", data: { session_id: "payses_1", amount: "1050.00" } })
  })

  it("a partner-signed payload is still refused there (it goes to /webhooks/payu/partner)", async () => {
    const out = await provider().getWebhookActionAndData({ data: payload(), rawData: "", headers: {} })
    expect(out).toEqual({ action: "not_supported" })
  })
})
