import { Migration } from "@mikro-orm/migrations";

/** #3062 — a maker order is for a buyer's order, or the seller buying stock from the maker. */
export class Migration20261226210000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "link_maker_order" add column if not exists "purpose" text check ("purpose" in ('buyer_order', 'stock')) not null default 'buyer_order';`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "link_maker_order" drop column if exists "purpose";`);
  }

}
