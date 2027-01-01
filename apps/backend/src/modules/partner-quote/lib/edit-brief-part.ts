import { ContainerRegistrationKeys, generateEntityId, MedusaError } from "@medusajs/framework/utils"

/** Once a brief is quoted or closed, what she was quoted on must not move. */
const LOCKED = ["quoted", "closed"]

type QuoteFields = { unit_weight_grams?: number | null; hs_code?: string | null; handmade_shawl?: boolean }
export type BriefPartInput = QuoteFields & { title: string; quantity: number; min_quantity?: number | null; size?: string | null; position?: number }
export type BriefPartEdit = QuoteFields & { title?: string; quantity?: number; min_quantity?: number | null; size?: string | null; position?: number; hidden?: boolean }

/** A question's part must be in this brief, and a part's question names no other styles. */
export const assertQuestionPart = (
  q: { part_id?: string | null; option_ids?: string[] | null },
  options: Array<{ parts?: Array<{ id: string } | null> | null }> | null | undefined
) => {
  if (!q.part_id) return
  if (!(options ?? []).some((o) => (o?.parts ?? []).some((p) => p?.id === q.part_id))) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `Part ${q.part_id} is not in this brief.`)
  }
  if (q.option_ids?.length) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "A question inside a part is asked on that part's own style, so leave option_ids out.")
  }
}

const assertLeast = (quantity: number, least: number | null | undefined) => {
  if (least != null && least > quantity) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `The least the buyer may choose (${least}) is more than the part's ${quantity} pieces.`)
  }
}

/** Run a change with the brief row locked, so two people cannot pass the same check at once. */
const withBrief = async <T>(container: any, briefId: string, change: (trx: any) => Promise<T>): Promise<T> =>
  container.resolve(ContainerRegistrationKeys.PG_CONNECTION).transaction(async (trx: any) => {
    const [brief] = (
      await trx.raw(`select id, status from partner_quote_brief where id = ? and deleted_at is null for update`, [briefId])
    ).rows
    if (!brief) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Brief ${briefId} not found`)
    if (LOCKED.includes(brief.status)) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `This brief is ${brief.status}; its parts can no longer change.`)
    }
    return change(trx)
  })

/** Add a kind of piece to one style of a brief. Same link; every answer stays. Sends nothing. */
export const addBriefPart = async (
  container: any,
  briefId: string,
  optionId: string,
  part: BriefPartInput
): Promise<{ id: string }> =>
  withBrief(container, briefId, async (trx) => {
    const [option] = (
      await trx.raw(
        `select o.id, (select count(*)::int from partner_quote_brief_part p where p.option_id = o.id and p.deleted_at is null) as parts
           from partner_quote_brief_option o where o.id = ? and o.brief_id = ? and o.deleted_at is null`,
        [optionId, briefId]
      )
    ).rows
    // A style of another brief reads as not found, never as editable.
    if (!option) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Style ${optionId} not found on brief ${briefId}`)
    assertLeast(part.quantity, part.min_quantity)
    const id = generateEntityId(undefined, "qbpart")
    await trx.raw(
      `insert into partner_quote_brief_part (id, option_id, title, quantity, min_quantity, size, position, unit_weight_grams, hs_code, handmade_shawl) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, optionId, part.title, part.quantity, part.min_quantity ?? null, part.size ?? null, part.position ?? option.parts, part.unit_weight_grams ?? null, part.hs_code ?? null, !!part.handmade_shawl]
    )
    return { id }
  })

/**
 * Change one part. What she answered stays, also when the new number of
 * pieces no longer matches her colours: the page then says so.
 */
export const editBriefPart = async (container: any, briefId: string, partId: string, edit: BriefPartEdit): Promise<void> =>
  withBrief(container, briefId, async (trx) => {
    const [part] = (
      await trx.raw(
        `select p.id, p.option_id, p.hidden, p.quantity, p.min_quantity from partner_quote_brief_part p
           join partner_quote_brief_option o on o.id = p.option_id and o.deleted_at is null
          where p.id = ? and o.brief_id = ? and p.deleted_at is null`,
        [partId, briefId]
      )
    ).rows
    if (!part) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Part ${partId} not found on brief ${briefId}`)
    assertLeast(edit.quantity ?? part.quantity, edit.min_quantity !== undefined ? edit.min_quantity : part.min_quantity)

    if (edit.hidden === true && !part.hidden) {
      const [{ others, steps }] = (
        await trx.raw(
          `select (select count(*)::int from partner_quote_brief_part where option_id = ? and id <> ? and not hidden and deleted_at is null) as others,
                  (select count(*)::int from partner_quote_brief_step where part_id = ? and not hidden and deleted_at is null) as steps`,
          [part.option_id, partId, partId]
        )
      ).rows
      // Its steps hide with it, which would leave a style with nothing to pay for.
      if (!others && steps) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          "This is the only part the buyer can see in this style. Show another part first, or take its steps out of it."
        )
      }
    }

    const fields = (["title", "quantity", "min_quantity", "size", "position", "unit_weight_grams", "hs_code", "handmade_shawl", "hidden"] as const).filter((f) => edit[f] !== undefined)
    if (!fields.length) return
    await trx.raw(`update partner_quote_brief_part set ${fields.map((f) => `${f} = ?`).join(", ")}, updated_at = now() where id = ?`, [
      ...fields.map((f) => edit[f] as any),
      partId,
    ])
  })
