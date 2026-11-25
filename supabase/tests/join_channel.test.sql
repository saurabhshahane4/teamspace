-- join_channel (docs/data-model.md §5; ADR-0005: the admin join is audited in the same transaction).
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

create function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

-- A member may not join a private channel (only admins may)
select is(public.join_channel('a0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000002'),
  '{"ok": false, "code": "forbidden_role"}'::jsonb, 'AC-14 c6 · a member can''t join a private channel');
select is((select count(*)::int from public.channel_member
            where channel_id = 'c0000000-0000-4000-8000-000000000002' and user_id = 'a0000000-0000-4000-8000-000000000002'),
  0, 'AC-14 c6 · no membership row is written for the refused member');

-- A guest can't see the channel at all
select is(public.join_channel('a0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000002'),
  '{"ok": false, "code": "channel_not_found"}'::jsonb, 'AC-37 · a guest joining #finance gets channel_not_found');

-- Arjun (admin) joins #finance: membership and exactly one channel.admin_joined row
create temp table j on commit drop as
select public.join_channel('a0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002') as res;

select is((select res ->> 'ok' from j), 'true', 'AC-14 c6 · Arjun may join #finance');
select is((select res -> 'channel' ->> 'membership' from j), 'member', 'AC-14 c6 · the returned view shows Arjun as a member');
select is((select count(*)::int from public.channel_member
            where channel_id = 'c0000000-0000-4000-8000-000000000002' and user_id = 'a0000000-0000-4000-8000-000000000001'),
  1, 'AC-14 c6 · Arjun has a channel_member row for #finance');
select is((select count(*)::int from public.audit_event
            where action = 'channel.admin_joined' and actor_id = 'a0000000-0000-4000-8000-000000000001'
              and channel_id = 'c0000000-0000-4000-8000-000000000002' and outcome = 'allowed'
              and workspace_id = 'b0000000-0000-4000-8000-000000000001'),
  1, 'AC-14 c6 · exactly one channel.admin_joined audit row is written');

-- After joining, RLS lets Arjun read #finance
insert into public.message (channel_id, author_id, seq, change_seq, body, client_msg_id)
values ('c0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000004', 1001, 1001, 'finance secret', gen_random_uuid());
select pg_temp.act_as('a0000000-0000-4000-8000-000000000001');
set local role authenticated;
select is((select count(*)::int from public.message where channel_id = 'c0000000-0000-4000-8000-000000000002'), 1,
  'AC-14 c6 · after joining, Arjun reads the messages of #finance');
reset role;

-- After joining, Arjun may post
select is(public.post_message('a0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002', null,
  'Admin here', gen_random_uuid()) ->> 'ok', 'true', 'AC-14 c6 · after joining, Arjun may post in #finance');

-- Joining twice
select is(public.join_channel('a0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002'),
  '{"ok": false, "code": "already_member"}'::jsonb, 'joining a channel twice returns already_member');

-- Joining a public channel needs no audit row
delete from public.channel_member
 where channel_id = 'c0000000-0000-4000-8000-000000000001' and user_id = 'a0000000-0000-4000-8000-000000000004';
select is(public.join_channel('a0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000001') ->> 'ok',
  'true', 'a member may join a public channel');
select is((select count(*)::int from public.audit_event where actor_id = 'a0000000-0000-4000-8000-000000000004'), 0,
  'joining a public channel writes no audit row');

select * from finish();
rollback;
