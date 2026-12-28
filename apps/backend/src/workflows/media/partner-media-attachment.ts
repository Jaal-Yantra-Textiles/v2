/**
 * Attach / detach a partner library file to a design, production run or
 * product (#3062 slice 5). Two records change — the attachment row and the
 * target's media list — so each is a step with an undo: a failure on the
 * second leaves neither half written.
 *
 * 🔴 Detach takes a URL off the target only when THIS attachment put it there
 * (`metadata.added_to_target`) and no other live attachment still uses it. A
 * partner assigned to a design could otherwise file a record with the owner's
 * image URL, attach it (a no-op: the URL is already there), detach it, and
 * strip the owner's image and thumbnail (#3131).
 */
import { createStep, createWorkflow, StepResponse, transform, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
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
  async ({ input, attachment_id, created }: { input: PartnerMediaAttachInput; attachment_id: string; created: boolean }, { container }) => {
    const thumb = !!input.is_thumbnail
    const r = input.design_id
      ? await addUrlToDesign(container, input.design_id, input.url, input.media_file_id, thumb)
      : await addUrlToProduct(container, input.product_id!, input.url, thumb)
    // Remember whether this attachment put the URL there: only then may its
    // detach take it off again. (A repeat attach of the same row keeps what
    // the first one recorded.)
    if (created) {
      const svc: any = container.resolve(MEDIA_MODULE)
      const att = await svc.retrieveMediaAttachment(attachment_id)
      await svc.updateMediaAttachments({
        id: attachment_id,
        metadata: {
          ...((att.metadata ?? {}) as Record<string, unknown>),
          added_to_target: r.added,
          ...(r.added && thumb ? { previous_thumbnail: r.previous_thumbnail } : {}),
        },
      })
    }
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
    addToTargetStep(
      transform({ input, created }, ({ input, created }) => ({
        input,
        attachment_id: String(created.attachment.id),
        created: !!created.created,
      }))
    )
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
    // Not put there by this attachment (or a row from before the flag): the
    // URL belongs to whoever added it — leave it.
    if (meta.added_to_target !== true) return new StepResponse(null, null)
    const sameUrl: any[] = await svc.listMediaAttachments({ url: att.url })
    const stillUsed = sameUrl.some((o) => {
      if (String(o.id) === String(att.id)) return false
      const m = (o.metadata ?? {}) as Record<string, any>
      return meta.design_id ? m.design_id === meta.design_id : !!meta.product_id && m.product_id === meta.product_id
    })
    if (stillUsed) return new StepResponse(null, null)
    if (meta.design_id) await removeUrlFromDesign(container, meta.design_id, att.url, meta.previous_thumbnail ?? null)
    else if (meta.product_id) await removeUrlFromProduct(container, meta.product_id, att.url, meta.previous_thumbnail ?? null)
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
