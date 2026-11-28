-- Direct messages (docs/plans/slice-9.md §3.1; docs/data-model.md §4.4, §5; ADR-0017; AC-42 to AC-45):
-- start_dm, add_dm_participants, leave_channel for DMs, dm_state, dm_candidates, participants.changed.
begin;
create extension if not exists pgtap with schema extensions;
select plan(74);

create function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

create temp table t on commit drop as
select 'a0000000-0000-4000-8000-000000000001'::uuid as arjun,
       'a0000000-0000-4000-8000-000000000002'::uuid as priya,
       'a0000000-0000-4000-8000-000000000003'::uuid as meera,
       'a0000000-0000-4000-8000-000000000004'::uuid as vikram,
       'b0000000-0000-4000-8000-000000000001'::uuid as ws,
       'c0000000-0000-4000-8000-000000000003'::uuid as project_x;
grant select on t to authenticated, service_role;

-- Eight more workspace members (e1 to e8); e1 is also in #project-x, so a guest may meet them.
insert into auth.users (id, aud, role, email)
select ('e0000000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'dm-extra-' || n || '@example.test'
  from generate_series(1, 8) as n;
insert into public.profile (id, display_name, avatar_color)
select ('e0000000-0000-4000-8000-00000000000' || n)::uuid, 'Extra ' || n, 2 from generate_series(1, 8) as n;
insert into public.workspace_member (workspace_id, user_id, role)
select 'b0000000-0000-4000-8000-000000000001', ('e0000000-0000-4000-8000-00000000000' || n)::uuid, 'member'
  from generate_series(1, 8) as n;
insert into public.channel_member (channel_id, user_id, workspace_id)
values ('c0000000-0000-4000-8000-000000000003', 'e0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001');

create function pg_temp.e(n int) returns uuid language sql as $$
  select ('e0000000-0000-4000-8000-00000000000' || n)::uuid;
$$;

-- ── AC-42 · a one-to-one ────────────────────────────────────────────────────────────────────────
create temp table one on commit drop as
select public.start_dm((select priya from t), (select ws from t), array[(select vikram from t)], 'dm-1') as j;
grant select on one to authenticated;
select is((select j ->> 'ok' from one), 'true', 'AC-42 · Priya starts a direct message with Vikram');
select is((select j ->> 'created' from one), 'true', 'AC-42 · the first time it is created');
select is((select j -> 'channel' ->> 'kind' from one), 'dm', 'AC-42 · it is a one-to-one (kind dm)');
select is((select j -> 'channel' ->> 'name' from one), 'Vikram', 'AC-42 · Priya sees the other person''s name, not the stored one');
select is((select j -> 'channel' ->> 'membership' from one), 'member', 'AC-42 · Priya is a participant');
select is((select jsonb_array_length(j -> 'channel' -> 'participants') from one), 2, 'AC-42 · the view lists both participants');
select is((select kind::text || ' ' || visibility::text from public.channel where id = (select (j -> 'channel' ->> 'id')::uuid from one)),
  'dm private', 'AC-45 · a DM is stored private');
select ok((select name like 'dm-%' and name !~ '[A-Z]' from public.channel where id = (select (j -> 'channel' ->> 'id')::uuid from one)),
  'AC-42 · the stored name is the opaque dm-… name');
select is((select count(*)::int from public.channel_member where channel_id = (select (j -> 'channel' ->> 'id')::uuid from one)),
  2, 'AC-42 · both people are members');
select is((select count(*)::int from public.audit_event where action = 'dm.created' and channel_id = (select (j -> 'channel' ->> 'id')::uuid from one)
            and actor_id = (select priya from t) and outcome = 'allowed'), 1, 'AC-42 · creating is audited once (dm.created)');

create temp table again on commit drop as
select public.start_dm((select priya from t), (select ws from t), array[(select vikram from t)], 'dm-2') as j;
select is((select j -> 'channel' ->> 'id' from again), (select j -> 'channel' ->> 'id' from one),
  'AC-42 · starting again with the same person opens the existing conversation');
select is((select j ->> 'created' from again), 'false', 'AC-42 · and reports that it already existed');
create temp table reverse on commit drop as
select public.start_dm((select vikram from t), (select ws from t), array[(select priya from t)], 'dm-3') as j;
select is((select j -> 'channel' ->> 'id' from reverse), (select j -> 'channel' ->> 'id' from one),
  'AC-42 · the other person starting it gets the same conversation');
select is((select j -> 'channel' ->> 'name' from reverse), 'Priya', 'AC-42 · and sees Priya''s name');
select is((select count(*)::int from public.channel where dm_key is not null and kind = 'dm'
            and dm_key = least((select priya from t), (select vikram from t))::text || ':' || greatest((select priya from t), (select vikram from t))::text),
  1, 'AC-42 · there is exactly one one-to-one for the pair');
select is((select count(*)::int from public.audit_event where action = 'dm.created' and channel_id = (select (j -> 'channel' ->> 'id')::uuid from one)),
  1, 'AC-42 · reopening writes no second dm.created');

-- One-to-one uniqueness is the database's, so a concurrent start can't make a second (Q-S9-3)
select throws_ok(
  $$ insert into public.channel (workspace_id, name, visibility, kind, dm_key)
     values ('b0000000-0000-4000-8000-000000000001', 'dm-duplicate', 'private', 'dm',
             least('a0000000-0000-4000-8000-000000000002'::uuid, 'a0000000-0000-4000-8000-000000000004'::uuid)::text || ':' ||
             greatest('a0000000-0000-4000-8000-000000000002'::uuid, 'a0000000-0000-4000-8000-000000000004'::uuid)::text) $$,
  '23505', null, 'AC-42 · a second one-to-one for the same pair violates the unique index');
select throws_ok(
  $$ insert into public.channel (workspace_id, name, visibility, kind, dm_key)
     values ('b0000000-0000-4000-8000-000000000001', 'dm-public', 'public', 'dm', 'x:y') $$,
  '23514', null, 'AC-45 · a DM can''t be public (check constraint)');
select throws_ok(
  $$ insert into public.channel (workspace_id, name, visibility, kind, dm_key)
     values ('b0000000-0000-4000-8000-000000000001', 'not-a-dm', 'private', 'channel', 'x:y') $$,
  '23514', null, 'AC-42 · only a one-to-one has a dm_key (check constraint)');
select lives_ok(
  $$ insert into public.channel (workspace_id, name, visibility) values ('b0000000-0000-4000-8000-000000000001', 'dm-looks-like', 'private') $$,
  'AC-35 · a channel may still be called dm-… (DM names never collide with channel names)');
select is(public.create_channel((select priya from t), (select ws from t), 'dm-looks-like', 'private') ->> 'code', 'channel_name_taken',
  'AC-35 · channel names stay unique among channels');

-- Shapes (validation_failed) and outsiders
select is(public.start_dm((select priya from t), (select ws from t), array[(select priya from t)], null) ->> 'code', 'validation_failed',
  'AC-42 · you can''t message yourself');
select is(public.start_dm((select priya from t), (select ws from t), array[]::uuid[], null) ->> 'code', 'validation_failed',
  'AC-42 · at least one person');
select is(public.start_dm((select priya from t), (select ws from t), array[(select vikram from t), (select vikram from t)], null) ->> 'code', 'validation_failed',
  'AC-43 · the same person twice is refused');
select is(public.start_dm((select priya from t), (select ws from t),
  array[(select vikram from t), (select arjun from t), pg_temp.e(1), pg_temp.e(2), pg_temp.e(3), pg_temp.e(4), pg_temp.e(5), pg_temp.e(6)], null) ->> 'code',
  'validation_failed', 'AC-43 · 8 others make 9 people: more than the cap');
select is(public.start_dm(gen_random_uuid(), (select ws from t), array[(select vikram from t)], null) ->> 'code', 'workspace_not_found',
  'AC-44 · someone outside the workspace can''t start one');
select is(public.start_dm((select priya from t), (select ws from t), array[gen_random_uuid()], null) ->> 'code', 'channel_not_found',
  'AC-44 · someone who isn''t in the workspace is "not found"');

-- ── AC-44 · who may message whom ────────────────────────────────────────────────────────────────
select is(public.start_dm((select arjun from t), (select ws from t), array[(select priya from t)], null) ->> 'ok', 'true',
  'AC-44 · an admin may message a member');
select is(public.start_dm((select vikram from t), (select ws from t), array[(select arjun from t)], null) ->> 'ok', 'true',
  'AC-44 · a member may message an admin');
select is(public.start_dm((select priya from t), (select ws from t), array[(select meera from t)], null) ->> 'ok', 'true',
  'AC-44 · a member may message a guest they share a channel with (#project-x)');
select is(public.start_dm((select meera from t), (select ws from t), array[(select priya from t)], null) ->> 'ok', 'true',
  'AC-44 · a guest may message someone they share a channel with');
select is(public.start_dm((select meera from t), (select ws from t), array[(select vikram from t)], null) ->> 'code', 'channel_not_found',
  'AC-44 · a guest can''t message a member they share no channel with (same "not found" as AC-37)');
select is(public.start_dm((select meera from t), (select ws from t), array[(select arjun from t)], null) ->> 'code', 'channel_not_found',
  'AC-44 · a guest can''t message an admin they share no channel with');
select is(public.start_dm((select vikram from t), (select ws from t), array[(select meera from t)], null) ->> 'code', 'channel_not_found',
  'AC-44 · a member can''t message a guest they share no channel with');
select is(public.start_dm((select arjun from t), (select ws from t), array[(select meera from t)], null) ->> 'code', 'channel_not_found',
  'AC-44 · an admin can''t message a guest they share no channel with');

-- ── AC-43 · groups ─────────────────────────────────────────────────────────────────────────────
create temp table grp on commit drop as
select public.start_dm((select priya from t), (select ws from t), array[(select vikram from t), (select arjun from t)], 'g-1') as j;
select is((select j ->> 'ok' from grp), 'true', 'AC-43 · Priya starts a group with Vikram and Arjun');
select is((select j -> 'channel' ->> 'kind' from grp), 'group_dm', 'AC-43 · it is a group DM');
select is((select jsonb_array_length(j -> 'channel' -> 'participants') from grp), 3, 'AC-43 · three participants');
select is((select j -> 'channel' ->> 'name' from grp), 'Arjun, Vikram', 'AC-43 · Priya sees the other names');
select isnt(public.start_dm((select priya from t), (select ws from t), array[(select vikram from t), (select arjun from t)], 'g-2') -> 'channel' ->> 'id',
  (select j -> 'channel' ->> 'id' from grp), 'AC-43 · groups aren''t de-duplicated (Q-S9-4)');
select is(public.start_dm((select priya from t), (select ws from t), array[(select meera from t), (select vikram from t)], null) ->> 'code', 'channel_not_found',
  'AC-44 · a group with a guest needs every pair to share a channel (Meera and Vikram don''t)');
select is(public.start_dm((select priya from t), (select ws from t), array[(select meera from t), pg_temp.e(1)], null) ->> 'ok', 'true',
  'AC-44 · a group with a guest is fine when the guest shares a channel with everyone (#project-x)');

-- the cap: Priya + 7 = 8 people
create temp table full8 on commit drop as
select public.start_dm((select priya from t), (select ws from t),
  array[(select vikram from t), (select arjun from t), pg_temp.e(1), pg_temp.e(2), pg_temp.e(3), pg_temp.e(4), pg_temp.e(5)], 'g-8') as j;
select is((select j ->> 'ok' from full8), 'true', 'AC-43 · a group of 8 can be started');
select is(public.add_dm_participants((select priya from t), (select (j -> 'channel' ->> 'id')::uuid from full8), array[pg_temp.e(6)], null) ->> 'code',
  'limit_reached', 'AC-43 · a 9th person is refused (limit_reached)');

-- adding up to the cap
create temp table small on commit drop as
select public.start_dm((select priya from t), (select ws from t), array[(select vikram from t), (select arjun from t)], 'g-s') as j;
create temp table added on commit drop as
select public.add_dm_participants((select vikram from t), (select (j -> 'channel' ->> 'id')::uuid from small),
  array[pg_temp.e(1), pg_temp.e(2), pg_temp.e(3), pg_temp.e(4), pg_temp.e(5)], 'add-1') as j;
select is((select j ->> 'ok' from added), 'true', 'AC-43 · any participant (Vikram) can add people up to 8');
select is((select jsonb_array_length(j -> 'channel' -> 'participants') from added), 8, 'AC-43 · the group now has 8');
select is((select count(*)::int from public.audit_event where action = 'dm.participant_added'
            and channel_id = (select (j -> 'channel' ->> 'id')::uuid from small) and actor_id = (select vikram from t)), 5,
  'AC-43 · each added person is audited (dm.participant_added)');
select is(public.add_dm_participants((select priya from t), (select (j -> 'channel' ->> 'id')::uuid from small), array[pg_temp.e(6)], null) ->> 'code',
  'limit_reached', 'AC-43 · the 9th is refused after adding');
select is(public.add_dm_participants((select priya from t), (select (j -> 'channel' ->> 'id')::uuid from grp), array[(select vikram from t)], null) ->> 'code',
  'already_member', 'AC-43 · adding someone already in is already_member');
select is(public.add_dm_participants((select priya from t), (select (j -> 'channel' ->> 'id')::uuid from grp), array[(select meera from t)], null) ->> 'code',
  'channel_not_found', 'AC-44 · adding a guest who shares no channel with everyone is "not found"');
select is(public.add_dm_participants((select priya from t), (select (j -> 'channel' ->> 'id')::uuid from grp), array[pg_temp.e(7), (select meera from t)], null) ->> 'code',
  'channel_not_found', 'AC-43 · adding is all or nothing: one refused person refuses the call');
select is((select count(*)::int from public.channel_member where channel_id = (select (j -> 'channel' ->> 'id')::uuid from grp)), 3,
  'AC-43 · and nobody was added');
create temp table g3 on commit drop as
select public.start_dm((select priya from t), (select ws from t), array[(select vikram from t), pg_temp.e(2)], 'g-3') as j;
select is(public.add_dm_participants((select arjun from t), (select (j -> 'channel' ->> 'id')::uuid from g3), array[pg_temp.e(7)], null) ->> 'code',
  'channel_not_found', 'AC-45 · an admin who isn''t in a group can''t add anyone to it (no override)');
select is(public.add_dm_participants((select vikram from t), (select (j -> 'channel' ->> 'id')::uuid from g3), array[pg_temp.e(7)], null) ->> 'ok',
  'true', 'AC-43 · a participant can add');
select is(public.add_dm_participants((select priya from t), (select (j -> 'channel' ->> 'id')::uuid from one), array[pg_temp.e(7)], null) ->> 'code',
  'forbidden_role', 'AC-43 · a one-to-one can''t be extended (start a group instead)');
select is(public.add_dm_participants((select priya from t), 'c0000000-0000-4000-8000-000000000001', array[pg_temp.e(7)], null) ->> 'code',
  'channel_not_found', 'AC-45 · add_dm_participants refuses an ordinary channel');

-- participants.changed: ids only
create temp table pc on commit drop as
select payload from realtime.messages
 where event = 'participants.changed' and topic = 'channel:' || (select j -> 'channel' ->> 'id' from small);
select ok((select count(*) from pc) >= 5, 'AC-43 · every add sends participants.changed on the conversation''s topic');
select is((select distinct payload - 'type' - 'id' from pc),
  jsonb_build_object('channelId', (select j -> 'channel' ->> 'id' from small), 'v', 1),
  'AC-43 · participants.changed carries the channel id only');

-- ── AC-43 · leaving ────────────────────────────────────────────────────────────────────────────
select is(public.leave_channel((select vikram from t), (select (j -> 'channel' ->> 'id')::uuid from grp), 'leave-1') ->> 'ok', 'true',
  'AC-43 · a participant leaves a group');
select is((select count(*)::int from public.channel_member where channel_id = (select (j -> 'channel' ->> 'id')::uuid from grp)), 2,
  'AC-43 · the others stay');
select is((select count(*)::int from public.audit_event where action = 'dm.left' and actor_id = (select vikram from t)
            and channel_id = (select (j -> 'channel' ->> 'id')::uuid from grp)), 1, 'AC-43 · leaving is audited (dm.left)');
select is((select deleted_at is null from public.channel where id = (select (j -> 'channel' ->> 'id')::uuid from grp)), true,
  'AC-43 · the conversation stays for the others');
select is(public.leave_channel((select priya from t), (select (j -> 'channel' ->> 'id')::uuid from one)) ->> 'code', 'forbidden_role',
  'AC-43 · a one-to-one can''t be left');
select is(public.leave_channel((select meera from t), (select (j -> 'channel' ->> 'id')::uuid from grp)) ->> 'code', 'channel_not_found',
  'AC-45 · a non-participant leaving gets channel_not_found');
select is(public.leave_channel((select arjun from t), (select (j -> 'channel' ->> 'id')::uuid from grp)) ->> 'ok', 'true', 'AC-43 · Arjun leaves the group');
select is(public.leave_channel((select priya from t), (select (j -> 'channel' ->> 'id')::uuid from grp)) ->> 'ok', 'true', 'AC-43 · the last participant leaves');
select isnt((select deleted_at from public.channel where id = (select (j -> 'channel' ->> 'id')::uuid from grp)), null,
  'AC-43 · a conversation nobody is in is deleted');

-- ── AC-45 · counts in the sidebar (dm_state), and sidebar_state never lists a DM ────────────────
select public.post_message((select vikram from t), (select (j -> 'channel' ->> 'id')::uuid from one), null, 'hello Priya', gen_random_uuid());
select public.post_message((select vikram from t), (select (j -> 'channel' ->> 'id')::uuid from one), null,
  'ping <@' || (select priya from t) || '> and <@' || (select arjun from t) || '>', gen_random_uuid());
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is((select unread_count from public.dm_state((select ws from t)) where id = (select (j -> 'channel' ->> 'id')::uuid from one)), 2,
  'AC-26 · dm_state counts others'' unread top-level messages');
select is((select mention_count from public.dm_state((select ws from t)) where id = (select (j -> 'channel' ->> 'id')::uuid from one)), 1,
  'AC-23 · dm_state counts the viewer''s unseen mentions');
select is((select count(*)::int from public.sidebar_state((select ws from t)) where name like 'dm-%'), 0,
  'AC-45 · sidebar_state never lists a direct message as a channel');
select is((select count(*)::int from public.dm_state((select ws from t))), 8,
  'AC-45 · dm_state lists Priya''s live conversations (three one-to-ones and five groups, not the deleted one)');
select is((select participants -> 0 ->> 'displayName' from public.dm_state((select ws from t)) where id = (select (j -> 'channel' ->> 'id')::uuid from one)),
  'Vikram', 'AC-42 · dm_state names the other participant');
select is((select count(*)::int from public.dm_candidates((select ws from t), 'm')), 1, 'AC-44 · dm_candidates lists the people Priya may message whose name starts with the prefix (Meera)');
select is((select count(*)::int from public.dm_candidates((select ws from t), '')), 11, 'AC-44 · and everyone else she may message (Arjun, Vikram, Meera, 8 extras) but not herself');
reset role;

select * from finish();
rollback;
