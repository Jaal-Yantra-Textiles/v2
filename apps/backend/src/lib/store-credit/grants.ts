import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import * as Handlebars from "handlebars"

import PartnerStoreLink from "../../links/partner-stores-link"
import { EMAIL_OTP_AUTH_PROVIDER } from "../../modules/email-otp-auth"
import { EMAIL_TEMPLATES_MODULE } from "../../modules/email_templates"
import { PARTNER_MODULE } from "../../modules/partner"
import { STORE_CREDIT_GRANT_MODULE } from "../../modules/store_credit_grant"
import { registerEmailTemplateHelpers } from "../../workflows/email/steps/fetch-email-template"
import { sendNotificationEmailWorkflow } from "../../workflows/email/workflows/send-notification-email"
import { BOT_SUPPRESSED_SEND_ID } from "../bot-recipients"
import { provenSocialEmail } from "../social-sign-in/identity"
import { platformFallbackOrigin } from "../carts/resolve-cart-link"
import {
  PARTNER_GIVES_PER_DAY,
  channelOwner,
  grantBelongsTo,
  grantStatus,
  localPartOf,
  planGrant,
  round2,
  type CreditScope,
  type CreditStatus,
  type CreditStore,
  type GrantLike,
} from "./rules"
import {
  STORE_CREDIT_GIVEN_FROM,
  STORE_CREDIT_GIVEN_HTML,
  STORE_CREDIT_GIVEN_SUBJECT,
  STORE_CREDIT_GIVEN_TEMPLATE,
  buildStoreCreditEmailVars,
  type StoreCreditEmailVars,
} from "./store-credit-given-template"

/**
 * Giving, listing and voiding scoped store credit.
 *
 * The loyalty plugin (`store_credit` module) moves the money: one plugin
 * account per grant, credited when the credit is given, debited by the plugin
 * itself when an order completes, debited here when a grant is voided. What is
 * left of a grant is always that account's balance, read from the ledger.
 */

/** The loyalty plugin's store-credit module (`PluginModule.STORE_CREDIT`). */
export const PLUGIN_STORE_CREDIT = "store_credit"
/** Ledger references this code writes on the plugin's transactions. */
export const GRANT_LEDGER_REFERENCE = "store-credit-grant"
export const VOID_LEDGER_REFERENCE = "store-credit-void"
export const RESTORE_LEDGER_REFERENCE = "store-credit-restore"

const invalid = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message)
const notFound = (message: string) => new MedusaError(MedusaError.Types.NOT_FOUND, message)

const num = (v: unknown) => {
  const raw = v && typeof v === "object" && "value" in (v as any) ? (v as any).value : v
  const n = Number(raw)
  return Number.isFinite(n) ? n : 0
}

export const grantsModule = (container: any): any => container.resolve(STORE_CREDIT_GRANT_MODULE)
const ledger = (container: any): any => container.resolve(PLUGIN_STORE_CREDIT)

export const normaliseEmail = (v: unknown) => String(v ?? "").trim().toLowerCase()
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** ILIKE-safe exact match for an email (escapes `%`, `_` and `\`). */
const ilikeExact = (value: string) => ({ $ilike: value.replace(/[\\%_]/g, (c) => `\\${c}`) })

// ───────────────────────────── reads ─────────────────────────────

/** What is left in each plugin account, from the ledger. */
export async function remainingByAccount(container: any, accountIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  const svc = ledger(container)
  for (const id of [...new Set(accountIds.filter(Boolean))]) {
    const stats = await svc.retrieveAccountStats({ account_id: id })
    out.set(id, round2(num(stats?.balance)))
  }
  return out
}

export type GrantView = {
  id: string
  customer_id: string
  customer_email: string
  currency_code: string
  /** What was given. */
  amount: number
  /** What is left to spend (0 once voided, whatever the ledger says is left otherwise). */
  remaining: number
  status: CreditStatus
  scope: CreditScope
  partner_id: string | null
  funded_by: "jyt" | "partner"
  note: string | null
  expires_at: string | null
  voided_at: string | null
  void_reason: string | null
  voided_amount: number | null
  created_by: string | null
  created_by_type: string
  email_sent_at: string | null
  created_at: string | null
  account_id: string
}

const iso = (d: unknown) => (d ? new Date(d as any).toISOString() : null)

export const viewOfGrant = (g: any, remaining: number, now = new Date()): GrantView => ({
  id: g.id,
  customer_id: g.customer_id,
  customer_email: g.customer_email,
  currency_code: g.currency_code,
  amount: round2(num(g.amount)),
  remaining: round2(remaining),
  status: grantStatus(g, remaining, now),
  scope: g.scope,
  partner_id: g.partner_id ?? null,
  funded_by: g.funded_by,
  note: g.note ?? null,
  expires_at: iso(g.expires_at),
  voided_at: iso(g.voided_at),
  void_reason: g.void_reason ?? null,
  voided_amount: g.voided_amount == null ? null : round2(num(g.voided_amount)),
  created_by: g.created_by ?? null,
  created_by_type: g.created_by_type ?? "admin",
  email_sent_at: iso(g.email_sent_at),
  created_at: iso(g.created_at),
  account_id: g.account_id,
})

export async function listGrantViews(
  container: any,
  filters: Record<string, any>,
  config: { take?: number; skip?: number } = {}
): Promise<{ grants: GrantView[]; count: number }> {
  const [rows, count] = await grantsModule(container).listAndCountStoreCreditGrants(filters, {
    take: config.take ?? 50,
    skip: config.skip ?? 0,
    order: { created_at: "DESC" },
  })
  const remaining = await remainingByAccount(
    container,
    (rows as any[]).map((r) => r.account_id)
  )
  return { grants: (rows as any[]).map((r) => viewOfGrant(r, remaining.get(r.account_id) ?? 0)), count }
}

export const asGrantLike = (g: any): GrantLike => ({
  id: g.id,
  customer_id: g.customer_id,
  customer_email: g.customer_email,
  currency_code: g.currency_code,
  scope: g.scope,
  partner_id: g.partner_id ?? null,
  funded_by: g.funded_by,
  account_id: g.account_id,
  expires_at: g.expires_at ?? null,
  voided_at: g.voided_at ?? null,
  created_at: g.created_at ?? null,
})

/**
 * The store a sales channel belongs to, for credit. `null` = one of JYT's own
 * stores. A channel is a partner's only when every store selling through it is
 * that one partner's. A SHARED channel (two partners, or a partner's store
 * beside an unlinked one) comes back `unclear`: no credit works there. It used
 * to read as JYT's own, which would have let network credit be spent in a
 * store whose opt-out nobody could look up (`channelOwner`, fails closed).
 */
export async function creditStoreOfChannel(
  container: any,
  salesChannelId: string | null | undefined
): Promise<CreditStore> {
  if (!salesChannelId) return null
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: stores } = await query.graph({
    entity: "store",
    fields: ["id", "name"],
    filters: { default_sales_channel_id: salesChannelId },
  })
  const storeIds = (stores || []).map((s: any) => s.id).filter(Boolean)
  if (!storeIds.length) return null
  const { data: links } = await query.graph({
    entity: PartnerStoreLink.entryPoint,
    fields: ["partner_id", "store_id"],
    filters: { store_id: storeIds },
  })
  const owner = channelOwner(storeIds, links || [])
  if (owner.kind === "jyt") return null
  if (owner.kind === "unclear") {
    return { partnerId: null, acceptsNetworkCredit: false, name: stores?.[0]?.name ?? null, unclear: true }
  }
  const partnerId = owner.partnerId
  const partner = await container
    .resolve(PARTNER_MODULE)
    .retrievePartner(partnerId, { select: ["id", "name", "accepts_network_credit"] })
  return {
    partnerId,
    // On unless the partner switched it off.
    acceptsNetworkCredit: partner?.accepts_network_credit !== false,
    name: partner?.name ?? stores?.[0]?.name ?? null,
  }
}

/** A partner's own store, for a credit that can only be spent there. Null when they have none. */
export async function partnerCreditStore(
  container: any,
  partnerId: string
): Promise<{ partner_id: string; name: string; url: string | null; channel_ids: string[] } | null> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const partners: any[] = await container
    .resolve(PARTNER_MODULE)
    .listPartners({ id: partnerId }, { select: ["id", "name", "storefront_domain"] })
  const partner = partners?.[0]
  if (!partner) throw notFound(`Partner ${partnerId} was not found`)

  const { data: links } = await query.graph({
    entity: PartnerStoreLink.entryPoint,
    fields: ["partner_id", "store_id"],
    filters: { partner_id: partnerId },
  })
  const storeIds = (links || []).map((l: any) => l?.store_id).filter(Boolean)
  if (!storeIds.length) return null
  const { data: stores } = await query.graph({
    entity: "store",
    fields: ["id", "default_sales_channel_id"],
    filters: { id: storeIds },
  })
  const channelIds: string[] = []
  for (const s of stores || []) {
    const owner = await creditStoreOfChannel(container, s?.default_sales_channel_id)
    if (owner?.partnerId === partnerId && s?.default_sales_channel_id) channelIds.push(String(s.default_sales_channel_id))
  }
  if (!channelIds.length) return null
  const domain = String(partner.storefront_domain ?? "").trim().replace(/^https?:\/\//, "").replace(/\/+$/, "")
  return {
    partner_id: partnerId,
    name: String(partner.name ?? ""),
    url: domain ? `https://${domain}/account` : null,
    channel_ids: [...new Set(channelIds)],
  }
}

/** Has this address ever ordered in one of these sales channels. */
const hasOrderedIn = async (container: any, email: string, channelIds: string[]): Promise<boolean> => {
  if (!channelIds.length) return false
  const rows: any[] = await container
    .resolve(Modules.ORDER)
    .listOrders({ email: ilikeExact(email), sales_channel_id: channelIds }, { select: ["id"], take: 1 })
  return (rows || []).length > 0
}

/** Thrown when a partner has given their day's worth of credits. The route answers 429. */
export class StoreCreditRateLimitError extends Error {
  readonly limit = PARTNER_GIVES_PER_DAY
  constructor() {
    super(`You can give store credit ${PARTNER_GIVES_PER_DAY} times in 24 hours. Try again later.`)
    this.name = "StoreCreditRateLimitError"
  }
}

/**
 * How many credits this partner gave in the last 24 hours. Counted from the
 * grants themselves, so it holds across server instances and restarts (the
 * in-process limiter in api/middlewares.ts would reset on every deploy).
 */
export async function partnerGivesInLastDay(container: any, partnerId: string, now = new Date()): Promise<number> {
  const since = new Date(now.getTime() - 24 * 3600 * 1000)
  const [, count] = await grantsModule(container).listAndCountStoreCreditGrants(
    { created_by_type: "partner", partner_id: partnerId, created_at: { $gte: since } },
    { take: 1 }
  )
  return Number(count) || 0
}

// ───────────────────────────── the email ─────────────────────────────

/** The live template row, or the code copy when no live row exists yet. */
const loadTemplate = async (container: any) => {
  try {
    const row = await container.resolve(EMAIL_TEMPLATES_MODULE).getTemplateByKey(STORE_CREDIT_GIVEN_TEMPLATE)
    return {
      subject: String(row.subject ?? ""),
      html: String(row.html_content ?? ""),
      from: row.from ?? STORE_CREDIT_GIVEN_FROM,
      source: "live" as const,
    }
  } catch (e: any) {
    if (e instanceof MedusaError && e.type === MedusaError.Types.NOT_FOUND) {
      return {
        subject: STORE_CREDIT_GIVEN_SUBJECT,
        html: STORE_CREDIT_GIVEN_HTML,
        from: STORE_CREDIT_GIVEN_FROM,
        source: "repo" as const,
      }
    }
    throw e
  }
}

export const renderStoreCreditEmail = (template: { subject: string; html: string }, vars: StoreCreditEmailVars) => {
  registerEmailTemplateHelpers()
  return {
    subject: Handlebars.compile(template.subject)(vars),
    html: Handlebars.compile(template.html)(vars),
  }
}

export type CreditEmailOutcome = { sent: boolean; to: string | null; reason: string | null }

const sendGivenEmail = async (
  container: any,
  to: string,
  vars: StoreCreditEmailVars,
  shopPartnerId: string | null = null
): Promise<CreditEmailOutcome> => {
  try {
    // A partner's own credit is from their shop: their wording and sender.
    const data = { ...(vars as unknown as Record<string, any>), ...(shopPartnerId ? { _sender_partner_id: shopPartnerId } : {}) }
    const { result } = await sendNotificationEmailWorkflow(container).run({
      input: { to, template: STORE_CREDIT_GIVEN_TEMPLATE, data },
    })
    if ((result as any)?.id === BOT_SUPPRESSED_SEND_ID) {
      return { sent: false, to, reason: "Not sent: the address is a known crawler address and mail to it is suppressed." }
    }
    return { sent: true, to, reason: null }
  } catch (e: any) {
    const reason = `Not sent: ${e?.message ?? String(e)}`
    container.resolve(ContainerRegistrationKeys.LOGGER)?.error?.(`[store-credit] email to ${to} failed: ${reason}`)
    return { sent: false, to, reason }
  }
}

// ───────────────────────────── giving ─────────────────────────────

/** The customer for an address: the account if there is one, else the oldest guest row, else null. */
export async function findCustomerByEmail(container: any, email: string) {
  const customers: any = container.resolve(Modules.CUSTOMER)
  const rows: any[] = await customers.listCustomers(
    { email: ilikeExact(email) },
    { take: 20, order: { created_at: "ASC" } }
  )
  return rows.find((c) => c?.has_account) ?? rows[0] ?? null
}

export type GiveStoreCreditInput = {
  email: string
  amount: number
  currency_code?: string | null
  scope: CreditScope
  partner_id?: string | null
  note?: string | null
  expires_at?: string | Date | null
  notify_customer?: boolean
  preview?: boolean
  created_by?: string | null
  created_by_type: "admin" | "partner"
  /**
   * The caller's own retry key. A real give that repeats a key returns the
   * first grant (`replayed: true`) and sends no second email.
   */
  idempotency_key?: string | null
}

const UNIQUE_VIOLATION = /unique|duplicate|already exists/i

/**
 * Give a customer store credit, by email address.
 *
 * `preview: true` writes NOTHING (no customer, no account, no grant) and
 * returns what would be given and the exact email. A real give creates the
 * customer row when the address has none (a guest row: no login is created),
 * opens the grant's own plugin account, credits it, reads the balance back,
 * and emails the customer unless `notify_customer` is false. A failed email
 * never undoes the credit.
 */
export async function giveStoreCredit(container: any, input: GiveStoreCreditInput) {
  const email = normaliseEmail(input.email)
  if (!EMAIL_RE.test(email)) throw invalid("That is not an email address.")

  const plan = planGrant({
    amount: input.amount,
    currency_code: input.currency_code,
    scope: input.scope,
    partner_id: input.partner_id,
    expires_at: input.expires_at,
  })
  if (!plan.ok) throw invalid(plan.reason)

  let store: Awaited<ReturnType<typeof partnerCreditStore>> = null
  if (plan.scope === "partner") {
    store = await partnerCreditStore(container, plan.partner_id!)
    if (!store) {
      throw invalid("This partner has no store of their own yet, so the credit could not be spent anywhere.")
    }
  }

  const existing = await findCustomerByEmail(container, email)
  const notify = input.notify_customer !== false
  const note = String(input.note ?? "").trim() || null
  // A partner learns nothing about a platform customer from giving them
  // credit: the email (which the preview shows the partner) greets by the
  // customer's real name only when they already ordered in THAT partner's store.
  const byPartner = input.created_by_type === "partner"
  const knownToGiver = !byPartner || (!!existing && (await hasOrderedIn(container, email, store?.channel_ids ?? [])))
  const vars = buildStoreCreditEmailVars({
    email,
    first_name: knownToGiver ? existing?.first_name ?? null : localPartOf(email),
    amount: plan.amount,
    currency_code: plan.currency_code,
    scope: plan.scope,
    partner_name: store?.name ?? null,
    store_url: plan.scope === "partner" ? store?.url ?? null : `${platformFallbackOrigin().replace(/\/+$/, "")}/account`,
    note,
    expires_at: plan.expires_at,
  })

  const planned = {
    customer_email: email,
    amount: plan.amount,
    currency_code: plan.currency_code,
    scope: plan.scope,
    partner_id: plan.partner_id,
    funded_by: plan.funded_by,
    spendable_at: plan.scope === "partner" ? store?.name ?? null : "JYT's own stores and every partner store that accepts JYT credit",
    expires_at: plan.expires_at ? plan.expires_at.toISOString() : null,
    note,
  }

  if (input.preview) {
    const template = await loadTemplate(container)
    const rendered = renderStoreCreditEmail(template, vars)
    return {
      preview: true as const,
      given: false as const,
      grant: planned,
      customer: {
        id: existing?.id ?? null,
        email,
        exists: Boolean(existing),
        has_account: existing?.has_account === true,
        would_create: !existing,
      },
      email: {
        to: email,
        would_send: notify,
        reason: notify ? null : "notify_customer is false; no email would be sent.",
        subject: rendered.subject,
        html: rendered.html,
        from: template.from,
        template_source: template.source,
      },
    }
  }

  const svc = ledger(container)
  const grants = grantsModule(container)

  // A retry of a give that already happened returns that give.
  const rawKey = String(input.idempotency_key ?? "").trim()
  const key = rawKey ? `${input.created_by_type}:${plan.partner_id ?? "jyt"}:${rawKey}` : null
  const replay = async () => {
    if (!key) return null
    const [prior] = await grants.listStoreCreditGrants({ idempotency_key: key }, { take: 1 })
    if (!prior) return null
    if (
      normaliseEmail(prior.customer_email) !== email ||
      Math.abs(num(prior.amount) - plan.amount) > 0.005 ||
      prior.scope !== plan.scope
    ) {
      throw invalid("This idempotency_key was already used for a different credit. Use a new key.")
    }
    const left = (await remainingByAccount(container, [prior.account_id])).get(prior.account_id) ?? 0
    return {
      preview: false as const,
      given: true as const,
      replayed: true as const,
      grant: viewOfGrant(prior, left),
      customer: { id: prior.customer_id, email, created: false, has_account: existing?.has_account === true },
      email: {
        sent: false,
        to: email,
        reason: "This credit was already given with the same idempotency_key. Nothing new was given and no second email was sent.",
      } as CreditEmailOutcome,
      warnings: [] as string[],
    }
  }
  const prior = await replay()
  if (prior) return prior

  if (byPartner && (await partnerGivesInLastDay(container, plan.partner_id!)) >= PARTNER_GIVES_PER_DAY) {
    throw new StoreCreditRateLimitError()
  }

  const customers: any = container.resolve(Modules.CUSTOMER)
  // A guest row: an address we can give credit to. No login is created.
  const customer = existing ?? (await customers.createCustomers({ email }))

  const account = await svc.createStoreCreditAccounts({ currency_code: plan.currency_code })
  let grant: any = null
  try {
    grant = await grants.createStoreCreditGrants({
      customer_id: customer.id,
      customer_email: email,
      currency_code: plan.currency_code,
      amount: plan.amount,
      scope: plan.scope,
      partner_id: plan.partner_id,
      funded_by: plan.funded_by,
      account_id: account.id,
      note,
      created_by: input.created_by ?? null,
      created_by_type: input.created_by_type,
      expires_at: plan.expires_at,
      idempotency_key: key,
    })
    await svc.creditAccounts([
      {
        account_id: account.id,
        amount: plan.amount,
        reference: GRANT_LEDGER_REFERENCE,
        reference_id: grant.id,
        note: plan.scope === "partner" ? "Partner store credit given" : "Network store credit given",
      },
    ])
  } catch (e) {
    // Never leave a grant with no money behind it.
    if (grant?.id) await grants.deleteStoreCreditGrants(grant.id).catch(() => undefined)
    await svc.deleteStoreCreditAccounts(account.id).catch(() => undefined)
    // Two requests with the same key raced: the index let one through. Answer with that one.
    if (key && !grant?.id && UNIQUE_VIOLATION.test(String((e as any)?.message ?? ""))) {
      const won = await replay()
      if (won) return won
    }
    throw e
  }

  // Read it back: the answer is what the ledger holds, not what was asked for.
  const warnings: string[] = []
  const remaining = (await remainingByAccount(container, [account.id])).get(account.id) ?? 0
  if (Math.abs(remaining - plan.amount) > 0.005) {
    warnings.push(`CHECK BY HAND: the credit's balance reads ${remaining}, not ${plan.amount}.`)
  }

  let emailOutcome: CreditEmailOutcome
  if (!notify) {
    emailOutcome = { sent: false, to: email, reason: "notify_customer was false; the customer was not emailed." }
  } else {
    emailOutcome = await sendGivenEmail(container, email, vars, plan.scope === "partner" ? plan.partner_id ?? null : null)
    if (emailOutcome.sent) {
      await grants
        .updateStoreCreditGrants({ id: grant.id, email_sent_at: new Date() })
        .catch(() => warnings.push("The email was sent, but stamping it on the credit failed."))
    }
  }

  const fresh = await grants.retrieveStoreCreditGrant(grant.id)
  return {
    preview: false as const,
    given: true as const,
    replayed: false as const,
    grant: viewOfGrant(fresh, remaining),
    customer: { id: customer.id, email, created: !existing, has_account: customer?.has_account === true },
    email: emailOutcome,
    warnings,
  }
}

/**
 * What a PARTNER may see of a give or a preview. A partner types an address;
 * they must not learn from the answer whether that address is a platform
 * customer, whether it has a login, or its customer id. The plugin account is
 * internal plumbing.
 */
export function partnerViewOfGive<T extends { grant: any; customer: any }>(result: T) {
  const { customer, grant, ...rest } = result as any
  const { account_id, customer_id, ...safeGrant } = grant ?? {}
  return { ...rest, grant: safeGrant, customer: { email: customer?.email ?? null } }
}

/** A grant row as a partner may see it in their list. */
export const partnerViewOfGrant = (g: GrantView) => {
  const { account_id, customer_id, ...safe } = g
  return safe
}

// ───────────────────────────── voiding ─────────────────────────────

/**
 * Cancel what is left of a credit. Money already spent stays spent.
 *
 * `partnerId` set = a partner is asking: they can void only a credit they gave
 * for their own store; anyone else's reads as not found.
 */
export async function voidStoreCredit(
  container: any,
  grantId: string,
  opts: { by?: string | null; reason?: string | null; partnerId?: string | null; preview?: boolean }
) {
  const grants = grantsModule(container)
  const missing = notFound(`Store credit ${grantId} was not found`)
  const grant = await grants.retrieveStoreCreditGrant(grantId).catch(() => null)
  if (!grant) throw missing
  if (opts.partnerId && !(grant.scope === "partner" && grant.partner_id === opts.partnerId)) throw missing

  const before = (await remainingByAccount(container, [grant.account_id])).get(grant.account_id) ?? 0
  if (grant.voided_at) {
    return { preview: Boolean(opts.preview), voided: false, already_voided: true, grant: viewOfGrant(grant, before), cancelled_amount: 0 }
  }
  if (opts.preview) {
    return { preview: true, voided: false, already_voided: false, grant: viewOfGrant(grant, before), cancelled_amount: round2(Math.max(0, before)) }
  }

  const cancel = round2(Math.max(0, before))
  if (cancel > 0) {
    await ledger(container).debitAccounts([
      {
        account_id: grant.account_id,
        amount: cancel,
        reference: VOID_LEDGER_REFERENCE,
        reference_id: grant.id,
        note: "Store credit cancelled",
      },
    ])
  }
  await grants.updateStoreCreditGrants({
    id: grant.id,
    voided_at: new Date(),
    voided_by: opts.by ?? null,
    void_reason: String(opts.reason ?? "").trim() || null,
    voided_amount: cancel,
  })

  const fresh = await grants.retrieveStoreCreditGrant(grant.id)
  const after = (await remainingByAccount(container, [grant.account_id])).get(grant.account_id) ?? 0
  return { preview: false, voided: true, already_voided: false, grant: viewOfGrant(fresh, after), cancelled_amount: cancel }
}

// ───────────────────────────── the signed-in customer ─────────────────────────────

/**
 * The address this sign-in PROVED, or null: by an emailed code, or by Google
 * or Facebook under the rules in lib/social-sign-in/flow.ts (Google vouching
 * for its own address, else an emailed code first). A typed address never counts.
 */
export async function verifiedEmailOf(
  container: any,
  authIdentityId: string | null | undefined,
  customerId?: string | null
): Promise<string | null> {
  if (!authIdentityId) return null
  const auth: any = container.resolve(Modules.AUTH)
  const identity = await auth
    .retrieveAuthIdentity(authIdentityId, { relations: ["provider_identities"] })
    .catch(() => null)
  // The sign-in must be this customer's own.
  if (customerId && identity?.app_metadata?.customer_id !== customerId) return null
  const otp = (identity?.provider_identities ?? []).find(
    (p: any) => p.provider === EMAIL_OTP_AUTH_PROVIDER && p.provider_metadata?.verified_at
  )
  return otp?.entity_id ? normaliseEmail(otp.entity_id) : provenSocialEmail(identity, customerId)
}

export type CreditOwner = { customerId: string; authIdentityId?: string | null }

/**
 * The addresses a CUSTOMER account has proved by emailed code: an `email-otp`
 * sign-in for the account's own address that is attached to this very
 * customer. Used when a cart is placed, where there is no session to ask.
 */
export async function provenEmailsOfCustomer(container: any, customerId: string | null | undefined): Promise<string[]> {
  if (!customerId) return []
  const [customer] = await container
    .resolve(Modules.CUSTOMER)
    .listCustomers({ id: customerId }, { select: ["id", "email"], take: 1 })
  const email = normaliseEmail(customer?.email)
  if (!email) return []
  const auth: any = container.resolve(Modules.AUTH)
  const identities: any[] = await auth.listProviderIdentities(
    { provider: EMAIL_OTP_AUTH_PROVIDER, entity_id: email },
    { relations: ["auth_identity"], take: 20 }
  )
  for (const p of identities || []) {
    if (!p?.provider_metadata?.verified_at) continue
    let owner = p?.auth_identity?.app_metadata?.customer_id
    if (owner === undefined && (p?.auth_identity_id || p?.auth_identity?.id)) {
      const identity = await auth.retrieveAuthIdentity(p.auth_identity_id ?? p.auth_identity.id).catch(() => null)
      owner = identity?.app_metadata?.customer_id
    }
    if (owner === customerId) return [email]
  }
  // Or by a Google sign-in for that same address.
  const social: any[] = await auth.listAuthIdentities(
    { app_metadata: { customer_id: customerId } },
    { relations: ["provider_identities"], take: 50 }
  )
  return (social || []).some((i) => provenSocialEmail(i, customerId) === email) ? [email] : []
}

/**
 * Every grant of the signed-in customer: credit given to the address THIS
 * sign-in proved by an emailed code. A password sign-in proves no address, so
 * it sees none (S1: an account registered for someone else's address must not
 * collect credit given to that address).
 */
export async function grantRowsOfCustomer(container: any, who: CreditOwner): Promise<any[]> {
  return grantRowsOfProvenEmail(container, await verifiedEmailOf(container, who.authIdentityId, who.customerId))
}

/** Every grant given to an address that was PROVED (never pass a typed one). */
export async function grantRowsOfProvenEmail(container: any, email: string | null): Promise<any[]> {
  if (!email) return []
  const rows: any[] = await grantsModule(container).listStoreCreditGrants({ customer_email: email }, { take: 500 })
  // The one ownership rule, applied to whatever the query returned.
  return (rows || []).filter((g) => grantBelongsTo(g, { provenEmails: [email] }))
}
