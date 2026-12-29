-- The shape of a tenant's database, one fact per line, for schema-diff.py.
select 'col|' || c.table_name || '|' || c.column_name || '|' || c.udt_name || '|' || c.is_nullable || '|' || (c.column_default is not null or c.is_identity = 'YES' or c.is_generated = 'ALWAYS')
  from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
  where c.table_schema = 'public' and t.table_type = 'BASE TABLE'
union all
select 'rule|' || r.relname || '|' || pg_get_constraintdef(o.oid)
  from pg_constraint o join pg_class r on r.oid = o.conrelid join pg_namespace n on n.oid = r.relnamespace
  where n.nspname = 'public' and o.contype in ('c', 'f', 'u', 'x')
union all
select 'rule|' || tablename || '|' || regexp_replace(indexdef, '^CREATE UNIQUE INDEX \S+ ON', 'unique')
  from pg_indexes where schemaname = 'public' and indexdef like 'CREATE UNIQUE INDEX%'
union all
select 'ran|' || name from mikro_orm_migrations
order by 1;
