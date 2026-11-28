-- RLS for direct messages (docs/trd.md §5.3 "Direct messages"; docs/data-model.md §6; ADR-0017;
-- AC-44, AC-45): only participants read; an admin who isn't one has no override; DMs never show in
-- the sidebar's channel list, Browse or a preview.
begin;
create extension if not exists pgtap with schema extensions;
select plan(35);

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

-- Priya and Vikram have a one-to-one; Priya, Vikram and Arjun a group; Priya and Meera a one-to-one
-- (they share #project-x). Each has a message and a mention of its other participant.
create temp table c on commit drop as
select (public.start_dm((select priya from t), (select ws from t), array[(select vikram from t)]) -> 'channel' ->> 'id')::uuid as pv,
       (public.start_dm((select priya from t), (select ws from t), array[(select vikram from t), (select arjun from t)]) -> 'channel' ->> 'id')::uuid as grp,
       (public.start_dm((select priya from t), (select ws from t), array[(select meera from t)]) -> 'channel' ->> 'id')::uuid as pm;
grant select on c to authenticated, service_role;
create temp table m on commit drop as
select ((public.post_message((select priya from t), (select pv from c), null, 'pv secret <@' || (select vikram from t) || '>', gen_random_uuid())) -> 'message' ->> 'id')::uuid as pv,
       ((public.post_message((select priya from t), (select grp from c), null, 'group secret', gen_random_uuid())) -> 'message' ->> 'id')::uuid as grp,
       ((public.post_message((select priya from t), (select pm from c), null, 'pm secret', gen_random_uuid())) -> 'message' ->> 'id')::uuid as pm;
grant select on m to authenticated, service_role;
select public.add_reaction((select vikram from t), (select pv from m), '👍');

create function pg_temp.seen_messages(p_channel uuid) returns int language sql as $$
  select count(*)::int from public.message where channel_id = p_channel;
$$;
create function pg_temp.seen_channel(p_channel uuid) returns int language sql as $$
  select count(*)::int from public.channel where id = p_channel;
$$;
create function pg_temp.seen_members(p_channel uuid) returns int language sql as $$
  select count(*)::int from public.channel_member where channel_id = p_channel;
$$;
create function pg_temp.seen_reactions(p_channel uuid) returns int language sql as $$
  select count(*)::int from public.reaction where channel_id = p_channel;
$$;
grant execute on function pg_temp.seen_messages(uuid), pg_temp.seen_channel(uuid), pg_temp.seen_members(uuid), pg_temp.seen_reactions(uuid) to authenticated;

-- a participant (Priya, a member)
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is(pg_temp.seen_channel((select pv from c)), 1, 'AC-45 · a participant reads the conversation');
select is(pg_temp.seen_messages((select pv from c)), 1, 'AC-45 · a participant reads its messages');
select is(pg_temp.seen_members((select grp from c)), 3, 'AC-45 · a participant reads who is in a group');
select ok(private.can_read_channel((select pm from c)), 'AC-45 · can_read_channel is true for a participant');
select is((select count(*)::int from public.sidebar_state((select ws from t))), 2,
  'AC-45 · sidebar_state shows only her channels (#general, #project-x), no DM');
reset role;

-- a member who isn't a participant (Vikram in Priya and Meera's DM)
select pg_temp.act_as((select vikram from t));
set local role authenticated;
select is(pg_temp.seen_channel((select pm from c)), 0, 'AC-45 · a member who isn''t a participant sees no channel row');
select is(pg_temp.seen_messages((select pm from c)), 0, 'AC-45 · … and no messages');
select is(pg_temp.seen_members((select pm from c)), 0, 'AC-45 · … and no participants');
select is(pg_temp.seen_messages((select pv from c)), 1, 'AC-45 · but still reads the DM he is in');
select is(pg_temp.seen_reactions((select pv from c)), 1, 'AC-46 · participants read reactions in a DM');
select ok(not private.can_read_channel((select pm from c)), 'AC-45 · can_read_channel is false for a non-participant');
select is((select count(*)::int from public.dm_state((select ws from t))), 2, 'AC-45 · dm_state lists only his two conversations');
select is((select count(*)::int from public.message_mention where channel_id = (select pv from c)), 1, 'AC-22 · his mention in the DM is his');
reset role;

-- the admin who isn't a participant (Arjun, in the group but not in the one-to-ones): no override
select pg_temp.act_as((select arjun from t));
set local role authenticated;
select is(pg_temp.seen_channel((select pv from c)), 0, 'AC-45 · an admin who isn''t a participant sees no channel row');
select is(pg_temp.seen_messages((select pv from c)), 0, 'AC-45 · … reads no messages (no admin override)');
select is(pg_temp.seen_messages((select pm from c)), 0, 'AC-45 · … reads no messages of the DM with a guest either');
select is(pg_temp.seen_members((select pv from c)), 0, 'AC-45 · … sees no participants');
select is(pg_temp.seen_reactions((select pv from c)), 0, 'AC-46 · … sees no reactions');
select ok(not private.can_read_channel((select pv from c)), 'AC-45 · can_read_channel is false for the admin');
select is(pg_temp.seen_messages((select grp from c)), 1, 'AC-45 · the admin reads the group he is in');
select is((select count(*)::int from public.channel where kind <> 'channel'), 1, 'AC-45 · across the workspace the admin sees exactly one DM: his group');
select is((select count(*)::int from public.channel where visibility = 'public' and kind <> 'channel'), 0, 'AC-06 · no DM is in Browse (public channels)');
select throws_ok($$ insert into public.channel_member (channel_id, user_id, workspace_id)
                    values ((select pv from c), (select arjun from t), (select ws from t)) $$, '42501', null,
  'AC-45 · the admin can''t add himself to a DM directly');
reset role;

-- a guest who isn't a participant (Meera in Priya and Vikram's DM) and the guest's own DM
select pg_temp.act_as((select meera from t));
set local role authenticated;
select is(pg_temp.seen_channel((select pv from c)), 0, 'AC-45 · a guest who isn''t a participant sees no channel row');
select is(pg_temp.seen_messages((select pv from c)), 0, 'AC-45 · … and no messages');
select is(pg_temp.seen_messages((select pm from c)), 1, 'AC-45 · a guest reads the DM she is in');
reset role;

-- anonymous and someone outside the workspace
set local role anon;
select throws_ok($$ select count(*) from public.message $$, '42501', null, 'AC-45 · anonymous can''t read messages');
reset role;
select pg_temp.act_as(gen_random_uuid());
set local role authenticated;
select is(pg_temp.seen_channel((select pv from c)), 0, 'AC-45 · someone outside the workspace sees nothing');
reset role;

-- the previews
select is(public.channel_preview((select arjun from t), (select pv from c)) ->> 'code', 'channel_not_found',
  'AC-45 · an admin''s preview of someone else''s DM is channel_not_found (no name, no lock, no Join)');
select is(public.channel_preview((select vikram from t), (select pm from c)) ->> 'code', 'channel_not_found',
  'AC-45 · a member''s preview of someone else''s DM is channel_not_found');

select * from finish();
rollback;
