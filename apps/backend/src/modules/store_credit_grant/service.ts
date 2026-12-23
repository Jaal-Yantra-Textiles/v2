import type { Context } from "@medusajs/framework/types"
import { InjectTransactionManager, MedusaContext, MedusaService } from "@medusajs/framework/utils"

import StoreCreditGrant from "./models/store-credit-grant"
import StoreCreditRedemption from "./models/store-credit-redemption"

/**
 * Scoped store credit: who was given how much, for which store, paid for by
 * whom (`StoreCreditGrant`), and where it was spent (`StoreCreditRedemption`).
 * The rules live in `src/lib/store-credit/`.
 */
class StoreCreditGrantService extends MedusaService({ StoreCreditGrant, StoreCreditRedemption }) {
  /**
   * Claim the right to give a redemption's credit back, ONCE.
   *
   * One statement: the row is stamped only if it is not stamped yet. Two
   * cancel events racing each other both run it; exactly one gets `true` and
   * only that one may credit the account. A read-then-write could let both
   * through and give the money back twice.
   */
  @InjectTransactionManager()
  async claimRedemptionRestore(
    id: string,
    amount: number,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<boolean> {
    const manager = sharedContext.transactionManager as any
    const rows = await manager.execute(
      `update "store_credit_redemption"
          set "restored_at" = now(), "restored_amount" = ?, "raw_restored_amount" = ?::jsonb, "updated_at" = now()
        where "id" = ? and "restored_at" is null and "deleted_at" is null
        returning "id"`,
      [amount, JSON.stringify({ value: String(amount), precision: 20 }), id]
    )
    return (rows?.length ?? 0) === 1
  }

  /** Undo a claim whose credit could not be written, so a later run can try again. */
  @InjectTransactionManager()
  async releaseRedemptionRestore(id: string, @MedusaContext() sharedContext: Context = {}): Promise<void> {
    const manager = sharedContext.transactionManager as any
    await manager.execute(
      `update "store_credit_redemption"
          set "restored_at" = null, "restored_amount" = null, "raw_restored_amount" = null, "updated_at" = now()
        where "id" = ?`,
      [id]
    )
  }
}

export default StoreCreditGrantService
