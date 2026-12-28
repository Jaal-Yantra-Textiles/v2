import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"

/**
 * The shop's own look and contact details, read at send time on a dedicated
 * store instance and handed to every email as `{{store.*}}`.
 *
 * Where each value comes from, first hit wins:
 * - name:   storefront theme `branding.store_name` → partner name → store name
 * - logo:   storefront theme `branding.logo_url` → partner `logo`
 * - url:    `JYT_LINK_STOREFRONT_URL` → verified custom domain → storefront domain
 * - email:  `STORE_SUPPORT_EMAIL` → `EMAIL_REPLY_TO` → the partner's `metadata.support_email`
 *           → the first partner admin's email (replies go here, never to JYT)
 * - phone:  `STORE_SUPPORT_PHONE` → the partner's WhatsApp number
 * - colour: storefront theme `colors.primary` / `colors.accent`
 *
 * Every lookup is best-effort: a store with nothing set still gets a readable
 * email (the name falls back to the store row, the colour to a neutral one).
 */
export type StoreEmailBranding = {
  name: string
  logo_url: string | null
  url: string | null
  host: string | null
  support_email: string | null
  support_phone: string | null
  primary_color: string
  accent_color: string
  year: string
}

const NEUTRAL_PRIMARY = "#1f1f1f"
const NEUTRAL_ACCENT = "#6b6b6b"
const HEX = /^#(?:[0-9a-f]{3}){1,2}$/i

const clean = (v: unknown): string => (typeof v === "string" ? v.trim() : "")
const httpsUrl = (v: unknown): string | null => {
  const s = clean(v)
  if (!s) return null
  if (/^https:\/\//i.test(s)) return s.replace(/\/+$/, "")
  if (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(s)) return `https://${s.toLowerCase()}`
  return null
}
const color = (v: unknown, fallback: string) => (HEX.test(clean(v)) ? clean(v) : fallback)
const email = (v: unknown): string | null => {
  const s = clean(v)
  const m = s.match(/<([^>]+)>/)
  const addr = (m ? m[1] : s).trim()
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(addr) ? addr : null
}

/** PURE — the branding from what was read. Exported for the unit test. */
export function buildStoreEmailBranding(input: {
  partner?: any
  theme?: any
  storeName?: string | null
  env?: Record<string, string | undefined>
  now?: Date
}): StoreEmailBranding {
  const env = input.env ?? process.env
  const partner = input.partner ?? {}
  const theme = input.theme ?? {}
  const branding = theme.branding ?? {}
  const colors = theme.colors ?? {}

  const url =
    httpsUrl(env.JYT_LINK_STOREFRONT_URL) ||
    (partner.custom_domain_verified ? httpsUrl(partner.custom_domain) : null) ||
    httpsUrl(partner.storefront_domain) ||
    httpsUrl(partner.metadata?.storefront_domain)

  return {
    name: clean(branding.store_name) || clean(partner.name) || clean(input.storeName) || "Our shop",
    logo_url: httpsUrl(branding.logo_url) || httpsUrl(partner.logo),
    url,
    host: url ? url.replace(/^https:\/\//i, "") : null,
    support_email:
      email(env.STORE_SUPPORT_EMAIL) ||
      email(env.EMAIL_REPLY_TO) ||
      email(partner.metadata?.support_email) ||
      email((partner.admins ?? []).find((a: any) => email(a?.email))?.email) ||
      null,
    support_phone: clean(env.STORE_SUPPORT_PHONE) || clean(partner.whatsapp_number) || null,
    primary_color: color(colors.primary, NEUTRAL_PRIMARY),
    accent_color: color(colors.accent, NEUTRAL_ACCENT),
    year: String((input.now ?? new Date()).getFullYear()),
  }
}

const CACHE_MS = 60_000
let cached: { at: number; value: StoreEmailBranding } | null = null

/** Test hook: forget the cached branding. */
export function __resetStoreEmailBranding() {
  cached = null
  byPartner.clear()
}

/** A partner and its storefront theme, read for the email branding. Best-effort. */
async function loadPartnerAndTheme(
  container: MedusaContainer,
  partnerId: string,
  logger: any
): Promise<{ partner: any; theme: any }> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  let partner: any = null
  if (partnerId) {
    try {
      const { data } = await query.graph({
        entity: "partners",
        fields: [
          "id",
          "name",
          "logo",
          "admins.email",
          "whatsapp_number",
          "storefront_domain",
          "custom_domain",
          "custom_domain_verified",
          "website_id",
          "metadata",
        ],
        filters: { id: partnerId },
      })
      partner = data?.[0] ?? null
    } catch (e: any) {
      logger?.warn?.(`[store-emails] partner lookup failed: ${e?.message ?? e}`)
    }
  }

  let theme: any = null
  const websiteId = partner?.website_id || partner?.metadata?.website_id
  if (websiteId) {
    try {
      const { data } = await query.graph({
        entity: "website",
        fields: ["id", "theme", "metadata"],
        filters: { id: websiteId },
      })
      const w = data?.[0]
      theme = w?.theme || w?.metadata?.theme || null
    } catch {
      // No website module on this box: the partner's own fields carry it.
    }
  }
  return { partner, theme }
}

const loggerOf = (container: MedusaContainer): any => {
  try {
    return container.resolve(ContainerRegistrationKeys.LOGGER)
  } catch {
    return null
  }
}

/** The partner this instance sells for, its storefront theme and the store name. */
export async function storeEmailBranding(container: MedusaContainer): Promise<StoreEmailBranding> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.value

  const logger = loggerOf(container)
  const { partner, theme } = await loadPartnerAndTheme(container, clean(process.env.JYT_LINK_PARTNER_ID), logger)

  let storeName: string | null = null
  try {
    const storeModule: any = container.resolve(Modules.STORE)
    const [store] = await storeModule.listStores({}, { take: 1 })
    storeName = store?.name ?? null
  } catch {
    // ignore
  }

  const value = buildStoreEmailBranding({ partner, theme, storeName })
  cached = { at: Date.now(), value }
  return value
}

const byPartner = new Map<string, { at: number; value: StoreEmailBranding }>()

/**
 * A SHARED partner's shop details on JYT, for `{{store.*}}` in their own
 * wording. Never reads this box's env: on JYT that is JYT's own address,
 * not the partner's.
 */
export async function partnerEmailBranding(container: MedusaContainer, partnerId: string): Promise<StoreEmailBranding> {
  const hit = byPartner.get(partnerId)
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value
  const { partner, theme } = await loadPartnerAndTheme(container, partnerId, loggerOf(container))
  const value = buildStoreEmailBranding({ partner, theme, storeName: partner?.name ?? null, env: {} })
  byPartner.set(partnerId, { at: Date.now(), value })
  return value
}
