import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * #2732 S1c-b — replacing a purchase that failed our quality check, and the
 * money that comes back to the producer.
 *
 * - `inventory_orders.replaces_order_id`: a replacement points at the purchase
 *   it replaces. Nullable, no default — every existing row reads "not a
 *   replacement", which is what they are.
 * - `inventory_purchase_bill_adjustment`: credits and refunds on a bill. New
 *   table only.
 *
 * Hand-written idempotent DDL, like the module's other migrations.
 */
export class Migration20261203210000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "inventory_orders" add column if not exists "replaces_order_id" text null;`);

    this.addSql(`create table if not exists "inventory_purchase_bill_adjustment" ("id" text not null, "kind" text check ("kind" in ('credit', 'refund')) not null, "reason" text check ("reason" in ('partial_credit', 'replacement_cheaper', 'replacements_exhausted', 'returned_to_producer', 'refund')) not null, "amount" numeric not null, "raw_amount" jsonb not null, "status" text check ("status" in ('active', 'cancelled')) not null default 'active', "inventory_order_id" text null, "method" text null, "reference" text null, "notes" text null, "created_by" text null, "bill_id" text not null, "metadata" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "inventory_purchase_bill_adjustment_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_inventory_purchase_bill_adjustment_bill_id" ON "inventory_purchase_bill_adjustment" ("bill_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_inventory_purchase_bill_adjustment_deleted_at" ON "inventory_purchase_bill_adjustment" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`alter table if exists "inventory_purchase_bill_adjustment" drop constraint if exists "inventory_purchase_bill_adjustment_bill_id_foreign";`);
    this.addSql(`alter table if exists "inventory_purchase_bill_adjustment" add constraint "inventory_purchase_bill_adjustment_bill_id_foreign" foreign key ("bill_id") references "inventory_purchase_bill" ("id") on update cascade;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "inventory_purchase_bill_adjustment" cascade;`);
    this.addSql(`alter table if exists "inventory_orders" drop column if exists "replaces_order_id";`);
  }

}
