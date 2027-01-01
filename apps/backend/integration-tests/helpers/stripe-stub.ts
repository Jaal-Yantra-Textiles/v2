/**
 * An in-memory Stripe for integration tests: no network, no key.
 *
 * Use it from a spec with a hoisted mock (jest only allows `require` inside
 * the factory):
 *
 *   jest.mock("stripe", () => require("../helpers/stripe-stub").stripeModule())
 *   import { stripeFake } from "../helpers/stripe-stub"
 *
 * The same module instance backs both, so the spec sees every intent the
 * server created. It covers what `@medusajs/payment-stripe` calls
 * (paymentIntents create/retrieve/update/confirm/capture/cancel/search,
 * refunds, customers, paymentMethods, setupIntents, webhooks.constructEvent)
 * and the `stripeAccount` request option Connect passes.
 *
 * Intents start `requires_payment_method`, as on real Stripe. The spec
 * decides how the buyer's card goes: `stripeFake.succeed(id)` /
 * `stripeFake.fail(id)`, or `stripeFake.nextConfirm = "fail"` for a confirm.
 * `stripeFake.webhookBody(id, type)` builds the event the provider parses
 * (the signature is not checked: `constructEvent` only parses the body).
 */

export type FakeIntent = {
  id: string
  object: "payment_intent"
  client_secret: string
  amount: number
  amount_received: number
  amount_capturable: number
  currency: string
  status:
    | "requires_payment_method"
    | "requires_confirmation"
    | "requires_action"
    | "processing"
    | "requires_capture"
    | "succeeded"
    | "canceled"
  metadata: Record<string, string>
  capture_method: string
  customer: string | null
  payment_method: any
  last_payment_error: any
  latest_charge: string | null
  next_action: any
  created: number
  /** Which Stripe account made it: the secret key of the client that created it. */
  api_key: string
  /** The connected account it was made on (`stripeAccount` request option), if any. */
  stripe_account: string | null
  /** Request options the server passed (idempotency key…). */
  request_options: Record<string, unknown>
}

export type FakeRefund = { id: string; payment_intent: string; amount: number; currency: string; status: "succeeded"; api_key: string }

let seq = 0
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { randomBytes } = require("crypto") as typeof import("crypto")
const nextId = (prefix: string) => `${prefix}_${(++seq).toString(36).padStart(6, "0")}${randomBytes(3).toString("hex")}`

const stripeError = (message: string, code = "resource_missing", extra: Record<string, unknown> = {}) =>
  Object.assign(new Error(message), { type: "StripeInvalidRequestError", code, statusCode: 400, raw: { message }, ...extra })

class StripeFakeState {
  intents = new Map<string, FakeIntent>()
  refunds: FakeRefund[] = []
  customers = new Map<string, any>()
  /** How the next `paymentIntents.confirm` ends. */
  nextConfirm: "succeed" | "fail" = "succeed"
  /** Hosted card pages made with `checkout.sessions.create`, and whether the next one is refused. */
  sessions = new Map<string, any>()
  nextCheckout: "succeed" | "fail" = "succeed"
  /** Every API call, in order: [method, args]. */
  calls: Array<[string, unknown[]]> = []

  reset() {
    this.intents.clear()
    this.refunds = []
    this.customers.clear()
    this.nextConfirm = "succeed"
    this.nextCheckout = "succeed"
    this.sessions = new Map()
    this.calls = []
  }

  all(): FakeIntent[] {
    return [...this.intents.values()]
  }

  get(id: string): FakeIntent {
    const i = this.intents.get(id)
    if (!i) throw new Error(`stripe-stub: no intent ${id}`)
    return i
  }

  /** The intent a page's client secret belongs to. */
  bySecret(secret: string): FakeIntent | undefined {
    return this.all().find((i) => i.client_secret === secret)
  }

  /** The buyer's card went through: the money is taken (automatic capture). */
  succeed(id: string, opts: { amount?: number } = {}): FakeIntent {
    const i = this.get(id)
    const amount = opts.amount ?? i.amount
    Object.assign(i, {
      status: i.capture_method === "manual" ? "requires_capture" : "succeeded",
      amount_received: i.capture_method === "manual" ? 0 : amount,
      amount_capturable: i.capture_method === "manual" ? amount : 0,
      last_payment_error: null,
      latest_charge: nextId("ch"),
      payment_method: { id: nextId("pm"), type: "card" },
    })
    return i
  }

  /** The card was declined: back to waiting for a payment method, with the error. */
  fail(id: string, message = "Your card was declined."): FakeIntent {
    const i = this.get(id)
    Object.assign(i, {
      status: "requires_payment_method",
      last_payment_error: { code: "card_declined", message },
      payment_method: null,
    })
    return i
  }

  /** The raw body Stripe would POST to the webhook for this intent. */
  webhookBody(id: string, type = "payment_intent.succeeded"): string {
    return JSON.stringify({
      id: nextId("evt"),
      object: "event",
      type,
      data: { object: { ...this.get(id) } },
    })
  }
}

export const stripeFake = new StripeFakeState()

const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v))

/** One `new Stripe(key, config)` client. */
function makeClient(apiKey: string) {
  const call = (name: string, args: unknown[]) => stripeFake.calls.push([name, args])
  const accountOf = (opts: any) => (opts && typeof opts === "object" && opts.stripeAccount ? String(opts.stripeAccount) : null)
  const own = (id: string, opts: any) => {
    const i = stripeFake.intents.get(id)
    // Real Stripe: an intent is only visible from the account that made it.
    if (!i || i.api_key !== apiKey || i.stripe_account !== accountOf(opts)) {
      throw stripeError(`No such payment_intent: '${id}'`)
    }
    return i
  }

  return {
    paymentIntents: {
      async create(params: any, opts?: any) {
        call("paymentIntents.create", [params, opts])
        const id = nextId("pi")
        const intent: FakeIntent = {
          id,
          object: "payment_intent",
          client_secret: `${id}_secret_${randomBytes(5).toString("hex")}`,
          amount: Number(params?.amount),
          amount_received: 0,
          amount_capturable: 0,
          currency: String(params?.currency ?? "").toLowerCase(),
          status: "requires_payment_method",
          metadata: { ...(params?.metadata ?? {}) },
          capture_method: params?.capture_method ?? "automatic",
          customer: params?.customer ?? null,
          payment_method: null,
          last_payment_error: null,
          latest_charge: null,
          next_action: null,
          created: Math.floor(Date.now() / 1000),
          api_key: apiKey,
          stripe_account: accountOf(opts),
          request_options: { ...(opts ?? {}) },
        }
        stripeFake.intents.set(id, intent)
        return copy(intent)
      },
      async retrieve(id: string, params?: any, opts?: any) {
        call("paymentIntents.retrieve", [id, params, opts])
        // retrieve(id, opts) and retrieve(id, params, opts) are both valid.
        const o = opts ?? (params && params.stripeAccount ? params : undefined)
        return copy(own(id, o))
      },
      async update(id: string, params: any, opts?: any) {
        call("paymentIntents.update", [id, params, opts])
        const i = own(id, opts)
        if (i.status === "succeeded" || i.status === "canceled") {
          throw stripeError(`This PaymentIntent's amount could not be updated because it has a status of ${i.status}.`, "payment_intent_unexpected_state", { payment_intent: copy(i) })
        }
        if (params?.amount !== undefined) i.amount = Number(params.amount)
        if (params?.currency) i.currency = String(params.currency).toLowerCase()
        if (params?.metadata) i.metadata = { ...i.metadata, ...params.metadata }
        return copy(i)
      },
      async confirm(id: string, params?: any, opts?: any) {
        call("paymentIntents.confirm", [id, params, opts])
        own(id, opts)
        return copy(stripeFake.nextConfirm === "fail" ? stripeFake.fail(id) : stripeFake.succeed(id))
      },
      async capture(id: string, params?: any, opts?: any) {
        call("paymentIntents.capture", [id, params, opts])
        const i = own(id, opts)
        if (i.status === "succeeded") {
          throw stripeError("This PaymentIntent has already been captured.", "payment_intent_unexpected_state", { payment_intent: copy(i) })
        }
        if (i.status !== "requires_capture") {
          throw stripeError(`This PaymentIntent could not be captured because it has a status of ${i.status}.`, "payment_intent_unexpected_state", { payment_intent: copy(i) })
        }
        Object.assign(i, { status: "succeeded", amount_received: i.amount_capturable, amount_capturable: 0 })
        return copy(i)
      },
      async cancel(id: string, params?: any, opts?: any) {
        call("paymentIntents.cancel", [id, params, opts])
        const i = own(id, opts)
        if (i.status === "succeeded") {
          throw stripeError("You cannot cancel this PaymentIntent because it has a status of succeeded.", "payment_intent_unexpected_state", { payment_intent: copy(i) })
        }
        i.status = "canceled"
        return copy(i)
      },
      async search(params: any, opts?: any) {
        call("paymentIntents.search", [params, opts])
        const m = /metadata\['session_id'\]:'([^']+)'/.exec(String(params?.query ?? ""))
        const data = stripeFake
          .all()
          .filter((i) => i.api_key === apiKey && (!m || i.metadata.session_id === m[1]))
          .map(copy)
        return { object: "search_result", data: data.slice(0, params?.limit ?? 10), has_more: false }
      },
    },
    refunds: {
      async create(params: any, opts?: any) {
        call("refunds.create", [params, opts])
        const i = own(String(params?.payment_intent), opts)
        const already = stripeFake.refunds.filter((r) => r.payment_intent === i.id).reduce((s, r) => s + r.amount, 0)
        const amount = params?.amount !== undefined ? Number(params.amount) : i.amount_received - already
        if (amount > i.amount_received - already) {
          throw stripeError(`Refund amount (${amount}) is greater than unrefunded amount on charge (${i.amount_received - already})`, "amount_too_large")
        }
        const refund: FakeRefund = { id: nextId("re"), payment_intent: i.id, amount, currency: i.currency, status: "succeeded", api_key: apiKey }
        stripeFake.refunds.push(refund)
        return copy(refund)
      },
    },
    customers: {
      async create(params: any) {
        call("customers.create", [params])
        const c = { id: nextId("cus"), object: "customer", ...(params ?? {}) }
        stripeFake.customers.set(c.id, c)
        return copy(c)
      },
      async update(id: string, params: any) {
        call("customers.update", [id, params])
        const c = { ...(stripeFake.customers.get(id) ?? { id, object: "customer" }), ...(params ?? {}) }
        stripeFake.customers.set(id, c)
        return copy(c)
      },
      async del(id: string) {
        call("customers.del", [id])
        stripeFake.customers.delete(id)
        return { id, object: "customer", deleted: true }
      },
      async listPaymentMethods(id: string) {
        call("customers.listPaymentMethods", [id])
        return { object: "list", data: [], has_more: false }
      },
    },
    paymentMethods: {
      async retrieve(id: string) {
        call("paymentMethods.retrieve", [id])
        return { id, object: "payment_method", type: "card" }
      },
      async detach(id: string) {
        call("paymentMethods.detach", [id])
        return { id, object: "payment_method", customer: null }
      },
    },
    setupIntents: {
      async create(params: any) {
        call("setupIntents.create", [params])
        const id = nextId("seti")
        return { id, object: "setup_intent", client_secret: `${id}_secret_x`, status: "requires_payment_method", ...(params ?? {}) }
      },
    },
    checkout: {
      sessions: {
        /**
         * A hosted card page. Real Stripe makes the intent when the buyer
         * pays; here it is made at once (with `payment_intent_data.metadata`,
         * as Stripe copies it), so a spec can decide how the card goes.
         */
        async create(params: any, opts?: any) {
          call("checkout.sessions.create", [params, opts])
          if (stripeFake.nextCheckout === "fail") {
            stripeFake.nextCheckout = "succeed"
            throw stripeError("The currency provided is not supported for this account.", "currency_not_supported")
          }
          const item = params?.line_items?.[0]
          const id = nextId("cs")
          const pi = nextId("pi")
          stripeFake.intents.set(pi, {
            id: pi,
            object: "payment_intent",
            client_secret: `${pi}_secret_${randomBytes(5).toString("hex")}`,
            amount: Number(item?.price_data?.unit_amount) * Number(item?.quantity ?? 1),
            amount_received: 0,
            amount_capturable: 0,
            currency: String(item?.price_data?.currency ?? "").toLowerCase(),
            status: "requires_payment_method",
            metadata: { ...(params?.payment_intent_data?.metadata ?? {}) },
            capture_method: "automatic",
            customer: null,
            payment_method: null,
            last_payment_error: null,
            latest_charge: null,
            next_action: null,
            created: Math.floor(Date.now() / 1000),
            api_key: apiKey,
            stripe_account: accountOf(opts),
            request_options: { ...(opts ?? {}) },
          } as FakeIntent)
          const session = { id, object: "checkout.session", url: `https://checkout.stripe.test/${id}`, payment_intent: pi, status: "open", expires_at: params?.expires_at ?? null, metadata: { ...(params?.metadata ?? {}) } }
          stripeFake.sessions.set(id, session)
          return copy(session)
        },
        async expire(id: string) {
          call("checkout.sessions.expire", [id])
          const sess = stripeFake.sessions.get(id)
          if (!sess) throw stripeError(`No such checkout.session: '${id}'`)
          sess.status = "expired"
          return copy(sess)
        },
      },
    },
    webhooks: {
      constructEvent(body: string | Buffer, _signature: unknown, _secret: unknown) {
        return JSON.parse(Buffer.isBuffer(body) ? body.toString("utf8") : String(body))
      },
    },
  }
}

/** The module `jest.mock("stripe", …)` returns: callable as `new Stripe(key)` and as a default import. */
export function stripeModule() {
  function Stripe(this: any, apiKey: string) {
    return makeClient(String(apiKey ?? ""))
  }
  const mod: any = Stripe
  mod.default = Stripe
  mod.Stripe = Stripe
  mod.__esModule = true
  return mod
}

/**
 * Put the stub in place of EVERY copy of the `stripe` package the server can
 * load. Call it at the top level of a spec (before the server boots in the
 * runner's beforeAll).
 *
 * 🔴 `jest.mock("stripe")` alone is not enough: it mocks the copy the SPEC
 * resolves (the backend's own `stripe`), while `@medusajs/payment-stripe`
 * resolves its own, different version from its pnpm folder — so the stock
 * provider would still call the real API (seen: "Invalid API Key provided").
 */
export function installStripeStub(): string[] {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const path = require("path")
  const targets = new Set<string>([require.resolve("stripe")])
  try {
    const medusa = path.dirname(require.resolve("@medusajs/medusa/package.json"))
    const provider = path.dirname(require.resolve("@medusajs/payment-stripe/package.json", { paths: [medusa] }))
    targets.add(require.resolve("stripe", { paths: [provider] }))
  } catch {
    // No stock Stripe provider installed: only the backend's copy to replace.
  }
  for (const t of targets) jest.doMock(t, () => stripeModule())
  return [...targets]
}
