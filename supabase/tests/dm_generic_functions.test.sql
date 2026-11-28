-- The generic channel write functions and a direct message (ADR-0017 "every generic channel
-- function says channels only"; docs/plans/slice-9.md §5; AC-45). An admin who isn't a participant
-- can neither join, add himself or anyone, request, post, read state, edit, react nor be invited
-- into a DM; a participant gets a plain refusal where a channel action makes no sense for a DM.
begin;
create extension if not exists pgtap with schema extensions;
select plan(37);

create function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

create temp table t on commit drop as
select 'a0000000-0000-4000-8000-000000000001'::uuid as arjun,
       'a0000000-0000-4000-8000-000000000002'::uuid as priya,
       'a0000000-0000-4000-8000-000000000003'::uuid as meera,
       'a0000000-0000-4000-8000-000000000004'::uuid as vikram,
       'b0000000-0000-4000-8000-000000000001'::uuid as ws;
grant select on t to authenticated, service_role;

insert into auth.users (id, aud, role, email) values ('e0000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'dm-extra-1@example.test');
insert into public.profile (id, display_name, avatar_color) values ('e0000000-0000-4000-8000-000000000001', 'Extra 1', 2);
insert into public.workspace_member (workspace_id, user_id, role)
values ('b0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001', 'member');

create temp table c on commit drop as
select (public.start_dm((select priya from t), (select ws from t), array[(select vikram from t)]) -> 'channel' ->> 'id')::uuid as pv,
       (public.start_dm((select priya from t), (select ws from t), array[(select vikram from t), 'e0000000-0000-4000-8000-000000000001'::uuid]) -> 'channel' ->> 'id')::uuid as grp;
grant select on c to authenticated, service_role;
create temp table m on commit drop as
select ((public.post_message((select priya from t), (select pv from c), null, 'hello', gen_random_uuid())) -> 'message' ->> 'id')::uuid as id;
grant select on m to authenticated, service_role;

-- join_channel (AC-06, AC-14 c6)
select is(public.join_channel((select arjun from t), (select pv from c)) ->> 'code', 'channel_not_found',
  'AC-45 · an admin can''t join a DM ("Join" doesn''t exist)');
select is(public.join_channel((select vikram from t), (select grp from c)) ->> 'code', 'already_member', 'AC-45 · a participant "joining" is already_member');
select is(public.join_channel((select meera from t), (select pv from c)) ->> 'code', 'channel_not_found', 'AC-45 · a guest can''t join a DM');
select is((select count(*)::int from public.audit_event where action = 'channel.admin_joined' and channel_id in ((select pv from c), (select grp from c))), 0,
  'AC-14 c6 · no admin join is ever logged for a DM');

-- add_channel_member (AC-08)
select is(public.add_channel_member((select arjun from t), (select pv from c), (select arjun from t)) ->> 'code', 'channel_not_found',
  'AC-45 · an admin can''t add himself to a DM');
select is(public.add_channel_member((select arjun from t), (select grp from c), (select arjun from t)) ->> 'code', 'channel_not_found',
  'AC-45 · … nor to a group');
select is(public.add_channel_member((select priya from t), (select pv from c), (select arjun from t)) ->> 'code', 'forbidden_role',
  'AC-43 · a participant can''t use add_channel_member on a DM (add_dm_participants is the only way)');
select is((select count(*)::int from public.channel_member where channel_id = (select pv from c)), 2, 'AC-45 · the one-to-one still has two members');
select is((select count(*)::int from public.channel_member where channel_id = (select grp from c)), 3, 'AC-45 · the group still has three');

-- request_join (AC-32)
select is(public.request_join((select arjun from t), (select pv from c)) ->> 'code', 'channel_not_found', 'AC-45 · an admin can''t request to join a DM');
select is(public.request_join((select vikram from t), (select pv from c)) ->> 'code', 'already_member', 'AC-45 · a participant''s request is already_member');
select is((select count(*)::int from public.join_request where channel_id in ((select pv from c), (select grp from c))), 0, 'AC-45 · no join request exists for a DM');

-- update_channel_topic (AC-11)
select is(public.update_channel_topic((select priya from t), (select pv from c), 'a topic') ->> 'code', 'forbidden_role', 'AC-45 · a DM has no topic');
select is(public.update_channel_topic((select arjun from t), (select pv from c), 'a topic') ->> 'code', 'channel_not_found', 'AC-45 · an admin outside a DM can''t set its topic');

-- posting, read state, messages, reactions
select is(public.post_message((select arjun from t), (select pv from c), null, 'I am the admin', gen_random_uuid()) ->> 'code', 'channel_not_found',
  'AC-45 · an admin can''t post in a DM (channel_not_found, not not_a_member)');
select is(public.post_message((select meera from t), (select pv from c), null, 'guest', gen_random_uuid()) ->> 'code', 'channel_not_found',
  'AC-45 · a guest can''t post in a DM she isn''t in');
select is((select count(*)::int from public.message where channel_id = (select pv from c)), 1, 'AC-45 · nothing was posted');
select is(public.post_message((select vikram from t), (select pv from c), null, 'reply', gen_random_uuid()) ->> 'ok', 'true', 'AC-45 · a participant posts');
select is(public.mark_read((select arjun from t), (select pv from c), 1) ->> 'code', 'channel_not_found', 'AC-45 · an admin can''t mark a DM read');
select is(public.edit_message((select arjun from t), (select id from m), 'edited') ->> 'code', 'message_not_found', 'AC-45 · an admin can''t edit a DM message');
select is(public.delete_message((select arjun from t), (select id from m)) ->> 'code', 'message_not_found', 'AC-45 · an admin can''t delete a DM message');
select is(public.add_reaction((select arjun from t), (select id from m), '👍') ->> 'code', 'message_not_found', 'AC-46 · an admin can''t react in a DM');
select is(public.add_reaction((select vikram from t), (select id from m), '👍') ->> 'ok', 'true', 'AC-46 · a participant reacts in a DM');
select is(public.leave_channel((select arjun from t), (select pv from c)) ->> 'code', 'channel_not_found', 'AC-45 · an admin "leaving" a DM is channel_not_found');

-- and the database itself refuses any other way of adding a participant (defence in depth, ADR-0017)
select throws_ok(
  $$ insert into public.channel_member (channel_id, user_id, workspace_id)
     values ((select pv from c), 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001') $$,
  '42501', null, 'AC-45 · a direct insert of a participant is refused by the membership guard, even for a superuser path');

-- invitations can't name a DM (a guest invited into a DM would be added without being a participant)
select is(public.create_invitation((select arjun from t), (select ws from t), 'guest-dm@example.test', 'guest',
  array[(select pv from c)], sha256('dm-token-1'::bytea)) ->> 'code', 'validation_failed', 'AC-45 · a guest invitation can''t name a one-to-one');
select is(public.create_invitation((select arjun from t), (select ws from t), 'guest-dm2@example.test', 'guest',
  array[(select grp from c), 'c0000000-0000-4000-8000-000000000001'::uuid], sha256('dm-token-2'::bytea)) ->> 'code', 'validation_failed',
  'AC-45 · … nor a group, even next to a real channel');
select is((select count(*)::int from public.invitation_channel where channel_id in ((select pv from c), (select grp from c))), 0,
  'AC-45 · no invitation_channel row points at a DM');
select is(public.create_invitation((select arjun from t), (select ws from t), 'guest-ok@example.test', 'guest',
  array['c0000000-0000-4000-8000-000000000001'::uuid], sha256('dm-token-3'::bytea)) ->> 'ok', 'true', 'AC-29 · a guest invitation to a real channel still works');

-- channel creation: the 200 cap counts channels only, and names stay free for channels
select is(public.create_channel((select priya from t), (select ws from t), 'plain-channel-after-dms', 'private') ->> 'ok', 'true',
  'AC-05 · creating a channel is unaffected by DMs');

-- mention candidates are the participants only (AC-45)
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is((select count(*)::int from public.mention_candidates((select pv from c), '')), 2, 'AC-45 · only the two participants are mentionable in a one-to-one');
select is((select count(*)::int from public.mention_candidates((select grp from c), '')), 3, 'AC-45 · only the three participants are mentionable in a group');
select is((select count(*)::int from public.mention_candidates((select pv from c), 'arj')), 0, 'AC-45 · the admin isn''t mentionable in a DM he isn''t in');
reset role;
select pg_temp.act_as((select arjun from t));
set local role authenticated;
select is((select count(*)::int from public.mention_candidates((select pv from c), '')), 0, 'AC-45 · an admin outside a DM gets no candidates from it');
reset role;

-- a mention of a non-participant is dropped (no mention row, nothing to leak)
select public.post_message((select vikram from t), (select pv from c), null, 'cc <@' || (select arjun from t) || '>', gen_random_uuid());
select is((select count(*)::int from public.message_mention where channel_id = (select pv from c) and user_id = (select arjun from t)), 0,
  'AC-22 · a mention of someone outside the DM creates nothing');

-- the Realtime topic: the one policy decides by can_read_channel, which is false for the admin
select pg_temp.act_as((select arjun from t));
set local role authenticated;
select ok(not private.can_read_channel((select pv from c)), 'AC-45 · the admin can''t listen to the DM''s topic (channel_topic_listen uses can_read_channel)');
reset role;
select pg_temp.act_as((select priya from t));
set local role authenticated;
select ok(private.can_read_channel((select pv from c)), 'AC-45 · a participant can listen');
reset role;

select * from finish();
rollback;
