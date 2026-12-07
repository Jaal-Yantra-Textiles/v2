import { z } from "@medusajs/framework/zod"

export const partnerSchema = z.object({
    name: z.string(),
    handle: z.string().optional(),
    logo: z.string().optional(),
    // status and is_verified are NOT here on purpose: a partner must never
    // verify or activate itself. Only the admin routes set them. Unknown keys
    // are stripped, so a partner sending them is silently ignored.
    workspace_type: z.enum(['seller', 'manufacturer', 'individual', 'designer']).optional(),
    whatsapp_number: z.string().optional(),
    // Where the sign-up came from (e.g. jaalyantra.com "Have it made" →
    // ?for=producer|maker). A RECORD for us to follow up on — stored under
    // partner.metadata.signup and never read to decide anything.
    signup: z.object({
        intent: z.enum(['producer', 'maker']),
        about: z.string().max(1000).optional(),
        contact_phone: z.string().max(32).optional(),
        source: z.string().max(200).optional(),
    }).strict().optional(),
    // The seller and maker terms the person ticked "I accept" for at sign-up
    // (jaalyantra.com/seller-terms). The server stamps when and from where.
    // Optional here so older app builds can still sign up; the portal's form
    // requires it.
    terms: z.object({
        version: z.string().min(1).max(32),
        accepted: z.literal(true),
    }).strict().optional(),
    admin: z.object({
        email: z.string(),
        first_name: z.string().optional(),
        last_name: z.string().optional(),
        phone: z.string().optional(),
        role: z.enum(['owner', 'admin', 'manager']).optional()
    }).strict(),
}).strict()

export const partnerUpdateSchema = z.object({
    name: z.string().optional(),
    handle: z.string().optional(),
    logo: z.string().nullable().optional(),
    status: z.enum(['active', 'inactive', 'pending']).optional(),
    is_verified: z.boolean().optional(),
    workspace_type: z.enum(['seller', 'manufacturer', 'individual', 'designer']).optional(),
    whatsapp_number: z.string().nullable().optional(),
    // Billing locale (drives subscription provider routing). Currency is
    // normalized to lower-case so the "inr" comparison in the subscription route
    // is stable regardless of what the client sends.
    country_code: z.string().min(2).max(2).nullable().optional(),
    currency_code: z
        .string()
        .min(3)
        .max(3)
        .transform((c) => c.toLowerCase())
        .nullable()
        .optional(),
    metadata: z.record(z.string(), z.any()).nullable().optional(),
    // #1228 — the partner pre-agreeing that work re-sent to them after a
    // dispatch went stale is accepted on their behalf. A typed column, not
    // metadata: it changes who owns the work, so it must be settable (and
    // auditable) as a first-class field rather than a loose metadata key.
    auto_accept_production_runs: z.boolean().optional(),
})
