/**
 * A maker's own fabric on a request: offered by the maker, verified by JYT
 * staff, and only then seen and chosen by the producer.
 */
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { DESIGN_INQUIRY_MODULE } from "../modules/design_inquiry"
import { type FabricOffer, mm, ownFabricProblem, replacedItems, replacedName, withoutReplaced } from "../modules/design_inquiry/lib/own-fabric-offer"
import { inquiryWriteRefusal } from "../modules/design_inquiry/lib/partner-inquiry-access"
import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { jytMaterialConfig } from "../modules/inventory_orders/lib/jyt-material"
import { type OwnFabricOnJob, ownFabricMetres, priceOwnFabric } from "../modules/inventory_orders/lib/own-fabric"
import { ruleOnRequest } from "../modules/inventory_orders/lib/sample-price"
import { createPartnerNotification } from "./notifications/create-partner-notification"
import { alertAdmin } from "./payments/purchase-bill-payu"
import { type SamplePrice, readSamplePrices } from "./sample-price"

const service = (container: any): any => container.resolve(DESIGN_INQUIRY_MODULE)
const notAllowed = (why: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, why)
const invalid = (why: string) => new MedusaError(MedusaError.Types.INVALID_DATA, why)

const ACCEPTED = "The producer already accepted your price, so the fabric can no longer change"
const FROM_SAMPLE = "The producer approved the sample in this fabric, so its name, its metres for one piece and its price stay. You can say how many metres you have now"

/** The offer each answer has now, by response id. Withdrawn ones are gone. */
export async function readFabricOffers(container: any, responseIds: string[]): Promise<Map<string, FabricOffer>> {
  if (!responseIds.length) return new Map()
  const rows: FabricOffer[] = await service(container).listDesignInquiryFabricOffers(
    { response_id: responseIds, status: ["pending", "verified", "rejected"] },
    { take: null }
  )
  return new Map(rows.map((r) => [r.response_id, r]))
}

/** Whether this maker may still offer (or change) a fabric here. */
export const mayOfferFabric = (inquiry: any, response: any): boolean =>
  !inquiryWriteRefusal(inquiry) &&
  !response.accepted_at &&
  !ownFabricProblem(inquiry, inquiry.fabric_mode === "pick_one" || !inquiry.facets?.materials?.length ? null : 0)

/** As the maker who gave it reads it. */
export const offerForMaker = (o: FabricOffer | undefined) =>
  o
    ? {
        id: o.id,
        name: o.name,
        price_per_metre: Number(o.price_per_metre),
        metres_per_piece: mm(o.metres_per_piece),
        metres_available: mm(o.metres_available),
        photo_urls: o.photo_urls,
        replaces_option: o.replaces_option,
        status: o.status,
        reason: o.reason,
        /** The approved sample was made in it: it stays as it is. */
        fixed: !!o.from_offer_id,
      }
    : null

export type OfferInput = {
  name: string
  price_per_metre: number
  metres_per_piece: number
  metres_available: number
  photo_urls: string[]
  replaces_option?: number | null
}

/** Take the live offer out, unless the producer has it already. Two presses, or an accept meanwhile, take turns on the answer's row. */
async function takeOut(trx: any, responseId: string, by: OfferInput | null): Promise<{ from_offer_id: string | null; replaces_option: number | null } | null> {
  const answer = ((await trx.raw(`select accepted_at from design_inquiry_response where id = ? for update`, [responseId]))?.rows ?? [])[0]
  if (answer?.accepted_at) throw notAllowed(ACCEPTED)
  const live = (
    (await trx.raw(
      `select id, from_offer_id, replaces_option, name, metres_per_piece, price_per_metre from design_inquiry_fabric_offer where response_id = ? and status <> 'withdrawn' and deleted_at is null for update`,
      [responseId]
    ))?.rows ?? []
  )[0]
  if (live?.from_offer_id) {
    const same = by && by.name.trim() === live.name && mm(by.metres_per_piece) === mm(live.metres_per_piece) && by.price_per_metre === Number(live.price_per_metre)
    if (!same) throw notAllowed(FROM_SAMPLE)
  }
  if (live) await trx.raw(`update design_inquiry_fabric_offer set status = 'withdrawn', updated_at = now() where id = ?`, [live.id])
  return live ?? null
}

/** The maker offers a fabric, or changes the one they offered: staff look at it (again) first. */
export async function offerOwnFabric(container: any, input: { inquiry: any; response: any; maker_name: string | null; offer: OfferInput }): Promise<FabricOffer> {
  const { inquiry, response, offer } = input
  const closed = inquiryWriteRefusal(inquiry)
  if (closed) throw notAllowed(closed)
  const replaces = offer.replaces_option ?? (inquiry.fabric_mode !== "pick_one" && (inquiry.facets?.materials ?? []).length === 1 ? 0 : null)
  const why = ownFabricProblem(inquiry, replaces)
  if (why) throw invalid(why)
  const need = ownFabricMetres(offer.metres_per_piece, Number(inquiry.facets?.quantity ?? 1))
  if (need > offer.metres_available) throw invalid(`${need} m are needed for this request, and you have ${offer.metres_available} m`)

  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const was = await pg.transaction((trx: any) => takeOut(trx, response.id, offer))
  let row: FabricOffer
  try {
    row = await service(container).createDesignInquiryFabricOffers({
      inquiry_id: inquiry.id,
      response_id: response.id,
      partner_id: response.partner_id,
      name: offer.name.trim(),
      price_per_metre: offer.price_per_metre,
      metres_per_piece: offer.metres_per_piece,
      metres_available: offer.metres_available,
      photo_urls: offer.photo_urls,
      replaces_option: was?.from_offer_id ? was.replaces_option : replaces,
      from_offer_id: was?.from_offer_id ?? null,
    })
  } catch (e: any) {
    // The one live offer per answer: another press was first.
    if (e?.code === "23505" || /already exists|duplicate key|unique/i.test(String(e?.message ?? ""))) throw notAllowed("Your fabric was just sent. Look at it again")
    throw e
  }
  await alertAdmin(
    container,
    "Verify a maker's own fabric",
    `${input.maker_name ?? "A maker"} offers ${row.name} at ₹${offer.price_per_metre} a metre on request ${inquiry.id}. The producer does not see it until you verify it (${row.id}, decide_maker_fabric).`
  )
  return row
}

export async function withdrawOwnFabric(container: any, response: any): Promise<void> {
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const had = await pg.transaction((trx: any) => takeOut(trx, response.id, null))
  if (!had) throw new MedusaError(MedusaError.Types.NOT_FOUND, "You have not offered a fabric on this request")
}

/** Staff: yes, the producer sees it; or no, with a reason the maker reads. Once. */
export async function decideMakerFabric(
  container: any,
  input: { offer_id: string; decision: "verify" | "reject"; reason?: string | null; user_id: string }
): Promise<void> {
  const reason = input.reason?.trim() || null
  if (input.decision === "reject" && !reason) throw invalid("Say why: the maker reads it")
  const [offer]: FabricOffer[] = await service(container).listDesignInquiryFabricOffers({ id: input.offer_id }, { take: 1 })
  if (!offer) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Fabric offer ${input.offer_id} not found`)
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const status = input.decision === "verify" ? "verified" : "rejected"
  const won = await pg.raw(
    `update design_inquiry_fabric_offer set status = ?, reason = ?, decided_by = ?, decided_at = now(), updated_at = now()
      where id = ? and status = 'pending' and deleted_at is null returning id`,
    [status, input.decision === "reject" ? reason : null, input.user_id, offer.id]
  )
  if (!(won?.rows ?? []).length) {
    throw notAllowed(offer.status === "withdrawn" ? "The maker took this fabric back" : "This fabric was already decided on, or the maker just changed it")
  }
  await createPartnerNotification(container, {
    partner_id: offer.partner_id,
    title: status === "verified" ? "Your fabric is verified" : "Your fabric was not accepted",
    description: status === "verified" ? `The producer can now choose ${offer.name}.` : `${offer.name}: ${reason}`,
    url: `/inquiries/${offer.inquiry_id}`,
    resource_type: "design_inquiry",
    resource_id: offer.inquiry_id,
    trigger_type: "maker_fabric_decided",
    idempotency_key: `maker_fabric_decided:${offer.id}`,
  } as any).catch(() => null)
}

/** For staff: who offers what, to whom, for which design. Newest first. */
export async function listMakerFabrics(container: any, input: { status?: string[]; id?: string; limit: number; offset: number }) {
  const [rows, count]: [any[], number] = await service(container).listAndCountDesignInquiryFabricOffers(
    { ...(input.id ? { id: input.id } : {}), ...(input.status?.length ? { status: input.status } : {}) },
    { take: input.limit, skip: input.offset, order: { created_at: "DESC" } }
  )
  if (!rows.length) return { fabric_offers: [], count }
  const inquiries: any[] = await service(container).listDesignInquiries({ id: rows.map((r) => r.inquiry_id) }, { take: null })
  const byId = new Map(inquiries.map((i) => [i.id, i]))
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const partnerIds = Array.from(new Set([...rows.map((r) => r.partner_id), ...inquiries.map((i) => i.requested_by_partner_id)].filter(Boolean)))
  const [partners, designs] = await Promise.all([
    query.graph({ entity: "partners", fields: ["id", "name"], filters: { id: partnerIds } }),
    query.graph({ entity: "design", fields: ["id", "name"], filters: { id: Array.from(new Set(inquiries.map((i) => i.design_id).filter(Boolean))) } }),
  ])
  const nameIn = (r: any, id: string | null | undefined) => (r.data ?? []).find((x: any) => x.id === id)?.name ?? null
  return {
    count,
    fabric_offers: rows.map((r) => {
      const i = byId.get(r.inquiry_id)
      const pieces = Number(i?.facets?.quantity ?? 1)
      return {
        ...offerForMaker(r)!,
        maker: { id: r.partner_id, name: nameIn(partners, r.partner_id) },
        producer: { id: i?.requested_by_partner_id ?? null, name: nameIn(partners, i?.requested_by_partner_id) },
        design: { id: i?.design_id ?? null, name: nameIn(designs, i?.design_id) },
        request_id: r.inquiry_id,
        purpose: i?.purpose ?? "production",
        pieces,
        metres_needed: ownFabricMetres(r.metres_per_piece, pieces),
        instead_of: i ? replacedName(i, r) : null,
        decided_by: r.decided_by ?? null,
        decided_at: r.decided_at ?? null,
        created_at: r.created_at,
      }
    }),
  }
}

/** Why the producer cannot take this fabric now, or null. */
export function whyNotThisFabric(offer: FabricOffer | null | undefined, response: { id: string }, pieces: number): string | null {
  if (!offer || offer.response_id !== response.id || offer.status !== "verified") return "This maker's fabric can no longer be chosen. Look at their price again"
  const need = ownFabricMetres(offer.metres_per_piece, pieces)
  return need > mm(offer.metres_available) ? `The maker has ${mm(offer.metres_available)} m of ${offer.name}, and ${need} m are needed` : null
}

/** What this fabric puts on the bill for these pieces. */
export const ownFabricFor = (offer: FabricOffer, pieces: number): OwnFabricOnJob => ({
  offer_id: offer.id,
  name: offer.name,
  metres_per_piece: mm(offer.metres_per_piece),
  ...priceOwnFabric({
    price_per_metre: Number(offer.price_per_metre),
    metres_per_piece: Number(offer.metres_per_piece),
    pieces,
    gst_bps: jytMaterialConfig().gst_bps,
  }),
})

export type MakerFabricChoice = {
  offer_id: string
  name: string
  photo_urls: string[]
  price_per_metre: number
  metres_per_piece: number
  /** For the pieces asked for. */
  metres: number
  metres_available: number
  /** The request's fabric it stands in for. */
  instead_of: string | null
  cost: number
  fee: number
  gst: number
  amount: number
  /** Send as `expected_amount` with the accept: their work and their fabric. Null until they gave a price. */
  job_amount: number | null
  /** On a sample: the rest of its price without the fabric it replaces. */
  sample_price: SamplePrice | null
  /** Everything, before the courier. */
  total: number | null
  /** The approved sample was made in it: accepting takes it. */
  required: boolean
  /** Why it cannot be taken now, in words. */
  blocked: string | null
  /** JYT fabric already set aside, unpaid, that it makes unneeded: not for this bill. */
  replaced_line_ids: string[]
}

/** The verified fabrics on these requests as their PRODUCER sees them, by response id. Pending and refused ones are not there. */
export async function readMakerFabricChoices(
  container: any,
  input: { producer_partner_id: string; design_id: string; inquiries: any[] }
): Promise<Map<string, MakerFabricChoice>> {
  const out = new Map<string, MakerFabricChoice>()
  const answers = input.inquiries.flatMap((i) => (i.responses ?? []).map((r: any) => ({ i, r })))
  const offers = await readFabricOffers(container, answers.filter(({ r }) => !r.accepted_at).map(({ r }) => r.id))
  const shown = answers
    .map(({ i, r }) => ({ i, r, offer: offers.get(r.id) }))
    .filter((x): x is { i: any; r: any; offer: FabricOffer } => x.offer?.status === "verified" && !!x.r.verdict && x.r.verdict !== "cannot_make")
  if (!shown.length) return out
  // One request per answer: two makers' fabrics may stand in for different materials.
  const samples = new Map<string, SamplePrice>()
  for (const { i, r, offer } of shown) {
    if (!ruleOnRequest(i)) continue
    const price = (
      await readSamplePrices(container, { ...input, inquiries: [{ ...withoutReplaced(i, offer), responses: [r] }], show_without_stock: true })
    ).get(r.id)
    if (price) samples.set(r.id, price)
  }
  const unneeded = Array.from(new Set(shown.flatMap(({ i, offer }) => replacedItems(i, offer))))
  const lines: any[] = unneeded.length
    ? await container.resolve(ORDER_INVENTORY_MODULE).listPurchaseBillMaterials(
        { design_id: input.design_id, producer_partner_id: input.producer_partner_id, inventory_item_id: unneeded, status: ["awaiting_payment"] },
        { take: null }
      )
    : []
  for (const { i, r, offer } of shown) {
    const pieces = Number(r.quantity ?? i.facets?.quantity ?? 1)
    const own = ownFabricFor(offer, pieces)
    const sample = samples.get(r.id) ?? null
    const work = ruleOnRequest(i) ? sample?.job?.amount ?? null : Number(r.indicative_price) > 0 ? Math.round(Number(r.indicative_price)) : null
    const rest = sample ? sample.total : work
    out.set(r.id, {
      offer_id: offer.id,
      name: offer.name,
      photo_urls: offer.photo_urls,
      price_per_metre: own.price_per_metre,
      metres_per_piece: own.metres_per_piece,
      metres: own.metres,
      metres_available: mm(offer.metres_available),
      instead_of: replacedName(i, offer),
      cost: own.cost,
      fee: own.fee,
      gst: own.gst,
      amount: own.amount,
      job_amount: work == null ? null : work + own.amount,
      sample_price: sample,
      total: rest == null ? null : rest + own.amount,
      required: !!offer.from_offer_id,
      blocked: whyNotThisFabric(offer, r, pieces),
      replaced_line_ids: lines.filter((l) => replacedItems(i, offer).includes(l.inventory_item_id)).map((l) => l.id),
    })
  }
  return out
}
