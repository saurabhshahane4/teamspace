-- docs/plans/slice-0.md task 2.4: every table in public has row level security enabled (SEC-01).
begin;
create extension if not exists pgtap with schema extensions;
select plan(1);

select is_empty(
  $$ select c.relname::text
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relkind in ('r', 'p')
        and not c.relrowsecurity $$,
  'every public table has row level security enabled'
);

select * from finish();
rollback;
