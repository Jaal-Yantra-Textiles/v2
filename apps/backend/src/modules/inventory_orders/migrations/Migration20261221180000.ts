import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * #2990 — JYT's own materials on a producer's bill.
 *
 * - `inventory_purchase_bill_material`: new table (the bill line).
 * - `inventory_material_earmark`: new table (JYT stock at a partner's
 *   warehouse, held for one producer).
 * - `inventory_purchase_bill_adjustment`: three more credit reasons and the
 *   material line a credit is for. The reason check is widened, never
 *   narrowed: every existing row stays valid.
 *
 * Hand-written idempotent DDL, like the module's other migrations.
 */
export class Migration20261221180000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`create table if not exists "inventory_purchase_bill_material" ("id" text not null, "design_id" text not null, "producer_partner_id" text not null, "inventory_item_id" text not null, "raw_material_id" text null, "title" text null, "unit" text null, "source" text check ("source" in ('jyt_location', 'earmark')) not null, "earmark_id" text null, "location_id" text not null, "maker_partner_id" text null, "quantity" numeric not null, "raw_quantity" jsonb not null, "accepted_quantity" numeric null, "raw_accepted_quantity" jsonb null, "consumed_quantity" numeric null, "raw_consumed_quantity" jsonb null, "unit_cost" numeric not null, "raw_unit_cost" jsonb not null, "fee_bps" integer not null, "gst_bps" integer not null, "cost_amount" numeric not null, "raw_cost_amount" jsonb not null, "fee_amount" numeric not null, "raw_fee_amount" jsonb not null, "gst_amount" numeric not null, "raw_gst_amount" jsonb not null, "freight_amount" numeric null, "raw_freight_amount" jsonb null, "freight_actual_amount" numeric null, "raw_freight_actual_amount" jsonb null, "amount" numeric not null, "raw_amount" jsonb not null, "terms" text check ("terms" in ('prepaid', 'on_account')) not null, "status" text check ("status" in ('claiming', 'awaiting_payment', 'active', 'lapsed', 'cancelled', 'closed')) not null default 'claiming', "reservation_id" text null, "expires_at" timestamptz null, "transfer_id" text null, "received_at" timestamptz null, "receipt" jsonb null, "shortfall_quantity" numeric null, "raw_shortfall_quantity" jsonb null, "shortfall_status" text check ("shortfall_status" in ('open', 'resolved')) null, "leftover_quantity" numeric null, "raw_leftover_quantity" jsonb null, "leftover_earmark_id" text null, "closed_at" timestamptz null, "replaces_line_id" text null, "bill_id" text not null, "metadata" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "inventory_purchase_bill_material_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_inventory_purchase_bill_material_bill_id" ON "inventory_purchase_bill_material" ("bill_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_inventory_purchase_bill_material_deleted_at" ON "inventory_purchase_bill_material" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_inventory_purchase_bill_material_design" ON "inventory_purchase_bill_material" ("design_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_inventory_purchase_bill_material_stock" ON "inventory_purchase_bill_material" ("inventory_item_id", "location_id") WHERE deleted_at IS NULL;`);
    this.addSql(`alter table if exists "inventory_purchase_bill_material" drop constraint if exists "inventory_purchase_bill_material_bill_id_foreign";`);
    this.addSql(`alter table if exists "inventory_purchase_bill_material" add constraint "inventory_purchase_bill_material_bill_id_foreign" foreign key ("bill_id") references "inventory_purchase_bill" ("id") on update cascade;`);

    this.addSql(`create table if not exists "inventory_material_earmark" ("id" text not null, "inventory_item_id" text not null, "location_id" text not null, "holder_partner_id" text null, "held_for_partner_id" text null, "held_for_design_id" text null, "quantity" numeric not null, "raw_quantity" jsonb not null, "unit_cost" numeric null, "raw_unit_cost" jsonb null, "status" text check ("status" in ('active', 'released')) not null default 'active', "reservation_id" text null, "source_inventory_order_id" text null, "note" text null, "created_by" text null, "released_at" timestamptz null, "metadata" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "inventory_material_earmark_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_inventory_material_earmark_deleted_at" ON "inventory_material_earmark" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_inventory_material_earmark_stock" ON "inventory_material_earmark" ("inventory_item_id", "location_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_inventory_material_earmark_held_for" ON "inventory_material_earmark" ("held_for_partner_id") WHERE deleted_at IS NULL;`);

    this.addSql(`alter table if exists "inventory_purchase_bill_adjustment" add column if not exists "purchase_bill_material_id" text null;`);
    this.addSql(`alter table if exists "inventory_purchase_bill_adjustment" drop constraint if exists "inventory_purchase_bill_adjustment_reason_check";`);
    this.addSql(`alter table if exists "inventory_purchase_bill_adjustment" add constraint "inventory_purchase_bill_adjustment_reason_check" check ("reason" in ('partial_credit', 'replacement_cheaper', 'replacements_exhausted', 'returned_to_producer', 'refund', 'maker_declined', 'material_short', 'material_withdrawn', 'material_quality'));`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "inventory_purchase_bill_adjustment" drop constraint if exists "inventory_purchase_bill_adjustment_reason_check";`);
    this.addSql(`alter table if exists "inventory_purchase_bill_adjustment" add constraint "inventory_purchase_bill_adjustment_reason_check" check ("reason" in ('partial_credit', 'replacement_cheaper', 'replacements_exhausted', 'returned_to_producer', 'refund', 'maker_declined'));`);
    this.addSql(`alter table if exists "inventory_purchase_bill_adjustment" drop column if exists "purchase_bill_material_id";`);
    this.addSql(`drop table if exists "inventory_material_earmark" cascade;`);
    this.addSql(`drop table if exists "inventory_purchase_bill_material" cascade;`);
  }
}
