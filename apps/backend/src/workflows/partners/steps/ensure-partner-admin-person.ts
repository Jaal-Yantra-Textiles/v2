import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { Link } from "@medusajs/modules-sdk"

import { PARTNER_MODULE } from "../../../modules/partner"
import { PERSON_MODULE } from "../../../modules/person"
import partnerPersonLink from "../../../links/partner-person"

/**
 * #2886 S1: the person behind every partner admin.
 *
 * A partner admin is a human who can log in; a person is the human record the
 * rest of the platform uses (roster, folders, tasks, CRM). Until now they were
 * two unrelated rows. This finds or creates the admin's person by email, links
 * that person to the admin's partner, and stores `partner_admin.person_id`.
 *
 * Nothing reads `person_id` to decide access yet. Logins, roles and every
 * `partner_id` on money and production rows are unchanged.
 *
 * One rule to know: the partner ↔ person link is one-to-many (a person belongs
 * to ONE partner). If the admin's email already belongs to a person on another
 * partner, the admin still points at that person (it is the same human) but no
 * second link is made. S2's memberships lift that limit.
 */

export type AdminPersonAction =
  /** person_id already set: nothing to do */
  | "already_set"
  /** a person with this email exists and is free or already on this partner */
  | "use_existing"
  /** no person with this email: create one */
  | "create"
  /** a person with this email belongs to a DIFFERENT partner: point at it, don't link */
  | "person_on_other_partner"

/** PURE: decide one admin's action. Exported for unit testing. */
export function decideAdminPersonAction(input: {
  currentPersonId: string | null | undefined
  existingPersonId: string | null | undefined
  existingPersonPartnerId: string | null | undefined
  partnerId: string
}): AdminPersonAction {
  if (input.currentPersonId) return "already_set"
  if (!input.existingPersonId) return "create"
  if (input.existingPersonPartnerId && input.existingPersonPartnerId !== input.partnerId) {
    return "person_on_other_partner"
  }
  return "use_existing"
}

/** PURE: the spellings to look a person up by. Person emails are stored as typed. */
export function emailCandidates(email: string | null | undefined): string[] {
  const trimmed = String(email ?? "").trim()
  if (!trimmed) return []
  return Array.from(new Set([trimmed, trimmed.toLowerCase()]))
}

export type PartnerAdminForPerson = {
  id: string
  email: string
  first_name?: string | null
  last_name?: string | null
  partner_id: string
  person_id?: string | null
}

export type EnsureAdminPersonResult = {
  admin_id: string
  action: AdminPersonAction
  person_id: string | null
  /** true when the partner ↔ person link was (or would be) created */
  link_created: boolean
}

const findPersonByEmail = async (personService: any, email: string) => {
  for (const candidate of emailCandidates(email)) {
    const [hit] = await personService.listPeople({ email: candidate }, { take: 1 })
    if (hit) return hit
  }
  return null
}

const partnerOfPerson = async (container: any, personId: string): Promise<string | null> => {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: partnerPersonLink.entryPoint,
    fields: ["partner_id", "person_id"],
    filters: { person_id: personId },
  })
  return (data ?? [])[0]?.partner_id ?? null
}

/**
 * Find or create the admin's person, link it to the partner, set person_id.
 * `dry_run` reports what it would do and writes nothing.
 */
export async function ensurePartnerAdminPerson(
  container: any,
  admin: PartnerAdminForPerson,
  opts: { dry_run?: boolean } = {}
): Promise<EnsureAdminPersonResult> {
  const dry = !!opts.dry_run
  const partnerService: any = container.resolve(PARTNER_MODULE)
  const personService: any = container.resolve(PERSON_MODULE)

  if (admin.person_id) {
    return { admin_id: admin.id, action: "already_set", person_id: admin.person_id, link_created: false }
  }

  let person = await findPersonByEmail(personService, admin.email)
  const linkedPartnerId = person ? await partnerOfPerson(container, person.id) : null

  const action = decideAdminPersonAction({
    currentPersonId: admin.person_id,
    existingPersonId: person?.id,
    existingPersonPartnerId: linkedPartnerId,
    partnerId: admin.partner_id,
  })

  const needsLink = action === "create" || (action === "use_existing" && !linkedPartnerId)
  if (dry) {
    return { admin_id: admin.id, action, person_id: person?.id ?? null, link_created: needsLink }
  }

  if (action === "create") {
    const email = emailCandidates(admin.email).pop() ?? admin.email
    try {
      person = await personService.createPeople({
        first_name: (admin.first_name ?? "").trim() || email.split("@")[0],
        last_name: (admin.last_name ?? "").trim(),
        email,
        metadata: { source: "partner_admin", partner_admin_id: admin.id },
      })
    } catch (e) {
      // Unique email: someone created the person between our read and write.
      person = await findPersonByEmail(personService, admin.email)
      if (!person) throw e
    }
  }

  if (needsLink) {
    const remoteLink = container.resolve(ContainerRegistrationKeys.LINK) as Link
    await remoteLink.create({
      [PARTNER_MODULE]: { partner_id: admin.partner_id },
      [PERSON_MODULE]: { person_id: person.id },
    })
  }

  await partnerService.updatePartnerAdmins({ id: admin.id, person_id: person.id })

  return { admin_id: admin.id, action, person_id: person.id, link_created: needsLink }
}

/**
 * Workflow step: run after the admin exists. Best-effort on purpose. A
 * missing person must never undo a partner signup or a new admin, so a failure
 * is logged and the backfill job picks the admin up later.
 */
export const ensurePartnerAdminPersonStep = createStep(
  "ensure-partner-admin-person",
  async (input: { admin_id: string }, { container }) => {
    const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
    try {
      const partnerService: any = container.resolve(PARTNER_MODULE)
      const admin = await partnerService.retrievePartnerAdmin(input.admin_id, {
        select: ["id", "email", "first_name", "last_name", "partner_id", "person_id"],
      })
      const result = await ensurePartnerAdminPerson(container, admin)
      return new StepResponse(result)
    } catch (e: any) {
      logger?.warn?.(
        `[partner-admin-person] could not set the person for admin ${input.admin_id}: ${e?.message ?? e}`
      )
      return new StepResponse(null)
    }
  }
)

// ---- An individual partner with no login (Ratanlal) ------------------------
//
// An `individual` partner IS one human, but one created without a login has
// no admin, so the admin path above never gives it a person. This makes one
// from the partner's name. Only for `individual`: a no-login partner can also
// be a shop we buy from (#2386), which is not a person.

export type IndividualPartnerPersonAction = "not_individual" | "has_person" | "create"

/** PURE: decide one partner's action. Exported for unit testing. */
export function decideIndividualPartnerPersonAction(input: {
  workspaceType: string | null | undefined
  linkedPersonCount: number
}): IndividualPartnerPersonAction {
  if (input.workspaceType !== "individual") return "not_individual"
  if (input.linkedPersonCount > 0) return "has_person"
  return "create"
}

/** PURE: "Ratan Lal Behera" → { first_name: "Ratan", last_name: "Lal Behera" }. */
export function splitPartnerName(name: string | null | undefined): { first_name: string; last_name: string } {
  const parts = String(name ?? "").trim().split(/\s+/).filter(Boolean)
  return { first_name: parts[0] ?? "", last_name: parts.slice(1).join(" ") }
}

export type EnsureIndividualPersonResult = {
  partner_id: string
  action: IndividualPartnerPersonAction
  person_id: string | null
}

export async function ensureIndividualPartnerPerson(
  container: any,
  partner: { id: string; name: string; workspace_type?: string | null },
  opts: { dry_run?: boolean } = {}
): Promise<EnsureIndividualPersonResult> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: partnerPersonLink.entryPoint,
    fields: ["partner_id", "person_id"],
    filters: { partner_id: partner.id },
  })
  const linked = data ?? []
  const action = decideIndividualPartnerPersonAction({
    workspaceType: partner.workspace_type,
    linkedPersonCount: linked.length,
  })
  if (action !== "create" || opts.dry_run) {
    return { partner_id: partner.id, action, person_id: linked[0]?.person_id ?? null }
  }

  const personService: any = container.resolve(PERSON_MODULE)
  const { first_name, last_name } = splitPartnerName(partner.name)
  const person = await personService.createPeople({
    first_name: first_name || partner.name,
    last_name,
    metadata: { source: "individual_partner", partner_id: partner.id },
  })
  const remoteLink = container.resolve(ContainerRegistrationKeys.LINK) as Link
  await remoteLink.create({
    [PARTNER_MODULE]: { partner_id: partner.id },
    [PERSON_MODULE]: { person_id: person.id },
  })
  return { partner_id: partner.id, action, person_id: person.id }
}

/** Workflow step for the no-login create path. Best-effort, like the admin one. */
export const ensureIndividualPartnerPersonStep = createStep(
  "ensure-individual-partner-person",
  async (input: { partner_id: string }, { container }) => {
    const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
    try {
      const partnerService: any = container.resolve(PARTNER_MODULE)
      const partner = await partnerService.retrievePartner(input.partner_id, {
        select: ["id", "name", "workspace_type"],
      })
      return new StepResponse(await ensureIndividualPartnerPerson(container, partner))
    } catch (e: any) {
      logger?.warn?.(
        `[partner-admin-person] could not make the person for partner ${input.partner_id}: ${e?.message ?? e}`
      )
      return new StepResponse(null)
    }
  }
)
