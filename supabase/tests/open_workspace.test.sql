-- open_workspace (docs/plans/slice-4.md PR 2 task 2.3, Q-S4-4; docs/api.md §3.2 POST /api/workspaces/:wsId/open).
-- Opening a workspace records it as the last one used, so sign-in lands there (AC-03).
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

select has_function('public', 'open_workspace', array['uuid', 'uuid'], 'open_workspace(actor, ws) exists');

-- Vikram creates a second workspace, which becomes his last one
select set_config('test.ws2',
  public.create_workspace('a0000000-0000-4000-8000-000000000004', 'Second S4') -> 'workspace' ->> 'id', true);

select is(public.open_workspace('a0000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000001'),
  '{"ok": true}'::jsonb, 'AC-03 · Vikram opens Acme');
select is((select last_workspace_id from public.profile where id = 'a0000000-0000-4000-8000-000000000004'),
  'b0000000-0000-4000-8000-000000000001'::uuid, 'AC-03 · opening Acme sets last_workspace_id to Acme');

select public.open_workspace('a0000000-0000-4000-8000-000000000004', current_setting('test.ws2')::uuid);
select is((select last_workspace_id from public.profile where id = 'a0000000-0000-4000-8000-000000000004'),
  current_setting('test.ws2')::uuid, 'AC-03 · opening the second workspace sets last_workspace_id to it');

-- A non-member learns nothing and nothing changes
select is(public.open_workspace('a0000000-0000-4000-8000-000000000002', current_setting('test.ws2')::uuid),
  '{"ok": false, "code": "workspace_not_found"}'::jsonb, 'AC-03 · Priya, not a member, gets workspace_not_found');
select is((select last_workspace_id from public.profile where id = 'a0000000-0000-4000-8000-000000000002'),
  'b0000000-0000-4000-8000-000000000001'::uuid, 'AC-03 · Priya''s last_workspace_id is unchanged');
select is(public.open_workspace('a0000000-0000-4000-8000-000000000002', gen_random_uuid()),
  '{"ok": false, "code": "workspace_not_found"}'::jsonb, 'AC-03 · an unknown workspace returns workspace_not_found');

select * from finish();
rollback;
