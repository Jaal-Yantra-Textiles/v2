/**
 * The day-one statement of the `access` migration, kept in its own file so a
 * spec can run the very statement the migration runs. (A migration file must
 * export its class and nothing else: the runner takes the first export.)
 * Each assignment also leaves a row in `access_change`, from "system".
 */
export const DAY_ONE_FULL_ACCESS_SQL = `
do $$
begin
  if to_regclass('public.user') is not null then
    with given as (
      insert into "access_assignment" ("id", "subject_type", "subject_id", "role_id", "assigned_by")
      select 'accasg_' || replace(gen_random_uuid()::text, '-', ''), 'user', u."id", 'accrole_full_access', 'system'
        from "user" u
       where u."deleted_at" is null
         and not exists (
           select 1 from "access_assignment" a
            where a."subject_type" = 'user' and a."subject_id" = u."id" and a."deleted_at" is null
         )
      returning "subject_id"
    )
    insert into "access_change" ("id", "actor_type", "actor_id", "action", "role_id", "subject_type", "subject_id", "role_before", "role_after")
    select 'accchg_' || replace(gen_random_uuid()::text, '-', ''), 'system', 'migration', 'assignment_set', 'accrole_full_access', 'user', g."subject_id", null, 'accrole_full_access'
      from given g;
  end if;
end $$;
`
