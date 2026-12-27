import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * One PayU transaction pays one purchase-bill payment.
 *
 * A unique index on `payu_txnid`. If old rows already share a txnid the index
 * is NOT created (a failed migration would stop every deploy): a notice is
 * raised instead, and the settle code still refuses a txnid already on another
 * payment. Find those rows with:
 *   select payu_txnid, array_agg(id) from inventory_purchase_bill_payment
 *    where payu_txnid is not null and deleted_at is null group by 1 having count(*) > 1;
 */
export class Migration20261227213700 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`
      do $$
      begin
        if exists (
          select 1 from "inventory_purchase_bill_payment"
           where "payu_txnid" is not null and "deleted_at" is null
           group by "payu_txnid" having count(*) > 1
        ) then
          raise notice 'inventory_purchase_bill_payment has a payu_txnid on two payments; unique index not created';
        else
          create unique index if not exists "IDX_inventory_purchase_bill_payment_payu_txnid_unique"
            on "inventory_purchase_bill_payment" ("payu_txnid")
            where "payu_txnid" is not null and "deleted_at" is null;
        end if;
      end $$;
    `)
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_inventory_purchase_bill_payment_payu_txnid_unique";`)
  }
}
