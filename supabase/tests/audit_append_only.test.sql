-- audit_event is append-only (ADR-0005, docs/data-model.md §4.11).
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

insert into public.audit_event (workspace_id, actor_id, action, outcome, target_type, target_id, reason)
values ('00000000-0000-4000-8000-0000000000aa', null, 'channel.post_denied', 'denied', 'channel',
        '00000000-0000-4000-8000-0000000000bb', 'not_a_member');

select is((select count(*)::int from public.audit_event where target_id = '00000000-0000-4000-8000-0000000000bb'),
  1, 'an audit row can be inserted');

select throws_ok(
  $$ update public.audit_event set reason = 'changed' where target_id = '00000000-0000-4000-8000-0000000000bb' $$,
  null, null, 'UPDATE on audit_event raises, even for the table owner');

select throws_ok(
  $$ delete from public.audit_event where target_id = '00000000-0000-4000-8000-0000000000bb' $$,
  null, null, 'DELETE on audit_event raises, even for the table owner');

select ok(not has_table_privilege('service_role', 'public.audit_event', 'TRUNCATE'),
  'service_role cannot TRUNCATE audit_event');
select ok(has_table_privilege('service_role', 'public.audit_event', 'INSERT'),
  'service_role can INSERT into audit_event (writeAudit)');

-- authenticated users can't read the log
select set_config('request.jwt.claims',
  json_build_object('sub', (select id from auth.users where email = 'arjun@acme.test'), 'role', 'authenticated')::text, true);
set local role authenticated;
select is_empty($$ select id from public.audit_event $$, 'authenticated (even an admin) reads no audit rows');
reset role;

select * from finish();
rollback;
