import { isShawlHsCode } from "./slab"

/**
 * Which of these products are confirmed handmade shawls: JYT staff set the mark
 * AND the product's HSN is a shawl's. Everything that works out a GST rate asks
 * here, so a quote, a cart, an order edit and a recheck give the same answer.
 *
 * Never throws. If the mark cannot be read the product counts as unmarked,
 * which is the higher rate.
 *
 * `pg` is the shared Postgres connection (`ContainerRegistrationKeys.PG_CONNECTION`).
 */
export async function confirmedHandmadeShawls(
  pg: any,
  productIds: Array<string | null | undefined>,
  warn?: (message: string) => void
): Promise<Set<string>> {
  const ids = [...new Set(productIds.filter((id): id is string => Boolean(id)))]
  if (!pg || !ids.length) return new Set()
  try {
    const { rows } = await pg.raw(
      `select m.product_id, p.hs_code
         from handmade_shawl_mark m
         join product p on p.id = m.product_id
        where m.product_id = any(?) and m.is_confirmed and m.deleted_at is null`,
      [ids]
    )
    return new Set((rows ?? []).filter((r: any) => isShawlHsCode(r.hs_code)).map((r: any) => r.product_id))
  } catch (e: any) {
    warn?.(`[in-gst] could not read the handmade shawl marks, using the usual rate: ${e?.message ?? e}`)
    return new Set()
  }
}
