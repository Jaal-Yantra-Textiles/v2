/**
 * Where one of a partner's library files is showing (#3116).
 *
 * The library's own attach route records an attachment, but a photo can reach
 * a page without one: the older per-design and per-run photo routes write the
 * address straight onto the design, a product form writes it onto the product,
 * and the store editor writes it into the store's theme and pages. Deleting
 * the file from the library must say so.
 *
 * 🔴 Only the caller's own records are looked at: a design they may edit, a
 * product in their store, their own website. Another partner showing the same
 * address neither blocks the delete nor is ever named.
 */
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { getPartnerWebsite } from "../api/partners/storefront/helpers"
import { DESIGN_MODULE } from "../modules/designs"
import { PRODUCTION_RUNS_MODULE } from "../modules/production_runs"
import { WEBSITE_MODULE } from "../modules/website"
import { liveAttachments, mediaUrl, partnerMayEditDesign, type AttachTargetType } from "./partner-media"
import { producerOnRun } from "./producer-run-access"

export type MediaUse = {
  type: AttachTargetType | "storefront"
  id: string
  name: string
  /** Put there through the library, so it can be taken off with detach. */
  attached: boolean
}

export async function mediaFileUses(
  container: any,
  authContext: any,
  partnerId: string,
  file: { id: string; file_path?: string | null }
): Promise<MediaUse[]> {
  const url = mediaUrl(file)
  const [attachments, designs, products, storefront] = await Promise.all([
    liveAttachments(container, partnerId, file.id),
    url ? designsShowing(container, partnerId, url) : [],
    url ? productsShowing(container, partnerId, url) : [],
    url ? storefrontShowing(container, authContext, url) : [],
  ])
  return mergeUses(attachments, designs, products, storefront, await attachedNames(container, attachments))
}

type Named = { id: string; name: string }

/**
 * PURE — one entry per place. An attachment to a production run puts the photo
 * on that run's design, so the design is not listed a second time.
 */
export function mergeUses(
  attachments: any[],
  designs: Named[],
  products: Named[],
  storefront: Named[],
  names: Map<string, string>
): MediaUse[] {
  const covered = new Set<string>()
  const uses: MediaUse[] = attachments.map((a) => {
    const meta = (a.metadata ?? {}) as Record<string, any>
    covered.add(String(a.target_id))
    if (meta.design_id) covered.add(String(meta.design_id))
    return { type: a.target_type, id: a.target_id, name: names.get(a.target_id) ?? "", attached: true }
  })
  const add = (type: MediaUse["type"], rows: Named[]) => {
    for (const row of rows) {
      if (!covered.has(row.id)) uses.push({ type, id: row.id, name: row.name, attached: false })
    }
  }
  add("design", designs)
  add("product", products)
  add("storefront", storefront)
  return uses
}

const KIND_WORDS: Record<MediaUse["type"], string> = {
  design: "design",
  production_run: "production run",
  product: "product",
  storefront: "your online store",
}

/** PURE — "design "Indigo stole", your online store" for the refusal. */
export function describeUses(uses: MediaUse[]): string {
  const said = uses.slice(0, 5).map((u) => {
    if (u.type === "storefront") return `${KIND_WORDS.storefront} (${u.name})`
    return u.name ? `${KIND_WORDS[u.type]} "${u.name}"` : `a ${KIND_WORDS[u.type]}`
  })
  const more = uses.length - said.length
  return said.join(", ") + (more > 0 ? ` and ${more} more` : "")
}

/** Names of the records a file is attached to, for the partner to read. */
async function attachedNames(container: any, attachments: any[]): Promise<Map<string, string>> {
  const names = new Map<string, string>()
  const ids = (type: AttachTargetType, pick: (a: any) => string | undefined) => [
    ...new Set(attachments.filter((a) => a.target_type === type).map(pick).filter(Boolean) as string[]),
  ]
  const designOf = (a: any) => a.metadata?.design_id as string | undefined
  const designIds = [...new Set([...ids("design", designOf), ...ids("production_run", designOf)])]
  if (designIds.length && container.hasRegistration(DESIGN_MODULE)) {
    const svc: any = container.resolve(DESIGN_MODULE)
    const rows = await svc.listDesigns({ id: designIds }, { select: ["id", "name"], take: designIds.length })
    const byId = new Map<string, string>(rows.map((d: any) => [d.id, d.name]))
    for (const a of attachments) {
      const name = byId.get(designOf(a) ?? "")
      if (name) names.set(a.target_id, name)
    }
  }
  const productIds = ids("product", (a) => a.target_id)
  if (productIds.length) {
    const svc: any = container.resolve(Modules.PRODUCT)
    const rows = await svc.listProducts({ id: productIds }, { select: ["id", "title"], take: productIds.length })
    for (const p of rows) names.set(p.id, p.title)
  }
  return names
}

/** The partner's designs with this address among their photos, or as the cover. */
async function designsShowing(container: any, partnerId: string, url: string): Promise<Named[]> {
  // A store's own server does not run designs.
  if (!container.hasRegistration(DESIGN_MODULE)) return []
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const rows: Named[] = await pg("design")
    .select("id", "name")
    .whereNull("deleted_at")
    .andWhere((q: any) =>
      q.where("thumbnail_url", url).orWhereRaw("media_files @> ?::jsonb", [JSON.stringify([{ url }])])
    )
  const mine = await Promise.all(
    rows.map(
      async (d) =>
        (await partnerMayEditDesign(container, partnerId, d.id)) || (await partnerWorksOnDesign(container, partnerId, d.id))
    )
  )
  return rows.filter((_, i) => mine[i])
}

/** The maker of one of the design's runs, or the producer who hired them. */
async function partnerWorksOnDesign(container: any, partnerId: string, designId: string): Promise<boolean> {
  if (!container.hasRegistration(PRODUCTION_RUNS_MODULE)) return false
  const svc: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const runs = await svc.listProductionRuns(
    { design_id: designId },
    { select: ["id", "partner_id", "metadata"], take: null }
  )
  return runs.some((r: any) => r.partner_id === partnerId || producerOnRun(r) === partnerId)
}

/** Products sold in the partner's stores with this address as a photo or cover. */
async function productsShowing(container: any, partnerId: string, url: string): Promise<Named[]> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: partners } = await query.graph({
    entity: "partners",
    fields: ["stores.default_sales_channel_id"],
    filters: { id: partnerId },
  })
  const channels = new Set(
    ((partners?.[0]?.stores ?? []) as any[]).map((s) => s?.default_sales_channel_id).filter(Boolean)
  )
  if (!channels.size) return []
  const svc: any = container.resolve(Modules.PRODUCT)
  const found = await svc.listProducts(
    { $or: [{ thumbnail: url }, { images: { url } }] },
    { select: ["id", "title"], take: null }
  )
  if (!found.length) return []
  const { data } = await query.graph({
    entity: "products",
    fields: ["id", "title", "sales_channels.id"],
    filters: { id: found.map((p: any) => p.id) },
  })
  return (data as any[])
    .filter((p) => (p.sales_channels ?? []).some((c: any) => channels.has(c?.id)))
    .map((p) => ({ id: p.id, name: p.title }))
}

/** The partner's own website: its theme, its store design (live and draft), its pages. */
async function storefrontShowing(container: any, authContext: any, url: string): Promise<Named[]> {
  if (!container.hasRegistration(WEBSITE_MODULE)) return []
  const website = await getPartnerWebsite(authContext, container)
    .then((r) => r.website)
    .catch((e: any) => {
      // No storefront yet. Anything else must not read as "not used".
      if (e?.type === MedusaError.Types.NOT_FOUND) return null
      throw e
    })
  if (!website) return []
  const svc: any = container.resolve(WEBSITE_MODULE)
  const [latest, live, pages] = await Promise.all([
    svc.listWebsiteShellVersions({ website_id: website.id }, { take: 1, order: { version: "DESC" } }),
    website.published_shell_version
      ? svc.listWebsiteShellVersions({ website_id: website.id, version: website.published_shell_version }, { take: 1 })
      : [],
    svc.listPages({ website_id: website.id }, { relations: ["blocks"], take: null }),
  ])
  const shows = (value: unknown) => containsUrl(value, url)
  const out: Named[] = []
  if ([website.theme, website.metadata, latest[0]?.doc, live[0]?.doc].some(shows)) {
    out.push({ id: website.id, name: "store design" })
  }
  for (const page of pages) {
    const parts = [
      page.content,
      page.metadata,
      page.public_metadata,
      ...(page.blocks ?? []).flatMap((b: any) => [b.content, b.settings, b.metadata]),
    ]
    if (parts.some(shows)) out.push({ id: page.id, name: page.title })
  }
  return out
}

/**
 * PURE — is this address anywhere inside a JSON value or text? Not followed by
 * more of an address, so "a.jpg" is not found in "a.jpg.webp".
 */
export function containsUrl(value: unknown, url: string): boolean {
  if (!url || value === null || value === undefined) return false
  const text = typeof value === "string" ? value : JSON.stringify(value)
  for (let at = text.indexOf(url); at !== -1; at = text.indexOf(url, at + 1)) {
    if (!/[A-Za-z0-9._~%/-]/.test(text[at + url.length] ?? "")) return true
  }
  return false
}
