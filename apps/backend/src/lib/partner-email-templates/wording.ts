import * as Handlebars from "handlebars"

import { EMAIL_TEMPLATES_MODULE } from "../../modules/email_templates"
import { registerEmailTemplateHelpers } from "../email/template-helpers"
import { isStoreInstance } from "../instance-profile"
import { partnerEmailEntry } from "./catalogue"

export type EmailWordingSource = { subject: string; html_content: string; from?: string | null }

export type EmailWording = {
  /** The row the send uses. */
  template: any
  /** What to send if `template` fails to render, or null. */
  fallback: EmailWordingSource | null
  /** True when `template` is a shared partner's own wording. */
  partnerOwn: boolean
}

/**
 * Which wording a send uses, and what to fall back to if it does not render.
 *
 * - Shared JYT, an email from a partner's shop with the partner's own
 *   wording: that wording; falls back to JYT's row, else the shipped default.
 * - A store instance: its own row; falls back to the shipped default of the
 *   same key (the shop's edit no longer renders).
 * - Anything else: JYT's row, exactly as before (no fallback).
 *
 * Throws only what `getTemplateByKey` throws today (no row at all).
 */
export async function pickEmailWording(
  container: any,
  templateKey: string,
  opts: { partnerId?: string | null; locale?: string } = {}
): Promise<EmailWording> {
  const service: any = container.resolve(EMAIL_TEMPLATES_MODULE)
  const shipped = partnerEmailEntry(templateKey)?.shipped ?? null
  if (opts.partnerId && !isStoreInstance()) {
    const own = await service.getPartnerTemplate(opts.partnerId, templateKey, opts.locale || "en").catch(() => null)
    if (own) {
      const jyt = await service.getTemplateByKey(templateKey, opts.locale).catch(() => null)
      return { template: own, fallback: jyt ?? shipped, partnerOwn: true }
    }
  }
  const template = await service.getTemplateByKey(templateKey, opts.locale)
  return { template, fallback: isStoreInstance() ? shipped : null, partnerOwn: false }
}

/** Render one wording. Throws on a Handlebars error. */
export function renderEmailWording(t: EmailWordingSource, data: Record<string, any>) {
  registerEmailTemplateHelpers()
  return {
    subject: Handlebars.compile(t.subject)(data),
    html_content: Handlebars.compile(t.html_content)(data),
  }
}

/**
 * Render with the fallback: a shop's wording that no longer renders must not
 * cost the buyer their email. Returns null only when nothing renders (the
 * caller then keeps its old behaviour).
 */
export function renderWithFallback(
  wording: EmailWording,
  data: Record<string, any>,
  log: (msg: string) => void = (m) => console.error(m)
): { subject: string; html_content: string; usedFallback: boolean } | null {
  try {
    return { ...renderEmailWording(wording.template, data), usedFallback: false }
  } catch (error: any) {
    if (!wording.fallback) {
      log(`[email] "${wording.template?.template_key}" failed to render: ${error?.message ?? error}`)
      return null
    }
    log(
      `[email] "${wording.template?.template_key}" failed to render${wording.partnerOwn ? ` (partner ${wording.template?.partner_id}'s own wording)` : ""}; sent the default instead: ${error?.message ?? error}`
    )
    try {
      return { ...renderEmailWording(wording.fallback, data), usedFallback: true }
    } catch (again: any) {
      log(`[email] the default "${wording.template?.template_key}" failed to render too: ${again?.message ?? again}`)
      return null
    }
  }
}
