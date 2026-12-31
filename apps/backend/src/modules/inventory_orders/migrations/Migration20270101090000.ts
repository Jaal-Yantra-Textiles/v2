import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** The no-sign-in link of the order email to a partner. A new table, nothing else moves. */
export class Migration20270101090000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "inventory_order_partner_link" ("id" text not null, "inventory_order_id" text not null, "partner_id" text not null, "token_hash" text not null, "order_ref" text not null, "expires_at" timestamptz not null, "revoked_at" timestamptz null, "emailed_to" jsonb null, "emailed_at" timestamptz null, "ship_claimed_at" timestamptz null, "shipment_id" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "inventory_order_partner_link_pkey" primary key ("id"));`
    )
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_inventory_order_partner_link_deleted_at" ON "inventory_order_partner_link" ("deleted_at") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_inventory_order_partner_link_token_hash_unique" ON "inventory_order_partner_link" ("token_hash") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "uniq_inventory_order_partner_link_live" ON "inventory_order_partner_link" ("inventory_order_id", "partner_id") WHERE revoked_at IS NULL AND deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_inventory_order_partner_link_ref" ON "inventory_order_partner_link" ("order_ref") WHERE deleted_at IS NULL;`)
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "inventory_order_partner_link" cascade;`)
  }
}
