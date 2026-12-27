import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Partner media library (#3062 slice 5).
 * - `partner_id` on media_file and folder: who owns the row (null = admin/JYT).
 * - `media_attachment`: where a partner's file is in use, so it cannot be
 *   deleted while a design, run or product still shows it.
 * Backfill: files partners already uploaded through their own routes (store
 * media, capability photos, assistant attachments) carried the owner only in
 * `metadata.uploaded_by_partner_id`; they become the partner's. Uploads into
 * an admin folder shared with a partner stay admin's (no backfill).
 * Everything else keeps partner_id null (admin files, unchanged).
 */
export class Migration20261227210500 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "media_file" add column if not exists "partner_id" text null;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_media_file_partner_id" ON "media_file" ("partner_id") WHERE deleted_at IS NULL AND partner_id IS NOT NULL;`)
    this.addSql(`update "media_file" set "partner_id" = "metadata"->>'uploaded_by_partner_id' where "partner_id" is null and "metadata"->>'uploaded_by_partner_id' is not null and "metadata"->>'source' in ('partner_store_media', 'partner_capability', 'partner_assistant');`)
    this.addSql(`alter table if exists "folder" add column if not exists "partner_id" text null;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_folder_partner_id" ON "folder" ("partner_id") WHERE deleted_at IS NULL AND partner_id IS NOT NULL;`)

    this.addSql(`create table if not exists "media_attachment" ("id" text not null, "media_file_id" text not null, "partner_id" text not null, "target_type" text check ("target_type" in ('design', 'production_run', 'product')) not null, "target_id" text not null, "url" text not null, "metadata" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "media_attachment_pkey" primary key ("id"));`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_media_attachment_media_file_id" ON "media_attachment" ("media_file_id") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_media_attachment_partner_id" ON "media_attachment" ("partner_id") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_media_attachment_deleted_at" ON "media_attachment" ("deleted_at") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_media_attachment_media_file_id_target_type_target_id_unique" ON "media_attachment" ("media_file_id", "target_type", "target_id") WHERE deleted_at IS NULL;`)
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "media_attachment" cascade;`)
    this.addSql(`drop index if exists "IDX_folder_partner_id";`)
    this.addSql(`alter table if exists "folder" drop column if exists "partner_id";`)
    this.addSql(`drop index if exists "IDX_media_file_partner_id";`)
    this.addSql(`alter table if exists "media_file" drop column if exists "partner_id";`)
  }
}
