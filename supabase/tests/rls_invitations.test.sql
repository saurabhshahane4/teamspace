-- RLS on invitation and invitation_channel (docs/data-model.md §6: the workspace's admins only, and never
-- token_hash; ADR-0009; docs/plans/slice-4.md PR 2 task 2.1).
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

create function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

select has_table('public', 'invitation', 'invitation exists');
select has_table('public', 'invitation_channel', 'invitation_channel exists');

-- Two invitations in Acme (one guest) and one in Vikram's own workspace
select public.create_invitation('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
  'rls-member-s4@example.test', 'member', null, sha256('rls-1'::bytea), null);
select public.create_invitation('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
  'rls-guest-s4@example.test', 'guest', array['c0000000-0000-4000-8000-000000000003'::uuid], sha256('rls-2'::bytea), null);
select set_config('test.ws2',
  public.create_workspace('a0000000-0000-4000-8000-000000000004', 'Vikram S4') -> 'workspace' ->> 'id', true);
select public.create_invitation('a0000000-0000-4000-8000-000000000004', current_setting('test.ws2')::uuid,
  'rls-other-s4@example.test', 'member', null, sha256('rls-3'::bytea), null);

-- Arjun (Acme admin)
select pg_temp.act_as('a0000000-0000-4000-8000-000000000001');
set local role authenticated;
select is((select count(*)::int from public.invitation where email like 'rls-%-s4@example.test'),
  2, 'AC-28 · Arjun reads Acme''s 2 invitations and not the other workspace''s');
select is((select count(*)::int from public.invitation_channel), 1, 'AC-29 · Arjun reads the guest invitation''s channel');
select throws_ok('select token_hash from public.invitation', '42501', null,
  'AC-28 · Arjun can''t select token_hash');
select lives_ok('select id, workspace_id, email, role, invited_by, status, expires_at, accepted_at, created_at from public.invitation',
  'AC-28 · Arjun can select every other column');
reset role;

-- Priya (member) and Meera (guest)
select pg_temp.act_as('a0000000-0000-4000-8000-000000000002');
set local role authenticated;
select is((select count(*)::int from public.invitation), 0, 'AC-28 · Priya (member) reads no invitation rows');
select is((select count(*)::int from public.invitation_channel), 0, 'AC-28 · Priya (member) reads no invitation_channel rows');
reset role;
select pg_temp.act_as('a0000000-0000-4000-8000-000000000003');
set local role authenticated;
select is((select count(*)::int from public.invitation), 0, 'AC-09 · Meera (guest) reads no invitation rows');
select is((select count(*)::int from public.invitation_channel), 0, 'AC-09 · Meera (guest) reads no invitation_channel rows');
reset role;

-- Vikram administers his own workspace only
select pg_temp.act_as('a0000000-0000-4000-8000-000000000004');
set local role authenticated;
select is((select array_agg(email) from public.invitation where email like 'rls-%-s4@example.test'),
  array['rls-other-s4@example.test'], 'AC-28 · Vikram reads only his own workspace''s invitation');
reset role;

select * from finish();
rollback;
