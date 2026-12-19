import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import {
  albumReviewUrl,
  loadAlbumPhotos,
  loadAlbumReview,
  presentAlbumReviewLink,
} from "../../../../../../lib/album-review"
import { MEDIA_MODULE } from "../../../../../../modules/media"
import { generateInviteToken } from "../../../../../../modules/designer-invite/lib/token"
import { sendPartnerText } from "../../../../../../workflows/whatsapp/send-partner-text"
import { AdminCreateAlbumReviewLinkReq } from "./validators"

/**
 * Ask a partner about this folder's photos (#2909): mint a one-tap link and,
 * with `send_whatsapp: true`, WhatsApp it to them. The raw token is in the
 * response once; only its hash is stored.
 *
 * @route POST /admin/medias/folders/:folderId/review-links
 */
export const POST = async (
  req: AuthenticatedMedusaRequest<AdminCreateAlbumReviewLinkReq>,
  res: MedusaResponse
) => {
  const { folderId } = req.params as { folderId: string }
  const body = req.validatedBody
  const media: any = req.scope.resolve(MEDIA_MODULE)
  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)

  const folder = await media.retrieveFolder(folderId).catch(() => null)
  if (!folder) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Folder ${folderId} not found`)
  }
  const photos = await loadAlbumPhotos(req.scope, folderId)
  if (!photos.length) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Folder "${folder.name}" has no photos, so there is nothing to ask about.`
    )
  }
  const { data: partners } = await query.graph({
    entity: "partners",
    fields: ["id", "name"],
    filters: { id: body.partner_id },
  })
  const partner = partners?.[0]
  if (!partner) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Partner ${body.partner_id} not found`)
  }

  const { raw, hash } = generateInviteToken()
  const days = body.expires_in_days ?? 30
  const [link] = await media.createAlbumReviewLinks([
    {
      folder_id: folderId,
      partner_id: partner.id,
      token_hash: hash,
      label: body.label?.trim() || folder.name,
      expires_at: new Date(Date.now() + days * 24 * 60 * 60 * 1000),
      created_by: req.auth_context?.actor_id ?? null,
    },
  ])
  const url = albumReviewUrl(raw)

  let whatsapp: { sent: boolean; reason?: string } | null = null
  if (body.send_whatsapp) {
    const out = await sendPartnerText(req.scope as any, {
      partner_id: partner.id,
      context_type: "album_review_link",
      context_id: link.id,
      compose: ({ greet_name }) =>
        `Namaste ${greet_name}, we have ${photos.length} photos for you to look at: ${link.label}. ` +
        `Please swipe through them and, for each piece, tell us if it is mill-spun or hand-spun, ` +
        `and your wholesale and retail price range in rupees. ` +
        `Photos of the same piece can be put together and answered once. Open: ${url}`,
    }).catch((e: any) => ({ sent: false as const, reason: e?.message ?? "send_failed" }))
    whatsapp = out.sent ? { sent: true } : { sent: false, reason: (out as any).reason }
    if (out.sent) {
      await media.updateAlbumReviewLinks({ id: link.id, sent_at: new Date() })
      link.sent_at = new Date()
    }
  }

  res.status(201).json({
    review_link: presentAlbumReviewLink(link),
    url,
    photo_count: photos.length,
    partner: { id: partner.id, name: partner.name },
    whatsapp,
  })
}

/**
 * The folder's review links, newest first, each with the partner's answers as
 * cards.
 *
 * @route GET /admin/medias/folders/:folderId/review-links
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { folderId } = req.params as { folderId: string }
  const media: any = req.scope.resolve(MEDIA_MODULE)
  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)

  const links: any[] = await media.listAlbumReviewLinks(
    { folder_id: folderId },
    { order: { created_at: "DESC" }, take: 50 }
  )
  const partnerIds = [...new Set(links.map((l) => l.partner_id).filter(Boolean))]
  const { data: partners } = partnerIds.length
    ? await query.graph({ entity: "partners", fields: ["id", "name"], filters: { id: partnerIds } })
    : { data: [] }
  const names = new Map((partners ?? []).map((p: any) => [p.id, p.name]))

  const out = await Promise.all(
    links.map(async (l) => ({
      ...presentAlbumReviewLink(l),
      partner_name: l.partner_id ? names.get(l.partner_id) ?? null : null,
      ...(await loadAlbumReview(req.scope, l)),
    }))
  )
  res.json({ review_links: out })
}
