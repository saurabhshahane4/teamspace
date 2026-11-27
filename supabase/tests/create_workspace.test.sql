-- create_workspace (docs/data-model.md §4.1, §4.2, §5; docs/plans/slice-4.md PR 2 task 2.2).
-- The creator becomes the workspace's first and only admin (AC-39) and lands there next time (AC-03).
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

select has_function('public', 'create_workspace', array['uuid', 'text'],
  'create_workspace(actor, name) exists');

-- Vikram creates "Northwind"; the name is trimmed
create temp table w on commit drop as
select public.create_workspace('a0000000-0000-4000-8000-000000000004', '  Northwind  ') as res;

select is((select res ->> 'ok' from w), 'true', 'AC-04 · Vikram creates a workspace');
select is((select res -> 'workspace' ->> 'name' from w), 'Northwind', 'AC-04 · the name is stored trimmed');
select is((select res -> 'workspace' ->> 'role' from w), 'admin', 'AC-39 · the returned workspace says the caller is admin');
select is((select array_agg(wm.user_id::text || ':' || wm.role::text) from public.workspace_member wm
            where wm.workspace_id = (select (res -> 'workspace' ->> 'id')::uuid from w)),
  array['a0000000-0000-4000-8000-000000000004:admin'], 'AC-39 · the creator is the workspace''s only admin');
select is((select created_by from public.workspace where id = (select (res -> 'workspace' ->> 'id')::uuid from w)),
  'a0000000-0000-4000-8000-000000000004'::uuid, 'AC-39 · created_by records the creator');
select is((select last_workspace_id from public.profile where id = 'a0000000-0000-4000-8000-000000000004'),
  (select (res -> 'workspace' ->> 'id')::uuid from w), 'AC-03 · creating sets last_workspace_id');

-- The name rule (1–80 characters after trimming)
select is(public.create_workspace('a0000000-0000-4000-8000-000000000004', ''),
  '{"ok": false, "code": "validation_failed"}'::jsonb, 'AC-04 · an empty name returns validation_failed');
select is(public.create_workspace('a0000000-0000-4000-8000-000000000004', '   '),
  '{"ok": false, "code": "validation_failed"}'::jsonb, 'AC-04 · a blank name returns validation_failed');
select is(public.create_workspace('a0000000-0000-4000-8000-000000000004', repeat('n', 81)),
  '{"ok": false, "code": "validation_failed"}'::jsonb, 'AC-04 · an 81-character name returns validation_failed');
select is(public.create_workspace('a0000000-0000-4000-8000-000000000004', repeat('n', 80)) ->> 'ok',
  'true', 'AC-04 · an 80-character name is accepted');

select * from finish();
rollback;
