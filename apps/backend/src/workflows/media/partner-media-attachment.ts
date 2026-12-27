/**
 * Attach / detach a partner library file to a design, production run or
 * product (#3062 slice 5). Two records change — the attachment row and the
 * target's media list — so each is a step with an undo: a failure on the
 * second leaves neither half written.
 */
import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { MEDIA_MODULE } from "../../modules/media"
import {
  addUrlToDesign,
  addUrlToProduct,
  removeUrlFromDesign,
  removeUrlFromProduct,
  type AttachTargetType,
} from "../../lib/partner-media"

export type PartnerMediaAttachInput = {
  partner_id: string
  media_file_id: string
  url: string
  target_type: AttachTargetType
  target_id: string
  /** Resolved by the route after its ownership check. */
  design_id?: string
  product_id?: string
  is_thumbnail?: boolean
}

const createAttachmentStep = createStep(
  "partner-media-create-attachment",
  async (input: PartnerMediaAttachInput, { container }) => {
    const svc: any = container.resolve(MEDIA_MODULE)
    const [existing] = await svc.listMediaAttachments(
      { media_file_id: input.media_file_id, target_type: input.target_type, target_id: input.target_id },
      { take: 1 }
    )
    if (existing) return new StepResponse({ attachment: existing, created: false }, null)
    const attachment = await svc.createMediaAttachments({
      media_file_id: input.media_file_id,
      partner_id: input.partner_id,
      target_type: input.target_type,
      target_id: input.target_id,
      url: input.url,
      metadata: input.design_id ? { design_id: input.design_id } : input.product_id ? { product_id: input.product_id } : null,
    })
    return new StepResponse({ attachment, created: true }, attachment.id as string)
  },
  async (attachmentId: string | null, { container }) => {
    if (!attachmentId) return
    const svc: any = container.resolve(MEDIA_MODULE)
    await svc.deleteMediaAttachments(attachmentId)
  }
)

const addToTargetStep = createStep(
  "partner-media-add-to-target",
  async (input: PartnerMediaAttachInput, { container }) => {
    const thumb = !!input.is_thumbnail
    const r = input.design_id
      ? await addUrlToDesign(container, input.design_id, input.url, input.media_file_id, thumb)
      : await addUrlToProduct(container, input.product_id!, input.url, thumb)
    return new StepResponse(r, { ...input, ...r })
  },
  async (undo: any, { container }) => {
    if (!undo?.added) return
    if (undo.design_id) await removeUrlFromDesign(container, undo.design_id, undo.url, undo.previous_thumbnail)
    else if (undo.product_id) await removeUrlFromProduct(container, undo.product_id, undo.url, undo.previous_thumbnail)
  }
)

export const partnerMediaAttachWorkflow = createWorkflow(
  "partner-media-attach",
  (input: PartnerMediaAttachInput) => {
    const created = createAttachmentStep(input)
    addToTargetStep(input)
    return new WorkflowResponse(created)
  }
)

export type PartnerMediaDetachInput = {
  attachment_id: string
}

const removeFromTargetStep = createStep(
  "partner-media-remove-from-target",
  async (input: PartnerMediaDetachInput, { container }) => {
    const svc: any = container.resolve(MEDIA_MODULE)
    const att = await svc.retrieveMediaAttachment(input.attachment_id)
    const meta = (att.metadata ?? {}) as Record<string, any>
    if (meta.design_id) await removeUrlFromDesign(container, meta.design_id, att.url)
    else if (meta.product_id) await removeUrlFromProduct(container, meta.product_id, att.url)
    return new StepResponse(att, att)
  },
  async (att: any, { container }) => {
    if (!att) return
    const meta = (att.metadata ?? {}) as Record<string, any>
    if (meta.design_id) await addUrlToDesign(container, meta.design_id, att.url, att.media_file_id, false)
    else if (meta.product_id) await addUrlToProduct(container, meta.product_id, att.url, false)
  }
)

const deleteAttachmentStep = createStep(
  "partner-media-delete-attachment",
  async (input: PartnerMediaDetachInput, { container }) => {
    const svc: any = container.resolve(MEDIA_MODULE)
    await svc.softDeleteMediaAttachments(input.attachment_id)
    return new StepResponse({ id: input.attachment_id, detached: true }, input.attachment_id)
  },
  async (id: string, { container }) => {
    if (!id) return
    const svc: any = container.resolve(MEDIA_MODULE)
    await svc.restoreMediaAttachments(id)
  }
)

export const partnerMediaDetachWorkflow = createWorkflow(
  "partner-media-detach",
  (input: PartnerMediaDetachInput) => {
    removeFromTargetStep(input)
    const out = deleteAttachmentStep(input)
    return new WorkflowResponse(out)
  }
)
