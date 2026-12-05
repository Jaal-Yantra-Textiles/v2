import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * `design_notice` — customer emails about designs, queued so several designs
 * for one customer go out as ONE email (2026-12-05). Re-running is a no-op.
 */
export class Migration20261205101500 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`
      create table if not exists "design_notice" (
        "id" text not null,
        "customer_id" text not null,
        "kind" text not null,
        "design_id" text not null,
        "design_name" text not null,
        "design_url" text null,
        "design_status" text null,
        "payload" jsonb null,
        "sent_at" timestamptz null,
        "batch_id" text null,
        "created_at" timestamptz not null default now(),
        "updated_at" timestamptz not null default now(),
        "deleted_at" timestamptz null,
        constraint "design_notice_pkey" primary key ("id")
      );
    `);
    this.addSql(
      `create index if not exists "IDX_design_notice_unsent" on "design_notice" ("created_at") where "sent_at" is null and "deleted_at" is null;`
    );
    this.addSql(
      `create index if not exists "IDX_design_notice_deleted_at" on "design_notice" ("deleted_at") where "deleted_at" is null;`
    );
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "design_notice" cascade;`);
  }
}
