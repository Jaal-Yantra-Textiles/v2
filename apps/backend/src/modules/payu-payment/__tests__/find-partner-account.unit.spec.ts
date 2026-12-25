// Sealing needs a key; a fixed test key, never a real one.
process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || Buffer.alloc(32, 7).toString("base64")

import { sealSecret } from "../../../lib/secrets/secret-box"
import { findPartnerPayuAccountByKey } from "../lib/find-partner-account"

/**
 * The PayU payload's merchant `key` picks which partner's salt checks the
 * hash. It must pick exactly one ACTIVE row, or nothing.
 */
type Row = {
  id: string
  partner_id: string
  provider_id: string
  is_active: boolean
  credentials: Record<string, any>
}

const row = (over: Partial<Row> = {}): Row => ({
  id: "ppc_1",
  partner_id: "partner_1",
  provider_id: "pp_payu_payu",
  is_active: true,
  credentials: { merchant_key: "PKEY", merchant_salt_sealed: sealSecret("PSALT"), mode: "live" },
  ...over,
})

/** A config service that honours the filters the lookup sends, like the DB would. */
function scopeWith(rows: Row[]) {
  const service = {
    listPartnerPaymentConfigs: jest.fn(async (filters: Record<string, any>) =>
      rows.filter((r) => Object.entries(filters).every(([k, v]) => (r as any)[k] === v))
    ),
  }
  return { resolve: (k: string) => (k === "partner_payment_config" ? service : undefined), service }
}

describe("findPartnerPayuAccountByKey", () => {
  it("found: the one active row with that key, salt unsealed", async () => {
    const out = await findPartnerPayuAccountByKey(scopeWith([row()]), "PKEY")
    expect(out).toEqual({
      ok: true,
      account: { partner_id: "partner_1", config_id: "ppc_1", merchant_key: "PKEY", merchant_salt: "PSALT", mode: "live" },
    })
  })

  it("missing: no row has that key", async () => {
    const out = await findPartnerPayuAccountByKey(scopeWith([row()]), "OTHER")
    expect(out).toEqual({ ok: false, reason: "missing" })
  })

  it("missing: no key at all", async () => {
    expect(await findPartnerPayuAccountByKey(scopeWith([row()]), "")).toEqual({ ok: false, reason: "no_key" })
    expect(await findPartnerPayuAccountByKey(scopeWith([row()]), undefined)).toEqual({ ok: false, reason: "no_key" })
  })

  it("inactive: a switched-off row never counts", async () => {
    const out = await findPartnerPayuAccountByKey(scopeWith([row({ is_active: false })]), "PKEY")
    expect(out).toEqual({ ok: false, reason: "missing" })
  })

  it("inactive: refused even if the service ignores the is_active filter", async () => {
    const service = { listPartnerPaymentConfigs: jest.fn(async () => [row({ is_active: false })]) }
    const out = await findPartnerPayuAccountByKey({ resolve: () => service }, "PKEY")
    expect(out).toEqual({ ok: false, reason: "missing" })
  })

  it("duplicate: two partners share the key → refuse, pick nobody", async () => {
    const out = await findPartnerPayuAccountByKey(
      scopeWith([row(), row({ id: "ppc_2", partner_id: "partner_2" })]),
      "PKEY"
    )
    expect(out).toEqual({ ok: false, reason: "duplicate" })
  })

  it("an inactive duplicate does not block the active row", async () => {
    const out = await findPartnerPayuAccountByKey(
      scopeWith([row(), row({ id: "ppc_2", partner_id: "partner_2", is_active: false })]),
      "PKEY"
    )
    expect(out.ok).toBe(true)
  })

  it("another provider's row with the same key is ignored", async () => {
    const out = await findPartnerPayuAccountByKey(
      scopeWith([row({ provider_id: "pp_stripe_stripe" })]),
      "PKEY"
    )
    expect(out).toEqual({ ok: false, reason: "missing" })
  })

  it("no_salt: a row with no usable salt", async () => {
    const out = await findPartnerPayuAccountByKey(scopeWith([row({ credentials: { merchant_key: "PKEY" } })]), "PKEY")
    expect(out).toEqual({ ok: false, reason: "no_salt" })
  })
})
