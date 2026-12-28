import type { MedusaContainer } from "@medusajs/framework/types"

import { WEBSITE_MODULE } from "../../modules/website"
import {
  likePattern,
  signupView,
  type SignupInput,
  type SignupListFilters,
  type SignupRow,
  type SignupView,
} from "./pure"

export * from "./pure"
export * from "./rate-limit"

const serviceOf = (container: MedusaContainer): any => container.resolve(WEBSITE_MODULE)

const findRow = async (service: any, websiteId: string, email: string): Promise<SignupRow | null> => {
  const [row] = await service.listWebsiteSignups({ website_id: websiteId, email }, { take: 1 })
  return row ?? null
}

/**
 * Save a sign-up on ONE website. One row per (website, email): a repeat
 * updates the row and brings an unsubscribed address back.
 *
 * Returns what happened for the caller's own logging; the public route must
 * NOT pass it on (see SIGNUP_ACCEPTED).
 */
export async function recordSignup(
  container: MedusaContainer,
  websiteId: string,
  input: SignupInput,
  now: Date = new Date()
): Promise<"created" | "updated"> {
  const service = serviceOf(container)

  const again = async (existing: SignupRow) => {
    await service.updateWebsiteSignups({
      id: existing.id,
      status: "subscribed",
      unsubscribed_at: null,
      // A general sign-up must not wipe "pre_order" off an earlier one.
      interest: input.interest ?? existing.interest ?? null,
      signup_count: (existing.signup_count || 1) + 1,
      last_signup_at: now,
    })
  }

  const existing = await findRow(service, websiteId, input.email)
  if (existing) {
    await again(existing)
    return "updated"
  }

  try {
    await service.createWebsiteSignups({
      website_id: websiteId,
      email: input.email,
      status: "subscribed",
      source: input.source,
      interest: input.interest,
      page_url: input.page_url,
      signup_count: 1,
      last_signup_at: now,
    })
    return "created"
  } catch (e) {
    // Two requests for the same address at once: the unique index refused the
    // second. It is the same person; count it as a repeat.
    const raced = await findRow(service, websiteId, input.email)
    if (!raced) throw e
    await again(raced)
    return "updated"
  }
}

/** A store's sign-ups, newest first. Only ever this website's rows. */
export async function listSignups(
  container: MedusaContainer,
  websiteId: string,
  filters: SignupListFilters,
  page: { limit: number; offset: number }
): Promise<{ signups: SignupView[]; count: number }> {
  const where: Record<string, unknown> = { website_id: websiteId }
  if (filters.status) where.status = filters.status
  if (filters.interest) where.interest = filters.interest
  if (filters.search) where.email = { $ilike: likePattern(filters.search) }

  const [rows, count] = await serviceOf(container).listAndCountWebsiteSignups(where, {
    take: page.limit,
    skip: page.offset,
    order: { created_at: "DESC" },
  })
  return { signups: (rows as SignupRow[]).map(signupView), count }
}

/** Take an address off ONE store's list. True when a row was switched off. */
export async function unsubscribeSignup(
  container: MedusaContainer,
  websiteId: string,
  email: string,
  now: Date = new Date()
): Promise<boolean> {
  const service = serviceOf(container)
  const row = await findRow(service, websiteId, email.trim().toLowerCase())
  if (!row || row.status === "unsubscribed") return false
  await service.updateWebsiteSignups({ id: row.id, status: "unsubscribed", unsubscribed_at: now })
  return true
}
