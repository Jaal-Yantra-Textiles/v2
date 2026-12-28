import { Migration } from "@mikro-orm/migrations"

/**
 * Founder, 2026-12-28 — `transit_loss`: pieces a courier lost between a maker
 * and where they were sent. Claimed from the courier when the booking was
 * insured, absorbed by JYT when not. Hand-written (same reasoning as
 * Migration20261008120000).
 */
export class Migration20261228193100 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`create table if not exists "transit_loss" (
      "id" text not null,
      "goods_transfer_id" text not null,
      "production_run_id" text null,
      "partner_id" text null,
      "shipment_id" text null,
      "carrier" text null,
      "awb" text null,
      "insured" boolean not null default false,
      "shipped_quantity" real not null,
      "received_quantity" real not null,
      "pieces_lost" real not null,
      "unit_value" numeric not null,
      "raw_unit_value" jsonb not null,
      "amount" numeric not null,
      "raw_amount" jsonb not null,
      "currency_code" text not null default 'inr',
      "status" text check ("status" in ('claim_open', 'claimed', 'claim_rejected', 'absorbed_by_jyt')) not null default 'claim_open',
      "recovered_amount" numeric null,
      "raw_recovered_amount" jsonb null,
      "absorbed_by_jyt_amount" numeric null,
      "raw_absorbed_by_jyt_amount" jsonb null,
      "resolved_at" timestamptz null,
      "resolved_by" text null,
      "resolution_note" text null,
      "metadata" jsonb null,
      "created_at" timestamptz not null default now(),
      "updated_at" timestamptz not null default now(),
      "deleted_at" timestamptz null,
      constraint "transit_loss_pkey" primary key ("id")
    );`)
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_transit_loss_goods_transfer_id_unique" ON "transit_loss" ("goods_transfer_id") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_transit_loss_production_run_id" ON "transit_loss" ("production_run_id") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_transit_loss_status" ON "transit_loss" ("status") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_transit_loss_deleted_at" ON "transit_loss" ("deleted_at") WHERE deleted_at IS NULL;`)
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "transit_loss" cascade;`)
  }
}
