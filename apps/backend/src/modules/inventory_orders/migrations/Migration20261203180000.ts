import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * #2732 S1c — our quality checks on a producer's purchase.
 *
 * One row per decision (history, never an overwrite); the latest decides
 * whether the supplier may bill. New table only — no existing row changes.
 *
 * Hand-written idempotent DDL, like the module's other migrations.
 */
export class Migration20261203180000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "inventory_order_quality_check" ("id" text not null, "result" text check ("result" in ('passed', 'failed')) not null, "outcome" text check ("outcome" in ('replace', 'partial_credit')) null, "credit_amount" numeric null, "raw_credit_amount" jsonb null, "notes" text null, "photos" jsonb null, "decided_by" text null, "inventory_orders_id" text not null, "metadata" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "inventory_order_quality_check_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_inventory_order_quality_check_inventory_orders_id" ON "inventory_order_quality_check" ("inventory_orders_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_inventory_order_quality_check_deleted_at" ON "inventory_order_quality_check" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`alter table if exists "inventory_order_quality_check" drop constraint if exists "inventory_order_quality_check_inventory_orders_id_foreign";`);
    this.addSql(`alter table if exists "inventory_order_quality_check" add constraint "inventory_order_quality_check_inventory_orders_id_foreign" foreign key ("inventory_orders_id") references "inventory_orders" ("id") on update cascade;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "inventory_order_quality_check" cascade;`);
  }

}
