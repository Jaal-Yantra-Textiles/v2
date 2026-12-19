import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** #2909: album review links + the partner's answers per photo. */
export class Migration20261219120000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`create table if not exists "album_review_link" ("id" text not null, "folder_id" text not null, "partner_id" text null, "token_hash" text not null, "label" text null, "expires_at" timestamptz null, "revoked_at" timestamptz null, "sent_at" timestamptz null, "created_by" text null, "metadata" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "album_review_link_pkey" primary key ("id"));`)
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_album_review_link_token_hash_unique" ON "album_review_link" ("token_hash") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_album_review_link_folder_id" ON "album_review_link" ("folder_id") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_album_review_link_deleted_at" ON "album_review_link" ("deleted_at") WHERE deleted_at IS NULL;`)

    this.addSql(`create table if not exists "album_review_answer" ("id" text not null, "link_id" text not null, "media_file_id" text not null, "group_key" text not null, "spinning" text check ("spinning" in ('mill_spun', 'hand_spun', 'not_sure')) null, "wholesale_min" integer null, "wholesale_max" integer null, "retail_min" integer null, "retail_max" integer null, "currency_code" text not null default 'inr', "note" text null, "metadata" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "album_review_answer_pkey" primary key ("id"));`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_album_review_answer_link_id" ON "album_review_answer" ("link_id") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_album_review_answer_link_id_media_file_id_unique" ON "album_review_answer" ("link_id", "media_file_id") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_album_review_answer_deleted_at" ON "album_review_answer" ("deleted_at") WHERE deleted_at IS NULL;`)
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "album_review_answer" cascade;`)
    this.addSql(`drop table if exists "album_review_link" cascade;`)
  }
}
