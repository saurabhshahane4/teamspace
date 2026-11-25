-- message_revision (docs/data-model.md §4.8, ADR-0007 A8): kept for investigation, never readable by users.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

select has_table('public', 'message_revision', 'message_revision exists');
select is((select relrowsecurity from pg_class where oid = 'public.message_revision'::regclass), true,
  'RLS is enabled on message_revision');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'message_revision'), 0,
  'message_revision has no policies, so users read nothing');

-- One revision to hide: Priya edits her seed message.
select public.edit_message('a0000000-0000-4000-8000-000000000002',
  (select id from public.message where body = 'See you there.'), 'See you at 10.');

select set_config('request.jwt.claims',
  json_build_object('sub', 'a0000000-0000-4000-8000-000000000002', 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.message_revision), 0, 'AC-18 · the author reads 0 revision rows');
reset role;

select set_config('request.jwt.claims',
  json_build_object('sub', 'a0000000-0000-4000-8000-000000000001', 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.message_revision), 0, 'an admin reads 0 revision rows');
reset role;

set local role anon;
select throws_ok('select count(*) from public.message_revision', '42501', null, 'anonymous can''t read message_revision');
reset role;

select * from finish();
rollback;
