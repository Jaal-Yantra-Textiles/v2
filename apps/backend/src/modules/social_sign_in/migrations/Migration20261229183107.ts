import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** Google and Facebook sign-in in stores: attempts in flight, and Facebook's data deletion requests. */
export class Migration20261229183107 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "social_sign_in_attempt" (` +
        `"id" text not null, ` +
        `"provider" text check ("provider" in ('google', 'facebook')) not null, ` +
        `"store_id" text not null, ` +
        `"partner_id" text null, ` +
        `"platform_id" text not null, ` +
        `"client_id" text not null, ` +
        `"state_hash" text not null, ` +
        `"browser_hash" text not null, ` +
        `"code_hash" text null, ` +
        `"nonce" text not null, ` +
        `"code_verifier" text not null, ` +
        `"return_url" text not null, ` +
        `"return_to" text not null, ` +
        `"step" text check ("step" in ('started', 'checking', 'returned', 'confirm_email')) not null default 'started', ` +
        `"subject" text null, ` +
        `"email" text null, ` +
        `"email_proven" boolean not null default false, ` +
        `"first_name" text null, ` +
        `"last_name" text null, ` +
        `"expires_at" timestamptz not null, ` +
        `"created_at" timestamptz not null default now(), ` +
        `"updated_at" timestamptz not null default now(), ` +
        `"deleted_at" timestamptz null, ` +
        `constraint "social_sign_in_attempt_pkey" primary key ("id"));`
    )
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_social_sign_in_attempt_deleted_at" ON "social_sign_in_attempt" ("deleted_at") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_social_sign_in_attempt_state_hash_unique" ON "social_sign_in_attempt" ("state_hash") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_social_sign_in_attempt_code_hash" ON "social_sign_in_attempt" ("code_hash") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_social_sign_in_attempt_expires_at" ON "social_sign_in_attempt" ("expires_at") WHERE deleted_at IS NULL;`)

    this.addSql(
      `create table if not exists "social_data_deletion" (` +
        `"id" text not null, ` +
        `"provider" text not null, ` +
        `"confirmation_code" text not null, ` +
        `"removed" integer not null default 0, ` +
        `"created_at" timestamptz not null default now(), ` +
        `"updated_at" timestamptz not null default now(), ` +
        `"deleted_at" timestamptz null, ` +
        `constraint "social_data_deletion_pkey" primary key ("id"));`
    )
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_social_data_deletion_deleted_at" ON "social_data_deletion" ("deleted_at") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_social_data_deletion_confirmation_code_unique" ON "social_data_deletion" ("confirmation_code") WHERE deleted_at IS NULL;`)
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "social_sign_in_attempt" cascade;`)
    this.addSql(`drop table if exists "social_data_deletion" cascade;`)
  }
}
