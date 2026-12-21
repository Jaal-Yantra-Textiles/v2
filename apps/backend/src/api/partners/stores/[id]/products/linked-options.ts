/**
 * A partner product create may LINK a shared option (Colour, Size…) instead of
 * authoring its own: `options: [{ id, value_ids }]`, which core
 * `createProductsWorkflow` accepts as-is. The create form sends that shape when
 * the partner picks one of the shared options.
 *
 * Core checks none of the partner rules, so the route checks them first:
 *
 * - the option must be a SHARED one (`is_exclusive: false`). An exclusive
 *   option belongs to another product, very likely another partner's;
 * - `value_ids` must be given and non-empty. Omitting it links EVERY value on
 *   the option: all of Colour's palette onto a product that wanted two;
 * - every value must be on that option, and not another partner's own colour
 *   (`metadata.custom` + `metadata.partner_id`), the same rule
 *   `GET /partners/option-palettes` uses to hide them.
 */

export type SharedOptionRow = {
  id: string
  title: string
  is_exclusive: boolean
  values: Array<{ id: string; value: string; metadata?: Record<string, any> | null }>
}

/** PURE: the `{ id }` entries of a create body's `options`, as `{ id, value_ids }`. */
export const linkedOptionsInBody = (
  body: Record<string, any> | null | undefined
): Array<{ id: string; value_ids: unknown }> =>
  (Array.isArray(body?.options) ? body!.options : [])
    .filter((o: any) => o && typeof o === "object" && typeof o.id === "string")
    .map((o: any) => ({ id: o.id, value_ids: o.value_ids }))

/**
 * PURE: what is wrong with the linked options, in words a partner can act on.
 * Empty array = fine.
 */
export const linkedOptionProblems = (
  linked: Array<{ id: string; value_ids: unknown }>,
  rows: SharedOptionRow[],
  partnerId: string | null | undefined
): string[] => {
  const problems: string[] = []
  for (const link of linked) {
    const row = rows.find((r) => r.id === link.id)
    if (!row || row.is_exclusive !== false) {
      problems.push(`Option ${link.id} is not a shared option.`)
      continue
    }
    const ids = Array.isArray(link.value_ids)
      ? (link.value_ids as unknown[]).filter(
          (v): v is string => typeof v === "string" && v.length > 0
        )
      : []
    if (!ids.length) {
      problems.push(`Pick at least one ${row.title} value.`)
      continue
    }
    for (const valueId of ids) {
      const value = row.values.find((v) => v.id === valueId)
      const meta = (value?.metadata ?? {}) as Record<string, any>
      const othersOwn =
        !!meta.custom && !!meta.partner_id && meta.partner_id !== partnerId
      if (!value || othersOwn) {
        problems.push(`${row.title} has no value ${valueId}.`)
      }
    }
  }
  return problems
}
