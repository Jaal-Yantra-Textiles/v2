import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

/** Once a brief is quoted or closed, what she was quoted on must not move. */
const LOCKED = ["quoted", "closed"]

export type BriefOptionEdit = { title?: string; description?: string | null; hidden?: boolean }

/**
 * Change one style of a brief: its title, its description, or whether the
 * buyer sees it. Same link; every answer stays. Sends nothing.
 *
 * Hiding keeps two promises: she always has a style to look at, and her pick
 * is never dropped without a clear successor. So the last shown style cannot
 * be hidden, and the one she picked only when exactly one other is left, which
 * then becomes her pick.
 *
 * The brief row is locked for the whole change, so two people hiding a style
 * each cannot hide both.
 */
export const editBriefOption = async (
  container: any,
  briefId: string,
  optionId: string,
  edit: BriefOptionEdit
): Promise<void> => {
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  await pg.transaction(async (trx: any) => {
    const [brief] = (
      await trx.raw(`select id, status from partner_quote_brief where id = ? and deleted_at is null for update`, [briefId])
    ).rows
    if (!brief) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Brief ${briefId} not found`)

    const options: Array<{ id: string; title: string; hidden: boolean; buyer_selected: boolean }> = (
      await trx.raw(
        `select id, title, hidden, buyer_selected from partner_quote_brief_option
          where brief_id = ? and deleted_at is null order by position, id`,
        [briefId]
      )
    ).rows
    // A style of another brief reads as not found, never as editable.
    const option = options.find((o) => o.id === optionId)
    if (!option) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Style ${optionId} not found on brief ${briefId}`)

    if (LOCKED.includes(brief.status)) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `This brief is ${brief.status}; its styles can no longer change.`)
    }

    if (edit.hidden === true && !option.hidden) {
      const left = options.filter((o) => !o.hidden && o.id !== optionId)
      if (!left.length) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          "This is the only style the buyer can see. Show another one before hiding it."
        )
      }
      if (option.buyer_selected) {
        if (left.length > 1) {
          throw new MedusaError(
            MedusaError.Types.NOT_ALLOWED,
            `The buyer picked "${option.title}". Hide the other styles first, until one is left: that one then becomes the pick.`
          )
        }
        await trx.raw(`update partner_quote_brief_option set buyer_selected = true, updated_at = now() where id = ?`, [left[0].id])
      }
    }

    // A style that was hidden is never a pick, and does not come back as one.
    const visibility = edit.hidden !== undefined && edit.hidden !== option.hidden
    const set: string[] = []
    const values: unknown[] = []
    if (edit.title !== undefined) set.push("title = ?"), values.push(edit.title)
    if (edit.description !== undefined) set.push("description = ?"), values.push(edit.description)
    if (visibility) set.push("hidden = ?", "buyer_selected = false"), values.push(edit.hidden)
    if (!set.length) return
    await trx.raw(`update partner_quote_brief_option set ${set.join(", ")}, updated_at = now() where id = ?`, [...values, optionId])
  })
}
