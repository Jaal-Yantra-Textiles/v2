import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** #2984 — the price a buyer asks JYT for, kept apart from everything a partner can read. */
export class Migration20261230180000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`create table if not exists "partner_quote_price_ask" ("id" text not null, "quote_id" text null, "enquiry_id" text null, "store_id" text not null, "token_hash" text null, "amount" numeric not null, "raw_amount" jsonb not null, "basis" text check ("basis" in ('piece', 'total')) not null, "currency_code" text not null, "note" text null, "status" text check ("status" in ('open', 'replaced', 'revised', 'declined')) not null default 'open', "reply_note" text null, "revised_quote_id" text null, "answered_at" timestamptz null, "answered_by" text null, "shop_asked_at" timestamptz null, "shop_asked_amount" numeric null, "raw_shop_asked_amount" jsonb null, "shop_asked_basis" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "partner_quote_price_ask_pkey" primary key ("id"));`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_partner_quote_price_ask_quote_id" ON "partner_quote_price_ask" ("quote_id") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_partner_quote_price_ask_enquiry_id" ON "partner_quote_price_ask" ("enquiry_id") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_partner_quote_price_ask_status" ON "partner_quote_price_ask" ("status") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_partner_quote_price_ask_token_hash_unique" ON "partner_quote_price_ask" ("token_hash") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_partner_quote_price_ask_deleted_at" ON "partner_quote_price_ask" ("deleted_at") WHERE deleted_at IS NULL;`)
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "partner_quote_price_ask" cascade;`)
  }
}
