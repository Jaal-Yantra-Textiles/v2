import { Migration } from "@medusajs/framework/mikro-orm/migrations"

import { DAY_ONE_FULL_ACCESS_SQL } from "../day-one"

/**
 * JYT's own roles and permissions: the five `access_*` tables, and the
 * day-one rule that nobody is locked out.
 *
 * Every staff user that exists when this runs is given the ready-made
 * "Full access" role (`accrole_full_access`, defined in code). A user who
 * already has an assignment is left alone, so a re-run changes nothing.
 * The `user` table belongs to Medusa's user module; on a database where it
 * does not exist yet there is nobody to assign, and the step is skipped.
 */
export class Migration20270102101500 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`create table if not exists "access_role" ("id" text not null, "side" text not null default 'staff', "owner_partner_id" text null, "name" text not null, "description" text null, "created_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "access_role_pkey" primary key ("id"));`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_access_role_deleted_at" ON "access_role" ("deleted_at") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_access_role_side_owner_partner_id" ON "access_role" ("side", "owner_partner_id") WHERE deleted_at IS NULL;`)

    this.addSql(`create table if not exists "access_role_permission" ("id" text not null, "role_id" text not null, "area" text not null, "level" text not null default 'none', "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "access_role_permission_pkey" primary key ("id"));`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_access_role_permission_deleted_at" ON "access_role_permission" ("deleted_at") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_access_role_permission_role_id_area_unique" ON "access_role_permission" ("role_id", "area") WHERE deleted_at IS NULL;`)

    this.addSql(`create table if not exists "access_assignment" ("id" text not null, "subject_type" text not null, "subject_id" text not null, "role_id" text null, "trial_role_id" text null, "scope_type" text null, "scope_id" text null, "assigned_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "access_assignment_pkey" primary key ("id"));`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_access_assignment_deleted_at" ON "access_assignment" ("deleted_at") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_access_assignment_subject_type_subject_id_unique" ON "access_assignment" ("subject_type", "subject_id") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_access_assignment_role_id" ON "access_assignment" ("role_id") WHERE deleted_at IS NULL;`)

    this.addSql(`create table if not exists "access_change" ("id" text not null, "actor_type" text not null, "actor_id" text not null, "action" text not null, "role_id" text null, "subject_type" text null, "subject_id" text null, "role_before" text null, "role_after" text null, "trial_before" text null, "trial_after" text null, "detail" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "access_change_pkey" primary key ("id"));`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_access_change_deleted_at" ON "access_change" ("deleted_at") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_access_change_subject_type_subject_id" ON "access_change" ("subject_type", "subject_id") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_access_change_role_id" ON "access_change" ("role_id") WHERE deleted_at IS NULL;`)

    this.addSql(`create table if not exists "access_refusal" ("id" text not null, "subject_type" text not null, "subject_id" text not null, "role_id" text null, "method" text not null, "route" text not null, "area" text not null, "level_needed" text not null, "day" text not null, "count" integer not null default 1, "blocked" boolean not null default false, "last_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "access_refusal_pkey" primary key ("id"));`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_access_refusal_deleted_at" ON "access_refusal" ("deleted_at") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_access_refusal_subject_type_subject_id_method_route_day_blocked_unique" ON "access_refusal" ("subject_type", "subject_id", "method", "route", "day", "blocked") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_access_refusal_day" ON "access_refusal" ("day") WHERE deleted_at IS NULL;`)

    this.addSql(DAY_ONE_FULL_ACCESS_SQL)
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "access_refusal" cascade;`)
    this.addSql(`drop table if exists "access_change" cascade;`)
    this.addSql(`drop table if exists "access_assignment" cascade;`)
    this.addSql(`drop table if exists "access_role_permission" cascade;`)
    this.addSql(`drop table if exists "access_role" cascade;`)
  }
}
