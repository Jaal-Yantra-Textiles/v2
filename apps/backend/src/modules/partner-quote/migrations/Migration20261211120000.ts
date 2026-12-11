import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** #2856 — producer enquiries: the enquiry, its invited suppliers, and the quote's link back. */
export class Migration20261211120000 extends Migration {

  override async up(): Promise<void> {
    const ts = `"created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null`;

    this.addSql(`create table if not exists "partner_quote_enquiry" ("id" text not null, "buyer_partner_id" text not null, "title" text not null, "details" text null, "quantity" integer null, "destination_country_code" text null, "status" text check ("status" in ('open', 'closed', 'cancelled')) not null default 'open', "created_by_type" text check ("created_by_type" in ('admin', 'partner')) not null, "created_by_id" text null, "metadata" jsonb null, ${ts}, constraint "partner_quote_enquiry_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_partner_quote_enquiry_buyer_partner_id" ON "partner_quote_enquiry" ("buyer_partner_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_partner_quote_enquiry_deleted_at" ON "partner_quote_enquiry" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "partner_quote_enquiry_supplier" ("id" text not null, "enquiry_id" text not null, "supplier_partner_id" text not null, "status" text check ("status" in ('invited', 'quoted', 'declined')) not null default 'invited', "quote_id" text null, ${ts}, constraint "partner_quote_enquiry_supplier_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_partner_quote_enquiry_supplier_enquiry_id" ON "partner_quote_enquiry_supplier" ("enquiry_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_partner_quote_enquiry_supplier_enquiry_id_supplier_partner_id_unique" ON "partner_quote_enquiry_supplier" ("enquiry_id", "supplier_partner_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_partner_quote_enquiry_supplier_supplier_partner_id" ON "partner_quote_enquiry_supplier" ("supplier_partner_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_partner_quote_enquiry_supplier_deleted_at" ON "partner_quote_enquiry_supplier" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`alter table if exists "partner_quote_enquiry_supplier" add constraint "partner_quote_enquiry_supplier_enquiry_id_foreign" foreign key ("enquiry_id") references "partner_quote_enquiry" ("id") on update cascade on delete cascade;`);

    this.addSql(`alter table if exists "partner_quote" add column if not exists "enquiry_id" text null, add column if not exists "buyer_partner_id" text null;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_partner_quote_enquiry_id" ON "partner_quote" ("enquiry_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_partner_quote_buyer_partner_id" ON "partner_quote" ("buyer_partner_id") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_partner_quote_enquiry_id";`);
    this.addSql(`drop index if exists "IDX_partner_quote_buyer_partner_id";`);
    this.addSql(`alter table if exists "partner_quote" drop column if exists "enquiry_id", drop column if exists "buyer_partner_id";`);
    this.addSql(`drop table if exists "partner_quote_enquiry_supplier" cascade;`);
    this.addSql(`drop table if exists "partner_quote_enquiry" cascade;`);
  }

}
