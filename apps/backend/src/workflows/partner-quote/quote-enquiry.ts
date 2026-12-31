import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"

import { PARTNER_QUOTE_MODULE } from "../../modules/partner-quote"
import {
  enquiryRoleFor,
  normaliseSupplierIds,
  planSupplierSet,
  supplierDeclineProblem,
  supplierSetProblem,
  type EnquiryRow,
  type EnquirySupplierRow,
} from "../../modules/partner-quote/lib/enquiry"

/**
 * Producer enquiries (#2856) — every write.
 *
 * Ownership is checked INSIDE the steps, against rows read in the step, so no
 * route can call a write and forget the check. The rules themselves are the
 * pure functions in `modules/partner-quote/lib/enquiry.ts`.
 *
 * 🔴 Caller is neither buyer nor supplier → NOT_FOUND, never "not allowed": a
 * stranger must not learn that an enquiry id exists.
 */

export type EnquiryActor =
  | { type: "admin"; id?: string | null }
  | { type: "partner"; partner_id: string }

type EnquiryFields = {
  title?: string
  details?: string | null
  quantity?: number | null
  destination_country_code?: string | null
  for_customer_name?: string | null
  for_customer_email?: string | null
  for_customer_phone?: string | null
  ship_to_address_1?: string | null
  ship_to_city?: string | null
  ship_to_postal_code?: string | null
}

const FIELD_KEYS = [
  "title",
  "details",
  "quantity",
  "destination_country_code",
  "for_customer_name",
  "for_customer_email",
  "for_customer_phone",
  "ship_to_address_1",
  "ship_to_city",
  "ship_to_postal_code",
] as const

/**
 * One field's stored value. The country and the customer's email are lower
 * case; a blank email is null, because a non-null email is what addresses the
 * supplier's quote to the customer instead of the producer.
 */
const storedFieldValue = (key: (typeof FIELD_KEYS)[number], value: unknown): unknown => {
  if (key === "destination_country_code" && value) return String(value).toLowerCase()
  if (key === "for_customer_email") {
    const v = typeof value === "string" ? value.trim().toLowerCase() : ""
    return v || null
  }
  return value
}

const loadRow = async (container: any, id: string): Promise<EnquiryRow> => {
  const service: any = container.resolve(PARTNER_QUOTE_MODULE)
  const rows = await service.listPartnerQuoteEnquiries({ id }, { relations: ["suppliers"], take: 1 })
  const row = rows?.[0]
  if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Enquiry not found")
  return row
}

/** Every id must be a real partner. Named in the error so the admin can fix it. */
const assertPartnersExist = async (container: any, ids: string[]) => {
  if (!ids.length) return
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "partners", fields: ["id"], filters: { id: ids } })
  const have = new Set(((data ?? []) as any[]).map((p) => p.id))
  const missing = ids.filter((id) => !have.has(id))
  if (missing.length) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `Unknown partner(s): ${missing.join(", ")}`)
  }
}

const assertSupplierSet = async (container: any, buyerPartnerId: string | null, ids: string[]) => {
  const problem = supplierSetProblem(buyerPartnerId, ids)
  if (problem) throw new MedusaError(MedusaError.Types.INVALID_DATA, problem)
  await assertPartnersExist(container, ids)
}

// ===== Create ==============================================================

export type CreateQuoteEnquiryInput = EnquiryFields & {
  buyer_partner_id: string
  title: string
  supplier_partner_ids: string[]
  created_by_type: "admin" | "partner"
  created_by_id?: string | null
}

const createQuoteEnquiryStep = createStep(
  "create-quote-enquiry-step",
  async (input: CreateQuoteEnquiryInput, { container }) => {
    const service: any = container.resolve(PARTNER_QUOTE_MODULE)
    const supplierIds = normaliseSupplierIds(input.supplier_partner_ids)
    if (!supplierIds.length) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invite at least one supplier")
    }
    await assertPartnersExist(container, [input.buyer_partner_id])
    await assertSupplierSet(container, input.buyer_partner_id, supplierIds)

    const enquiry = await service.createPartnerQuoteEnquiries({
      buyer_partner_id: input.buyer_partner_id,
      title: input.title,
      details: input.details ?? null,
      quantity: input.quantity ?? null,
      destination_country_code: input.destination_country_code
        ? input.destination_country_code.toLowerCase()
        : null,
      for_customer_name: input.for_customer_name?.trim() || null,
      for_customer_email: storedFieldValue("for_customer_email", input.for_customer_email),
      for_customer_phone: input.for_customer_phone?.trim() || null,
      ship_to_address_1: input.ship_to_address_1?.trim() || null,
      ship_to_city: input.ship_to_city?.trim() || null,
      ship_to_postal_code: input.ship_to_postal_code?.trim() || null,
      status: "open",
      created_by_type: input.created_by_type,
      created_by_id: input.created_by_id ?? null,
    })
    await service.createPartnerQuoteEnquirySuppliers(
      supplierIds.map((supplier_partner_id) => ({
        enquiry_id: enquiry.id,
        supplier_partner_id,
        status: "invited",
      }))
    )
    return new StepResponse({ id: enquiry.id as string }, enquiry.id as string)
  },
  async (enquiryId, { container }) => {
    if (!enquiryId) return
    const service: any = container.resolve(PARTNER_QUOTE_MODULE)
    const rows = await service.listPartnerQuoteEnquirySuppliers({ enquiry_id: enquiryId }).catch(() => [])
    if (rows?.length) {
      await service.deletePartnerQuoteEnquirySuppliers(rows.map((r: any) => r.id)).catch(() => {})
    }
    await service.deletePartnerQuoteEnquiries([enquiryId]).catch(() => {})
  }
)

export const createQuoteEnquiryWorkflow = createWorkflow(
  "create-quote-enquiry",
  function (input: CreateQuoteEnquiryInput) {
    const created = createQuoteEnquiryStep(input)
    return new WorkflowResponse(created)
  }
)

// ===== Update (admin: everything; producer: wording, while open) ============

export type UpdateQuoteEnquiryInput = EnquiryFields & {
  id: string
  actor: EnquiryActor
  status?: "open" | "closed" | "cancelled"
  supplier_partner_ids?: string[]
}

const validateQuoteEnquiryUpdateStep = createStep(
  "validate-quote-enquiry-update-step",
  async (input: UpdateQuoteEnquiryInput, { container }) => {
    const row = await loadRow(container, input.id)

    // A shop's request opens by itself when the deposit arrives (#2984). Until
    // then nobody may be invited to it, by hand either.
    if (row.status === "awaiting_deposit") {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "The buyer has not paid the deposit yet, so this request can't be changed."
      )
    }
    if (!row.buyer_partner_id && input.for_customer_email !== undefined && !input.for_customer_email) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "This request came from a shop: its quotes go to the buyer, so the buyer's email is needed."
      )
    }

    if (input.actor.type === "partner") {
      const role = enquiryRoleFor(row, input.actor.partner_id)
      if (!role) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Enquiry not found")
      if (role !== "buyer") {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Only the producer who asked can edit this enquiry.")
      }
      if (row.status !== "open") {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `This enquiry is ${row.status} and can't be edited.`)
      }
      // The producer's surface carries wording only; the validator already
      // strips the rest, and this is the second line, not the first.
      if (input.status !== undefined || input.supplier_partner_ids !== undefined) {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Only an admin can change status or suppliers.")
      }
    }

    if (input.supplier_partner_ids !== undefined) {
      const ids = normaliseSupplierIds(input.supplier_partner_ids)
      if (!ids.length) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invite at least one supplier")
      await assertSupplierSet(container, row.buyer_partner_id, ids)
    }
    return new StepResponse({ ok: true })
  }
)

const updateQuoteEnquiryFieldsStep = createStep(
  "update-quote-enquiry-fields-step",
  async (input: UpdateQuoteEnquiryInput, { container }) => {
    const service: any = container.resolve(PARTNER_QUOTE_MODULE)
    const row: any = await loadRow(container, input.id)

    const patch: Record<string, unknown> = {}
    for (const key of FIELD_KEYS) {
      if (input[key] !== undefined) {
        patch[key] = storedFieldValue(key, input[key])
      }
    }
    if (input.actor.type === "admin" && input.status !== undefined) {
      patch.status = input.status
    }
    if (!Object.keys(patch).length) {
      return new StepResponse({ id: input.id }, null)
    }

    const previous: Record<string, unknown> = { id: input.id }
    for (const key of Object.keys(patch)) previous[key] = row[key] ?? null

    await service.updatePartnerQuoteEnquiries({ id: input.id, ...patch })
    return new StepResponse({ id: input.id }, previous)
  },
  async (previous, { container }) => {
    if (!previous) return
    const service: any = container.resolve(PARTNER_QUOTE_MODULE)
    await service.updatePartnerQuoteEnquiries(previous).catch(() => {})
  }
)

const setQuoteEnquirySuppliersStep = createStep(
  "set-quote-enquiry-suppliers-step",
  async (input: UpdateQuoteEnquiryInput, { container }) => {
    if (input.supplier_partner_ids === undefined || input.actor.type !== "admin") {
      return new StepResponse({ created: [] as string[], removed: [] as string[] }, null)
    }
    const service: any = container.resolve(PARTNER_QUOTE_MODULE)
    const row = await loadRow(container, input.id)
    const existing = (row.suppliers ?? []) as EnquirySupplierRow[]
    const plan = planSupplierSet(existing, input.supplier_partner_ids)

    const created: any[] = plan.create.length
      ? await service.createPartnerQuoteEnquirySuppliers(
          plan.create.map((supplier_partner_id) => ({
            enquiry_id: input.id,
            supplier_partner_id,
            status: "invited",
          }))
        )
      : []
    const removedRows = existing.filter((r) => plan.remove.includes(r.id))
    if (plan.remove.length) {
      await service.deletePartnerQuoteEnquirySuppliers(plan.remove)
    }
    return new StepResponse(
      { created: plan.create, removed: removedRows.map((r) => r.supplier_partner_id) },
      {
        enquiry_id: input.id,
        created_ids: (Array.isArray(created) ? created : [created]).map((r: any) => r.id),
        removed: removedRows.map((r) => ({ supplier_partner_id: r.supplier_partner_id, status: r.status })),
      }
    )
  },
  async (undo, { container }) => {
    if (!undo) return
    const service: any = container.resolve(PARTNER_QUOTE_MODULE)
    if (undo.created_ids.length) {
      await service.deletePartnerQuoteEnquirySuppliers(undo.created_ids).catch(() => {})
    }
    if (undo.removed.length) {
      await service
        .createPartnerQuoteEnquirySuppliers(
          undo.removed.map((r) => ({ enquiry_id: undo.enquiry_id, ...r }))
        )
        .catch(() => {})
    }
  }
)

export const updateQuoteEnquiryWorkflow = createWorkflow(
  "update-quote-enquiry",
  function (input: UpdateQuoteEnquiryInput) {
    validateQuoteEnquiryUpdateStep(input)
    const updated = updateQuoteEnquiryFieldsStep(input)
    const suppliers = setQuoteEnquirySuppliersStep(input)
    return new WorkflowResponse({ id: updated.id, suppliers })
  }
)

// ===== Supplier declines ====================================================

export type DeclineQuoteEnquiryInput = { id: string; partner_id: string }

const declineQuoteEnquiryStep = createStep(
  "decline-quote-enquiry-step",
  async (input: DeclineQuoteEnquiryInput, { container }) => {
    const service: any = container.resolve(PARTNER_QUOTE_MODULE)
    const row = await loadRow(container, input.id)
    const role = enquiryRoleFor(row, input.partner_id)
    if (!role) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Enquiry not found")
    if (role !== "supplier") {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Only an invited supplier can decline.")
    }
    const mine = (row.suppliers ?? []).find((s) => s.supplier_partner_id === input.partner_id)!
    const problem = supplierDeclineProblem(row, mine)
    if (problem) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, problem)

    await service.updatePartnerQuoteEnquirySuppliers({ id: mine.id, status: "declined" })
    return new StepResponse({ id: input.id }, { row_id: mine.id, status: mine.status })
  },
  async (undo, { container }) => {
    if (!undo) return
    const service: any = container.resolve(PARTNER_QUOTE_MODULE)
    await service.updatePartnerQuoteEnquirySuppliers({ id: undo.row_id, status: undo.status }).catch(() => {})
  }
)

export const declineQuoteEnquiryWorkflow = createWorkflow(
  "decline-quote-enquiry",
  function (input: DeclineQuoteEnquiryInput) {
    return new WorkflowResponse(declineQuoteEnquiryStep(input))
  }
)

// ===== A supplier's quote lands on the enquiry ==============================

export type MarkEnquirySupplierQuotedInput = {
  enquiry_id: string
  partner_id: string
  quote_id: string
}

const markEnquirySupplierQuotedStep = createStep(
  "mark-enquiry-supplier-quoted-step",
  async (input: MarkEnquirySupplierQuotedInput, { container }) => {
    const service: any = container.resolve(PARTNER_QUOTE_MODULE)
    const rows = await service.listPartnerQuoteEnquirySuppliers({
      enquiry_id: input.enquiry_id,
      supplier_partner_id: input.partner_id,
    })
    const mine = rows?.[0]
    if (!mine) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Enquiry not found")
    await service.updatePartnerQuoteEnquirySuppliers({
      id: mine.id,
      status: "quoted",
      quote_id: input.quote_id,
    })
    return new StepResponse(
      { id: mine.id as string },
      { id: mine.id, status: mine.status, quote_id: mine.quote_id ?? null }
    )
  },
  async (undo, { container }) => {
    if (!undo) return
    const service: any = container.resolve(PARTNER_QUOTE_MODULE)
    await service.updatePartnerQuoteEnquirySuppliers(undo).catch(() => {})
  }
)

export const markEnquirySupplierQuotedWorkflow = createWorkflow(
  "mark-enquiry-supplier-quoted",
  function (input: MarkEnquirySupplierQuotedInput) {
    return new WorkflowResponse(markEnquirySupplierQuotedStep(input))
  }
)
