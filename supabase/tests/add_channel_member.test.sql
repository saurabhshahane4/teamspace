-- add_channel_member (docs/data-model.md §5; AC-14 (5) via the path in docs/trd.md §5.4: Vikram adds Priya).
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

create function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

insert into public.message (channel_id, author_id, seq, change_seq, body, client_msg_id)
values ('c0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000004', 1001, 1001, 'finance secret', gen_random_uuid());

-- Before: Priya can't post or read
select is(public.post_message('a0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000002', null,
  'too early', gen_random_uuid()), '{"ok": false, "code": "not_a_member"}'::jsonb,
  'AC-14 c5 · before being added, Priya''s post returns not_a_member');

-- A non-member can't add people to a private channel
select is(public.add_channel_member('a0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000002',
  'a0000000-0000-4000-8000-000000000002'), '{"ok": false, "code": "not_a_member"}'::jsonb,
  'a non-member can''t add someone to a private channel');

-- A guest target isn't allowed until invitations exist (Slice 4, Q-S1-2)
select is(public.add_channel_member('a0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000002',
  'a0000000-0000-4000-8000-000000000003'), '{"ok": false, "code": "forbidden_role"}'::jsonb,
  'a guest not invited to the channel can''t be added');

-- Vikram (channel member) adds Priya
create temp table a on commit drop as
select public.add_channel_member('a0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000002',
  'a0000000-0000-4000-8000-000000000002') as res;
select is((select res ->> 'ok' from a), 'true', 'AC-14 c5 · Vikram may add Priya to #finance');
select is((select added_by from public.channel_member
            where channel_id = 'c0000000-0000-4000-8000-000000000002' and user_id = 'a0000000-0000-4000-8000-000000000002'),
  'a0000000-0000-4000-8000-000000000004'::uuid, 'the membership records who added Priya');
select is((select count(*)::int from public.audit_event
            where action = 'channel.member_added' and actor_id = 'a0000000-0000-4000-8000-000000000004'
              and channel_id = 'c0000000-0000-4000-8000-000000000002'
              and target_id = 'a0000000-0000-4000-8000-000000000002' and outcome = 'allowed'),
  1, 'one channel.member_added audit row is written');

-- After: Priya reads and posts
select pg_temp.act_as('a0000000-0000-4000-8000-000000000002');
set local role authenticated;
select is((select count(*)::int from public.message where channel_id = 'c0000000-0000-4000-8000-000000000002'), 1,
  'AC-14 c5 · once added, Priya reads the messages of #finance');
reset role;
select is(public.post_message('a0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000002', null,
  'Thanks for adding me', gen_random_uuid()) ->> 'ok', 'true', 'AC-14 c5 · once added, Priya may post in #finance');

-- Adding twice
select is(public.add_channel_member('a0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000002',
  'a0000000-0000-4000-8000-000000000002'), '{"ok": false, "code": "already_member"}'::jsonb,
  'adding an existing member returns already_member');

-- Guests can't add people (PRD §2.2)
select is(public.add_channel_member('a0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000003',
  'a0000000-0000-4000-8000-000000000004'), '{"ok": false, "code": "forbidden_role"}'::jsonb,
  'a guest can''t add someone to a channel');

-- An admin who isn't in the channel may add people (PRD §2.2: "Add someone to a private channel · Admin: Yes")
select is(public.add_channel_member('a0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003',
  'a0000000-0000-4000-8000-000000000004') ->> 'ok', 'true', 'an admin may add someone to a private channel');

-- Slice 4 (Q-S1-2, J-05 X2): a guest may be added back to a channel an accepted invitation named, and nowhere else
insert into auth.users (id, aud, role, email) values
  ('d0000000-0000-4000-8000-000000000008', 'authenticated', 'authenticated', 'gus-add-s4@example.test');
insert into public.profile (id, display_name, avatar_color) values ('d0000000-0000-4000-8000-000000000008', 'Gus', 2);
select public.create_invitation('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
  'gus-add-s4@example.test', 'guest', array['c0000000-0000-4000-8000-000000000003'::uuid], sha256('add-gus'::bytea), null);
select public.accept_invitation('d0000000-0000-4000-8000-000000000008', sha256('add-gus'::bytea), null);
select public.leave_channel('d0000000-0000-4000-8000-000000000008', 'c0000000-0000-4000-8000-000000000003', null);
select is(public.add_channel_member('a0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000003',
  'd0000000-0000-4000-8000-000000000008') ->> 'ok', 'true',
  'AC-08 · a guest invited to #project-x who left can be added back');
select is(public.add_channel_member('a0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000002',
  'd0000000-0000-4000-8000-000000000008'), '{"ok": false, "code": "forbidden_role"}'::jsonb,
  'AC-09 · that guest can''t be added to #finance, which the invitation didn''t name');
select is(public.add_channel_member('a0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001',
  'a0000000-0000-4000-8000-000000000003'), '{"ok": false, "code": "forbidden_role"}'::jsonb,
  'AC-09 · adding Meera to #general returns forbidden_role');

select * from finish();
rollback;
