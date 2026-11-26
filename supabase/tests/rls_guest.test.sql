-- Guest RLS matrix (AC-09; docs/data-model.md §6; docs/trd.md §6 Slice 4 exit criterion;
-- docs/plans/slice-4.md PR 2). One check per table a signed-in user can select: Meera (seed guest in
-- #project-x) and Gus (a guest who joined through an invitation to #project-x) see #project-x and its
-- people only.
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

create function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

-- Messages in every seed channel, and a pending invitation
insert into public.message (channel_id, author_id, seq, change_seq, body, client_msg_id) values
  ('c0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000004', 1001, 1001, 'finance s4', gen_random_uuid()),
  ('c0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000002', 1001, 1001, 'project-x s4', gen_random_uuid());

-- Gus joins as a guest of #project-x through an invitation
insert into auth.users (id, aud, role, email) values
  ('d0000000-0000-4000-8000-000000000009', 'authenticated', 'authenticated', 'gus-rls-s4@example.test');
insert into public.profile (id, display_name, avatar_color) values ('d0000000-0000-4000-8000-000000000009', 'Gus', 2);
select public.create_invitation('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
  'gus-rls-s4@example.test', 'guest', array['c0000000-0000-4000-8000-000000000003'::uuid], sha256('rls-gus'::bytea), null);
select public.accept_invitation('d0000000-0000-4000-8000-000000000009', sha256('rls-gus'::bytea), null);
select public.create_invitation('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
  'pending-rls-s4@example.test', 'member', null, sha256('rls-pending'::bytea), null);

create function pg_temp.guest_checks(who text, uid uuid) returns setof text language plpgsql as $$
begin
  perform pg_temp.act_as(uid);
  set local role authenticated;
  return next is((select array_agg(id::text order by id) from public.channel),
    array['c0000000-0000-4000-8000-000000000003'], format('AC-09 · %s reads only #project-x in channel', who));
  return next is((select count(*)::int from public.channel_member where channel_id <> 'c0000000-0000-4000-8000-000000000003'),
    0, format('AC-09 · %s reads no channel_member rows outside #project-x', who));
  return next is((select count(*)::int from public.message where channel_id <> 'c0000000-0000-4000-8000-000000000003'),
    0, format('AC-09 · %s reads no messages outside #project-x', who));
  return next is((select count(*)::int from public.message where channel_id = 'c0000000-0000-4000-8000-000000000003'),
    1, format('AC-09 · %s reads the #project-x message', who));
  return next is((select count(*)::int from public.message_revision), 0, format('AC-09 · %s reads no message_revision rows', who));
  return next is((select array_agg(name) from public.workspace), array['Acme'], format('AC-09 · %s reads only Acme', who));
  return next is((select count(*)::int from public.audit_event), 0, format('AC-09 · %s reads no audit_event rows', who));
  return next is((select count(*)::int from public.invitation), 0, format('AC-09 · %s reads no invitation rows', who));
  return next is((select count(*)::int from public.invitation_channel), 0, format('AC-09 · %s reads no invitation_channel rows', who));
  reset role;
end;
$$;

select * from pg_temp.guest_checks('Meera', 'a0000000-0000-4000-8000-000000000003');
select * from pg_temp.guest_checks('Gus', 'd0000000-0000-4000-8000-000000000009');

-- People: only those who share #project-x (Priya, Meera, Gus); never Arjun or Vikram
select pg_temp.act_as('a0000000-0000-4000-8000-000000000003');
set local role authenticated;
select is((select array_agg(display_name order by display_name) from public.profile),
  array['Gus', 'Meera', 'Priya'], 'AC-09 · Meera reads the profiles of #project-x''s people only');
select is((select array_agg(user_id::text order by user_id) from public.workspace_member),
  array['a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000009'],
  'AC-09 · Meera reads the workspace_member rows of #project-x''s people only');
reset role;
select pg_temp.act_as('d0000000-0000-4000-8000-000000000009');
set local role authenticated;
select is((select array_agg(display_name order by display_name) from public.profile),
  array['Gus', 'Meera', 'Priya'], 'AC-09 · Gus reads the profiles of #project-x''s people only');
select is((select array_agg(user_id::text order by user_id) from public.workspace_member),
  array['a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000009'],
  'AC-09 · Gus reads the workspace_member rows of #project-x''s people only');
reset role;

select * from finish();
rollback;
