-- pnpm db:check-rls (docs/plans/slice-0.md task 2.3; SEC-01, SEC-02).
-- Fails if any table in the public schema has row level security turned off,
-- or if anon or authenticated can INSERT, UPDATE or DELETE on one.
do $$
declare
  no_rls text;
  writable text;
begin
  select string_agg(format('%I.%I', n.nspname, c.relname), ', ' order by c.relname)
    into no_rls
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relkind in ('r', 'p')
     and not c.relrowsecurity;

  select string_agg(format('%s on %I.%I (%s)', r.rolname, n.nspname, c.relname, p.priv), ', '
                    order by c.relname, r.rolname, p.priv)
    into writable
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   cross join (values ('anon'), ('authenticated')) as r(rolname)
   cross join (values ('INSERT'), ('UPDATE'), ('DELETE')) as p(priv)
   where n.nspname = 'public'
     and c.relkind in ('r', 'p')
     and has_table_privilege(r.rolname, c.oid, p.priv);

  if no_rls is not null or writable is not null then
    raise exception 'check-rls failed. Tables without RLS: %. Write grants to anon/authenticated: %.',
      coalesce(no_rls, 'none'), coalesce(writable, 'none');
  end if;

  raise notice 'check-rls passed: every public table has RLS and no write grants for anon/authenticated';
end
$$;
