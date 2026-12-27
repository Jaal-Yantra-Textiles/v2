import { Migration } from "@mikro-orm/migrations";

/** #3090 — products a dedicated store shares with JYT over the link. Additive, re-runnable. */
export class Migration20261227130000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "link_listing" ("id" text not null, "partner_id" text not null, "product_ref" text not null, "handle" text not null, "title" text not null, "subtitle" text null, "description" text null, "thumbnail" text null, "images" jsonb null, "url" text not null, "prices" jsonb null, "synced_at" timestamptz not null, "metadata" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "link_listing_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_link_listing_partner_id" ON "link_listing" ("partner_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_link_listing_partner_id_product_ref_unique" ON "link_listing" ("partner_id", "product_ref") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_link_listing_deleted_at" ON "link_listing" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "link_listing" cascade;`);
  }

}
