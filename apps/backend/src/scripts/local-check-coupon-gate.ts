import { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createCartWorkflow, createPromotionsWorkflow, updateCartPromotionsWorkflow } from "@medusajs/medusa/core-flows"

import PartnerStoreLink from "../links/partner-stores-link"
import { storeOwnerOfChannel } from "../lib/platform-coupon-gate"

// LOCAL ONLY check for #3014. Not for prod.
const PARTNER = "01KPEYVFNR4VA13KMEJQWK7ZPX"
const CHANNEL = "sc_01KPSE6ZQATAQ8JQBDBHJ6573A"
const REGION = "reg_01KPSE6ZRA7YGX27ZSDR86528K"
const VARIANT = "variant_01KPSE8WN36BKTNXE71T53GR6G"

export default async function run({ container }: ExecArgs) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const partnerService: any = container.resolve("partner")
  const promo: any = container.resolve(Modules.PROMOTION)
  const out: string[] = []
  const say = (s: string) => { out.push(s); console.log("CHK " + s) }

  const code = `ADMINCHK${Date.now()}`
  await createPromotionsWorkflow(container).run({
    input: { promotionsData: [{ code, type: "standard", status: "active", is_automatic: false,
      application_method: { type: "percentage", target_type: "order", allocation: "across", value: 10 } } as any] },
  })

  const newCart = async () => {
    const { result } = await createCartWorkflow(container).run({
      input: { region_id: REGION, sales_channel_id: CHANNEL, currency_code: "inr", items: [{ variant_id: VARIANT, quantity: 1 }] } as any,
    })
    return (result as any).id as string
  }
  const apply = async (cartId: string, c: string) => {
    try {
      await updateCartPromotionsWorkflow(container).run({ input: { cart_id: cartId, promo_codes: [c], action: "add" } as any })
    } catch (e: any) { return `REFUSED: ${e.message}` }
    const { data } = await query.graph({ entity: "cart", fields: ["id", "discount_total", "items.adjustments.code"], filters: { id: cartId } })
    const codes = (data[0].items || []).flatMap((i: any) => (i.adjustments || []).map((a: any) => a.code))
    return `applied, discount ${Number(data[0].discount_total)} codes ${JSON.stringify([...new Set(codes)])}`
  }

  await partnerService.updatePartners({ id: PARTNER, accepts_platform_coupons: false })
  say(`owner of partner channel: ${JSON.stringify(await storeOwnerOfChannel(container, CHANNEL))}`)
  say(`switch OFF, JYT code -> ${await apply(await newCart(), code)}`)
  say(`switch OFF, partner's own WELCOME10 -> ${await apply(await newCart(), "WELCOME10")}`)
  say(`switch OFF, unknown code -> ${await apply(await newCart(), "NOSUCHCODE")}`)

  await partnerService.updatePartners({ id: PARTNER, accepts_platform_coupons: true })
  say(`switch ON, JYT code -> ${await apply(await newCart(), code)}`)
  await partnerService.updatePartners({ id: PARTNER, accepts_platform_coupons: false })

  // A store no partner owns reads as JYT's own.
  const { data: links } = await query.graph({ entity: PartnerStoreLink.entryPoint, fields: ["store_id"] })
  const owned = new Set((links || []).map((l: any) => l.store_id))
  const { data: stores } = await query.graph({ entity: "store", fields: ["id", "name", "default_sales_channel_id"] })
  const ours = (stores || []).find((s: any) => !owned.has(s.id) && s.default_sales_channel_id)
  say(`JYT store "${ours?.name}" owner: ${JSON.stringify(await storeOwnerOfChannel(container, ours?.default_sales_channel_id))}`)

  const made = await promo.listPromotions({ code: [code] }, { select: ["id"] })
  await promo.deletePromotions(made.map((p: any) => p.id))
  say(`cleaned test coupon ${code}; switch left OFF`)
}
