import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { PARTNER_MODULE } from "../../../../modules/partner"
import {
  ensureIndividualPartnerPerson,
  ensurePartnerAdminPerson,
  type AdminPersonAction,
} from "../../../../workflows/partners/steps/ensure-partner-admin-person"
import type {
  MaintenanceChange,
  MaintenanceJob,
  MaintenanceJobResult,
} from "./registry"

/**
 * #2886 S1: give every existing partner admin the person behind it.
 *
 * New admins get theirs from the create workflows (ensurePartnerAdminPersonStep).
 * This job does the same for admins created before that, through the very same
 * function, so the backfill and a fresh signup cannot disagree.
 *
 * For each admin without `person_id`:
 *   - a person with the admin's email exists → use it (and link it to the
 *     partner if it has no partner yet)
 *   - it exists but belongs to ANOTHER partner → point the admin at it, no
 *     second link (a person has one partner until S2); listed in the preview
 *   - none exists → create one from the admin's name and email, and link it
 *
 * Then, for every `individual` partner with nobody in its People (one created
 * without a login, like Ratanlal): create a person from the partner's name and
 * add it. Shops and workshops without a login are left alone.
 *
 * No login, role or partner_id changes. Dry-run (default) lists every admin
 * and partner and what would happen.
 */

export const MAX_ADMIN_PERSON_SCAN = 5000

const paramsSchema = z.object({
  partner_id: z.string().min(1).optional(),
  limit: z.number().int().positive().max(MAX_ADMIN_PERSON_SCAN).optional().default(1000),
})

const NOTE: Record<AdminPersonAction, string> = {
  already_set: "already has a person",
  use_existing: "use the person with this email",
  create: "create a person from the admin's name and email",
  person_on_other_partner:
    "the person with this email belongs to another partner: point at it, no second link",
}

export const backfillPartnerAdminPersonJob: MaintenanceJob = {
  id: "backfill-partner-admin-person",
  label: "Backfill the person behind each partner admin",
  description: `#2886 S1. For every partner admin without a person: find the person with the same email or create one, link that person to the admin's partner, and store partner_admin.person_id. Then every 'individual' partner with nobody in its People (one made without a login) gets a person from its name. A person already on ANOTHER partner is pointed at but not linked again (one partner per person until memberships). Changes no login, role or partner_id. Dry-run lists what WOULD change. Optionally scope to one partner_id. Up to 'limit' admins per call (default 1000, max ${MAX_ADMIN_PERSON_SCAN}).`,
  params: [
    {
      name: "partner_id",
      type: "string",
      required: false,
      description: "Restrict to a single partner (default: all partners)",
    },
    {
      name: "limit",
      type: "number",
      required: false,
      description: `Max admins to process per call (default 1000, max ${MAX_ADMIN_PERSON_SCAN})`,
    },
  ],
  run: async (container, { dry_run, params }): Promise<MaintenanceJobResult> => {
    const parsed = paramsSchema.safeParse(params)
    if (!parsed.success) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        parsed.error.issues.map((i) => i.message).join("; ")
      )
    }
    const { partner_id, limit } = parsed.data

    const partnerService: any = container.resolve(PARTNER_MODULE)
    const filters: Record<string, unknown> = { person_id: null }
    if (partner_id) filters.partner_id = partner_id
    const [admins, total] = await partnerService.listAndCountPartnerAdmins(filters, {
      select: ["id", "email", "first_name", "last_name", "partner_id", "person_id"],
      take: limit,
      order: { created_at: "ASC" },
    })

    const changes: MaintenanceChange[] = []
    const errors: Array<{ id: string; message: string }> = []
    const counts: Record<AdminPersonAction, number> = {
      already_set: 0,
      use_existing: 0,
      create: 0,
      person_on_other_partner: 0,
    }
    let links = 0
    let written = 0

    for (const a of admins) {
      try {
        const r = await ensurePartnerAdminPerson(container, a, { dry_run })
        counts[r.action]++
        if (r.link_created) links++
        if (r.action === "already_set") continue
        changes.push({
          entity: "partner_admin",
          id: a.id,
          field: "person_id",
          before: null,
          after: r.person_id ?? "(new person)",
          note: `${NOTE[r.action]}${r.link_created ? "; link to partner" : ""} (partner ${a.partner_id}, ${a.email})`,
        })
        if (!dry_run) written++
      } catch (e: any) {
        errors.push({ id: a.id, message: e?.message ?? String(e) })
      }
    }

    // Pass 2: individual partners with nobody in their People.
    const pFilters: Record<string, unknown> = { workspace_type: "individual" }
    if (partner_id) pFilters.id = partner_id
    const individuals = await partnerService.listPartners(pFilters, {
      select: ["id", "name", "workspace_type"],
      take: limit,
      order: { created_at: "ASC" },
    })
    let individualPeople = 0
    for (const p of individuals) {
      try {
        const r = await ensureIndividualPartnerPerson(container, p, { dry_run })
        if (r.action !== "create") continue
        individualPeople++
        changes.push({
          entity: "partner",
          id: p.id,
          field: "people",
          before: [],
          after: r.person_id ?? "(new person)",
          note: `individual partner "${p.name}" has nobody in its People: create a person from its name and add it`,
        })
        if (!dry_run) written++
      } catch (e: any) {
        errors.push({ id: p.id, message: e?.message ?? String(e) })
      }
    }

    const verb = dry_run ? "Would set" : "Set"
    const capped =
      total > admins.length ? ` (capped at ${limit} of ${total}; re-run to continue)` : ""
    const summary = `${verb} the person on ${counts.use_existing + counts.create + counts.person_on_other_partner} admin(s): ${counts.use_existing} existing person, ${counts.create} new person, ${counts.person_on_other_partner} person on another partner (not linked again); ${links} partner link(s); ${dry_run ? "would add" : "added"} a person to ${individualPeople} individual partner(s) with nobody in People${
      errors.length ? `; ${errors.length} error(s)` : ""
    }${capped}.`

    return {
      job_id: backfillPartnerAdminPersonJob.id,
      dry_run,
      applied: !dry_run && written > 0,
      summary,
      changes,
      errors,
    }
  },
}

export default backfillPartnerAdminPersonJob
