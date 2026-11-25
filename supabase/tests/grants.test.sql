-- Grants (docs/data-model.md §1, §6; ADR-0002, ADR-0004).
-- authenticated may only SELECT; anon gets nothing; write functions run as service_role only.
begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

select tables_are(
  'public',
  array['audit_event', 'profile', 'workspace', 'workspace_member', 'channel', 'channel_member', 'message'],
  'Slice 0 tables exist in public'
);

-- authenticated: SELECT only, on every table
select table_privs_are('public', t, 'authenticated', array['SELECT'],
  format('authenticated holds SELECT only on %s', t))
  from unnest(array['audit_event', 'profile', 'workspace', 'workspace_member', 'channel', 'channel_member', 'message']) as t;

-- anon: nothing, on every table
select table_privs_are('public', t, 'anon', array[]::text[],
  format('anon holds no privileges on %s', t))
  from unnest(array['audit_event', 'profile', 'workspace', 'workspace_member', 'channel', 'channel_member', 'message']) as t;

select is_empty(
  $$ select c.relname::text || ' ' || r.rolname || ' ' || p.priv
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
      cross join (values ('anon'), ('authenticated')) as r(rolname)
      cross join (values ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE')) as p(priv)
      where n.nspname = 'public' and c.relkind in ('r', 'p')
        and has_table_privilege(r.rolname, c.oid, p.priv) $$,
  'AC-14 c2 · no public table can be written directly by anon or authenticated'
);

select function_privs_are('public', 'post_message', array['uuid', 'uuid', 'uuid', 'text', 'uuid'],
  'authenticated', array[]::text[], 'authenticated cannot execute post_message');
select function_privs_are('public', 'post_message', array['uuid', 'uuid', 'uuid', 'text', 'uuid'],
  'anon', array[]::text[], 'anon cannot execute post_message');
select function_privs_are('public', 'post_message', array['uuid', 'uuid', 'uuid', 'text', 'uuid'],
  'service_role', array['EXECUTE'], 'service_role can execute post_message');

select is(
  (select count(*)::int from information_schema.schemata where schema_name = 'private'),
  1,
  'helpers live in the private schema'
);

select * from finish();
rollback;
