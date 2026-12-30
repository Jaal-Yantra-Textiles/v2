import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

import { WEBSITE_MODULE } from "../../../../../../modules/website"
import type WebsiteService from "../../../../../../modules/website/service"
import { adminPartnerWebsite } from "../shell/helpers"

const notFound = (what: string) => new MedusaError(MedusaError.Types.NOT_FOUND, `${what} not found on this partner's website`)

/** The page, only if it is on the website of the partner named in the path. */
export async function adminPartnerPage(partnerId: string, pageId: string, container: MedusaContainer) {
  const { partner, website } = await adminPartnerWebsite(partnerId, container)
  const service: WebsiteService = container.resolve(WEBSITE_MODULE)
  const [page] = (await service.listPages({ id: pageId } as any, { relations: ["blocks"], take: 1 } as any)) as any[]
  if (!page || page.website_id !== website.id) throw notFound("Page")
  return { partner, website, page }
}

/** The block, only if it is on that page. */
export async function adminPartnerBlock(partnerId: string, pageId: string, blockId: string, container: MedusaContainer) {
  const found = await adminPartnerPage(partnerId, pageId, container)
  const block = (found.page.blocks ?? []).find((b: any) => b.id === blockId)
  if (!block) throw notFound("Block")
  return { ...found, block }
}

export const pageSummary = (page: any) => ({
  id: page.id,
  title: page.title,
  slug: page.slug,
  status: page.status,
})
