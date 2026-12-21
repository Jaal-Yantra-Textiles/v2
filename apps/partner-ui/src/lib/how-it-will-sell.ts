/**
 * "How it will sell": what a buyer will be able to do with each variant of a
 * product that is still being created, from the create form's own state.
 *
 * Every sentence here was checked against a real local run (store API add to
 * cart + completed orders, #2992), not assumed:
 * - stock not tracked: always orderable, nothing reserved;
 * - tracked, no backorder: created with the stock typed in the Stock column
 *   (blank = 0) at the partner's warehouse. At 0 add to cart is refused ("Some
 *   variant does not have the required inventory"); with N, N sell and the
 *   next is refused;
 * - tracked + backorder: orderable at 0; stock goes below 0;
 * - kit: one sale reserves `required_quantity` of each item; the store shows
 *   floor(available / required) for sale;
 * - kit ticked but no item picked: saved as an ordinary stock item of its own,
 *   at 0, so it behaves like "tracked, no backorder";
 * - a kit row with an item but no quantity is DROPPED on save;
 * - two variants kitting the same item share it: a backorder on one can use up
 *   the stock the other needs.
 *
 * PURE: returns i18n keys + params, so the wording lives in the translation
 * files and this logic is unit-tested.
 */

export type HowItSellsStep = "details" | "organize" | "options" | "variants" | "inventory"

export type Msg = { key: string; params?: Record<string, string | number> }

export type SellWarning = Msg & { step: HowItSellsStep | null; level: "warning" | "info" }

export type SellVariantInput = {
  title: string
  options?: Record<string, string>
  should_create?: boolean
  manage_inventory?: boolean
  allow_backorder?: boolean
  inventory_kit?: boolean
  /** Stock typed at create (#2992); blank = 0. Ignored for a kit. */
  stock_quantity?: number | string | null
  inventory?: Array<{
    inventory_item_id?: string | null
    required_quantity?: number | string | null
  }>
  prices?: Record<string, number | string | null | undefined>
}

/** Stock of the partner's items, by id: what they hold minus what is reserved. */
export type ItemStock = Record<string, { title: string; available: number }>

export type VariantSale = {
  title: string
  options: Record<string, string>
  /** Price in the store's default currency, or null when none is entered. */
  price: number | null
  stock: Msg
  /** How many can be bought now; null = no limit (not tracked or backorder). */
  available: number | null
  /** Add to cart works right after saving. null = depends on stock we could not read. */
  canBuy: boolean | null
}

const num = (v: unknown): number | null => {
  if (v === "" || v === null || v === undefined) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

const kitRows = (v: SellVariantInput) => {
  const rows = v.inventory ?? []
  const valid = rows
    .filter((r) => !!r.inventory_item_id && (num(r.required_quantity) ?? 0) > 0)
    .map((r) => ({ id: r.inventory_item_id as string, qty: num(r.required_quantity) as number }))
  const noQty = rows.filter(
    (r) => !!r.inventory_item_id && !((num(r.required_quantity) ?? 0) > 0)
  )
  return { valid, noQty }
}

/** PURE: one variant, as a buyer will meet it. */
export const describeVariantSale = (
  v: SellVariantInput,
  ctx: { currency: string; items: ItemStock }
): VariantSale => {
  const base = {
    title: v.title,
    options: v.options ?? {},
    price: num(v.prices?.[ctx.currency]),
  }
  const backorder = !!v.allow_backorder

  if (!v.manage_inventory) {
    return { ...base, stock: { key: "notTracked" }, available: null, canBuy: true }
  }

  const { valid } = kitRows(v)
  if (v.inventory_kit && valid.length) {
    const uses = valid
      .map((r) => `${r.qty} × ${ctx.items[r.id]?.title ?? r.id}`)
      .join(", ")
    const counts = valid.map((r) =>
      ctx.items[r.id] ? Math.floor(Math.max(ctx.items[r.id].available, 0) / r.qty) : null
    )
    const known = counts.every((c) => c !== null)
    const canSell = known ? Math.min(...(counts as number[])) : null

    if (backorder) {
      return { ...base, stock: { key: "kitBackorder", params: { uses } }, available: null, canBuy: true }
    }
    return {
      ...base,
      stock:
        canSell === null
          ? { key: "kitUnknown", params: { uses } }
          : { key: "kit", params: { uses, count: canSell } },
      available: canSell,
      canBuy: canSell === null ? null : canSell > 0,
    }
  }

  if (v.inventory_kit) {
    return {
      ...base,
      stock: { key: backorder ? "kitEmptyBackorder" : "kitEmpty" },
      available: backorder ? null : 0,
      canBuy: backorder,
    }
  }

  const qty = num(v.stock_quantity)
  const held = qty !== null && Number.isInteger(qty) && qty > 0 ? qty : 0

  if (backorder) {
    return {
      ...base,
      stock: held
        ? { key: "backorderInStock", params: { count: held } }
        : { key: "backorder" },
      available: null,
      canBuy: true,
    }
  }
  if (held) {
    return {
      ...base,
      stock: { key: "inStock", params: { count: held } },
      available: held,
      canBuy: true,
    }
  }
  return { ...base, stock: { key: "startsAtZero" }, available: 0, canBuy: false }
}

/** PURE: the warnings for the whole product, each pointing at the step that fixes it. */
export const productSaleWarnings = (input: {
  variants: SellVariantInput[]
  currency: string
  items: ItemStock
  hasPhoto: boolean
}): SellWarning[] => {
  const variants = input.variants.filter((v) => v.should_create !== false)
  const sales = variants.map((v) =>
    describeVariantSale(v, { currency: input.currency, items: input.items })
  )
  const warnings: SellWarning[] = []
  const names = (list: string[]) => list.join(", ")

  const atZero = sales.filter((s) => s.stock.key === "startsAtZero" || s.stock.key === "kitEmpty")
  if (atZero.length) {
    warnings.push({
      key: "soldOutAtStart",
      params: { names: names(atZero.map((s) => s.title)), count: atZero.length },
      step: "variants",
      level: "warning",
    })
  }

  const kitShort = sales.filter((s) => s.stock.key === "kit" && s.available === 0)
  if (kitShort.length) {
    warnings.push({
      key: "kitTooLittleStock",
      params: { names: names(kitShort.map((s) => s.title)) },
      step: "inventory",
      level: "warning",
    })
  }

  const noPrice = sales.filter((s) => s.price === null)
  if (noPrice.length) {
    warnings.push({
      key: "noPrice",
      params: { names: names(noPrice.map((s) => s.title)), currency: input.currency.toUpperCase() },
      step: "variants",
      level: "warning",
    })
  }

  const kitEmpty = variants.filter(
    (v) => v.manage_inventory && v.inventory_kit && !kitRows(v).valid.length
  )
  if (kitEmpty.length) {
    warnings.push({
      key: "kitNothingPicked",
      params: { names: names(kitEmpty.map((v) => v.title)) },
      step: "inventory",
      level: "warning",
    })
  }

  const kitNoQty = variants.filter(
    (v) => v.manage_inventory && v.inventory_kit && kitRows(v).noQty.length
  )
  if (kitNoQty.length) {
    warnings.push({
      key: "kitNoQuantity",
      params: { names: names(kitNoQty.map((v) => v.title)) },
      step: "inventory",
      level: "warning",
    })
  }

  // Two variants on the same kit item, one with backorder and one without.
  const kitted = variants.filter((v) => v.manage_inventory && v.inventory_kit)
  const byItem = new Map<string, SellVariantInput[]>()
  for (const v of kitted) {
    for (const r of kitRows(v).valid) {
      byItem.set(r.id, [...(byItem.get(r.id) ?? []), v])
    }
  }
  for (const [itemId, users] of byItem) {
    const withBackorder = users.filter((u) => u.allow_backorder)
    const without = users.filter((u) => !u.allow_backorder)
    if (withBackorder.length && without.length) {
      warnings.push({
        key: "sharedKitBackorder",
        params: {
          item: input.items[itemId]?.title ?? itemId,
          backorder: names(withBackorder.map((u) => u.title)),
          others: names(without.map((u) => u.title)),
        },
        step: "variants",
        level: "warning",
      })
    }
  }

  if (!input.hasPhoto) {
    warnings.push({ key: "noPhoto", step: "details", level: "warning" })
  }

  return warnings
}
