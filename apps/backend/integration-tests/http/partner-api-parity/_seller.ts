/**
 * One invented partner with a store, a product, a flat shipping option and
 * helpers to write up a draft and turn it into an order.
 */
const PASSWORD = "supersecret"

/** The response either way: these specs read refusals as often as successes. */
export const settle = (p: Promise<any>): Promise<any> => p.catch((e: any) => {
  if (!e?.response) throw e
  return e.response
})

/** Every staged action of a preview. Medusa hangs them on the lines and shipping methods they touch. */
export const stagedActions = (preview: any): any[] =>
  [...(preview.items ?? []), ...(preview.shipping_methods ?? [])].flatMap((x: any) => x.actions ?? [])

/** The id of the one staged action of a kind; fails loudly when it is not there. */
export const actionId = (preview: any, type: string): string => {
  const hit = stagedActions(preview).find((a: any) => a.action === type)
  if (!hit) throw new Error(`no ${type} in ${JSON.stringify(stagedActions(preview).map((a: any) => a.action))}`)
  return hit.id
}

export async function makeSeller(api: any, adminHeaders: Record<string, any>, tag: string) {
  const unique = `${tag}${Date.now()}${Math.random().toString(36).slice(2, 6)}`
  const email = `seller-${unique}@medusa-test.com`
  await api.post("/auth/partner/emailpass/register", { email, password: PASSWORD })
  const login1 = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
  const partnerRes = await api.post(
    "/partners",
    { name: `Seller ${unique}`, handle: `seller-${unique}`, admin: { email, first_name: "Test", last_name: "Seller" } },
    { headers: { Authorization: `Bearer ${login1.data.token}` } }
  )
  const login2 = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
  const auth = { headers: { Authorization: `Bearer ${login2.data.token}` } }

  const store = (
    await api.post(
      "/partners/stores",
      {
        store: { name: `Store ${unique}`, supported_currencies: [{ currency_code: "inr", is_default: true }] },
        region: { name: "India", currency_code: "inr", countries: ["in"] },
        location: {
          name: "Workshop",
          address: { address_1: "1 Test Road", city: "Testpur", postal_code: "110001", country_code: "IN" },
        },
      },
      auth
    )
  ).data

  const zones = (
    await api.get(`/admin/stock-locations/${store.location.id}?fields=*fulfillment_sets,fulfillment_sets.service_zones.id`, adminHeaders)
  ).data.stock_location.fulfillment_sets.flatMap((s: any) => s.service_zones.map((z: any) => z.id))
  const existing = (await api.get(`/admin/shipping-options?service_zone_id=${zones[0]}`, adminHeaders)).data.shipping_options[0]
  const makeOption = async (amount: number) =>
    (
      await api.post(
        `/partners/stores/${store.store.id}/shipping-options`,
        {
          name: `Flat ${amount}`,
          price_type: "flat",
          provider_id: "manual_manual",
          service_zone_id: zones[0],
          shipping_profile_id: existing.shipping_profile_id,
          type: { label: "Flat", description: "Flat", code: `flat-${amount}` },
          prices: [{ amount, currency_code: "inr" }],
        },
        auth
      )
    ).data.shipping_option.id as string
  const optionId = await makeOption(120)

  const product = (
    await api.post(`/partners/stores/${store.store.id}/products/quick`, { title: `Stole ${unique}`, price: 1000, stock_quantity: 50 }, auth)
  ).data.product
  const variantId = product.variants[0].id as string

  const makeDraft = async () =>
    (
      await api.post(
        "/partners/draft-orders",
        {
          customer: { type: "individual", email: `buyer-${unique}-${Math.random().toString(36).slice(2, 7)}@medusa-test.com`, first_name: "Test", last_name: "Buyer" },
          items: [{ variant_id: variantId, quantity: 2, unit_price: 1000 }],
          shipping_address: { address_1: "2 Test Road", city: "Testpur", postal_code: "110001", country_code: "in" },
        },
        auth
      )
    ).data.draft_order
  const makeOrder = async () => {
    const draft = await makeDraft()
    return (await api.post(`/partners/draft-orders/${draft.id}/convert`, {}, auth)).data.order.id as string
  }
  const makeCoupon = async (body: Record<string, any> = {}) =>
    (
      await api.post(
        "/partners/promotions",
        {
          code: `C${Math.random().toString(36).slice(2, 9).toUpperCase()}`,
          type: "standard",
          status: "active",
          application_method: { type: "percentage", target_type: "order", value: 10 },
          ...body,
        },
        auth
      )
    ).data.promotion
  const makeCampaign = async (body: Record<string, any> = {}) =>
    (await api.post("/partners/campaigns", { name: "Festive", campaign_identifier: `fest-${Math.random().toString(36).slice(2, 10)}`, ...body }, auth)).data
      .campaign

  return { auth, partnerId: partnerRes.data.partner.id as string, storeId: store.store.id as string, optionId, makeOption, variantId, makeDraft, makeOrder, makeCoupon, makeCampaign }
}

export type Seller = Awaited<ReturnType<typeof makeSeller>>
