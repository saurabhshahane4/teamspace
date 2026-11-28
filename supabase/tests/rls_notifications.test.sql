-- RLS and write functions of activity_read, channel_mute and do_not_disturb (docs/data-model.md
-- §4.7b to §4.7d, §5, §6; docs/plans/slice-11.md Q-S11-3, Q-S11-11, Q-S11-14; AC-51, AC-53, AC-54).
-- Decided: the mute list is private to its owner; DND is visible to whoever can read the person's
-- profile, only while it is in force.
begin;
create extension if not exists pgtap with schema extensions;
select plan(45);

create temp table t on commit drop as
select 'a0000000-0000-4000-8000-000000000001'::uuid as arjun,
       'a0000000-0000-4000-8000-000000000002'::uuid as priya,
       'a0000000-0000-4000-8000-000000000003'::uuid as meera,
       'a0000000-0000-4000-8000-000000000004'::uuid as vikram,
       'b0000000-0000-4000-8000-000000000001'::uuid as ws,
       'c0000000-0000-4000-8000-000000000001'::uuid as general,
       'c0000000-0000-4000-8000-000000000002'::uuid as finance,
       'c0000000-0000-4000-8000-000000000003'::uuid as project_x;
grant select on t to authenticated, service_role;

create function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

-- RLS on every new table
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relname in ('activity_read', 'channel_mute', 'do_not_disturb') and c.relrowsecurity), 3,
  'AC-51 c6 · the three new tables have row level security on');
select table_privs_are('public', x, 'authenticated', array['SELECT'], 'AC-51 c6 · authenticated holds SELECT only on ' || x)
  from unnest(array['activity_read', 'channel_mute', 'do_not_disturb']) as x;
select table_privs_are('public', x, 'anon', array[]::text[], 'AC-51 c6 · anon holds nothing on ' || x)
  from unnest(array['activity_read', 'channel_mute', 'do_not_disturb']) as x;

-- Mute: who may, and what it does
set local role service_role;
select is((public.set_channel_mute((select priya from t), (select general from t), true) ->> 'changed')::boolean, true,
  'AC-53 c1 · a member mutes a public channel');
select is((public.set_channel_mute((select priya from t), (select general from t), true) ->> 'changed')::boolean, false,
  'AC-53 c1 · muting again changes nothing');
select is(public.set_channel_mute((select arjun from t), (select finance from t), true) ->> 'code', 'channel_not_found',
  'AC-53 c2 · an admin cannot mute a private channel they cannot read (no existence leak)');
select is(public.set_channel_mute((select priya from t), (select general from t) , true) ->> 'ok', 'true', 'AC-53 c1 · idempotent ok');
select is(public.set_channel_mute((select meera from t), (select general from t), true) ->> 'code', 'channel_not_found',
  'AC-53 c2 · a guest outside the channel gets channel_not_found, as for everything else (AC-37)');
select is(public.set_channel_mute(gen_random_uuid(), (select general from t), true) ->> 'code', 'channel_not_found',
  'AC-53 c2 · someone outside the workspace gets channel_not_found');
select is(public.set_channel_mute((select arjun from t), (select project_x from t), true) ->> 'code', 'channel_not_found',
  'AC-53 c2 · and an admin outside #project-x');
-- a public channel the person can read but isn't in: not a member
create temp table pub on commit drop as
select (public.create_channel((select vikram from t), (select ws from t), 'open-room', 'public', null) -> 'channel' ->> 'id')::uuid as id;
select is(public.set_channel_mute((select priya from t), (select id from pub), true) ->> 'code', 'not_a_member',
  'AC-53 c2 · a public channel someone can read but is not in: not_a_member');
-- conversations
create temp table dm on commit drop as
select (public.start_dm((select priya from t), (select ws from t), array[(select vikram from t)]) -> 'channel' ->> 'id')::uuid as one;
select is((public.set_channel_mute((select priya from t), (select one from dm), true) ->> 'ok')::boolean, true,
  'AC-53 c3 · a participant mutes a conversation');
select is(public.set_channel_mute((select arjun from t), (select one from dm), true) ->> 'code', 'channel_not_found',
  'AC-45 c1 · an admin who isn''t a participant cannot mute (or find) it');
select is(public.set_channel_mute((select priya from t), gen_random_uuid(), true) ->> 'code', 'channel_not_found',
  'AC-53 c2 · an unknown channel');
reset role;

select pg_temp.act_as((select priya from t));
set local role authenticated;
select is((select count(*)::int from public.channel_mute), 2, 'AC-53 c4 · Priya reads her own two mutes');
select throws_ok($$ insert into public.channel_mute (user_id, channel_id) values ((select priya from t), (select general from t)) $$,
  '42501', null, 'AC-53 c4 · she can''t write a mute directly (writes go through /api)');
reset role;
select pg_temp.act_as((select vikram from t));
set local role authenticated;
select is((select count(*)::int from public.channel_mute), 0, 'AC-53 c4 · Vikram, in the same channel and conversation, sees none of Priya''s mutes');
reset role;
select pg_temp.act_as((select arjun from t));
set local role authenticated;
select is((select count(*)::int from public.channel_mute), 0, 'AC-53 c4 · neither does an admin');
reset role;

set local role service_role;
select is((public.set_channel_mute((select priya from t), (select general from t), false) ->> 'changed')::boolean, true, 'AC-53 c1 · unmuting removes the row');
select is((public.set_channel_mute((select priya from t), (select general from t), false) ->> 'changed')::boolean, false, 'AC-53 c1 · and again does nothing');
select public.set_channel_mute((select meera from t), (select project_x from t), true);
select public.leave_channel((select meera from t), (select project_x from t));
reset role;
select is((select count(*)::int from public.channel_mute where user_id = (select meera from t)), 0,
  'AC-53 c5 · leaving a channel clears its mute');

-- Activity read: own rows; ids of unreadable messages are ignored
create temp table msg on commit drop as
select (public.post_message((select vikram from t), (select finance from t), null, 'private note', gen_random_uuid()) -> 'message' ->> 'id')::uuid as fin,
       (public.post_message((select priya from t), (select general from t), null, 'public note', gen_random_uuid()) -> 'message' ->> 'id')::uuid as gen;
grant select on msg to authenticated;
select is((public.mark_activity_read((select priya from t), array[(select fin from msg), (select gen from msg)]) ->> 'marked')::int, 1,
  'AC-51 c2 · only the message Priya can read is recorded');
select is((select count(*)::int from public.activity_read where user_id = (select priya from t) and message_id = (select fin from msg)), 0,
  'AC-07 c2 · nothing is recorded for a private channel she isn''t in');
select is((public.mark_activity_read((select priya from t), array[(select gen from msg)]) ->> 'marked')::int, 0, 'AC-51 c2 · marking twice is idempotent');
select is((public.mark_activity_read((select priya from t), '{}') ->> 'ok')::boolean, true, 'AC-51 c2 · an empty list is fine');

-- Do not disturb
select is((public.set_dnd((select priya from t), now() + interval '1 hour') ->> 'ok')::boolean, true, 'AC-54 c1 · DND for an hour');
select is(public.set_dnd((select priya from t), now() - interval '1 minute') ->> 'code', 'validation_failed', 'AC-54 c1 · a time in the past is refused');
select is(public.set_dnd((select priya from t), now() + interval '73 hours') ->> 'code', 'validation_failed', 'AC-54 c1 · more than 72 hours away is refused');
select is((public.set_dnd((select vikram from t), null) ->> 'ok')::boolean, true, 'AC-54 c1 · "until turned off" is a null end');
select is((select count(*)::int from public.do_not_disturb), 2, 'AC-54 c1 · one row per person');
select is((public.set_dnd((select priya from t), now() + interval '2 hours') ->> 'ok')::boolean, true, 'AC-54 c1 · setting again replaces');
select is((select count(*)::int from public.do_not_disturb where user_id = (select priya from t)), 1, 'AC-54 c1 · still one row');

select pg_temp.act_as((select priya from t));
set local role authenticated;
select is((select count(*)::int from public.do_not_disturb where user_id = (select priya from t)), 1, 'AC-54 c2 · a person reads their own DND');
select is((select count(*)::int from public.do_not_disturb where user_id = (select vikram from t)), 1,
  'AC-54 c2 · a workspace member sees a teammate''s DND (the mark on the avatar)');
select throws_ok($$ update public.do_not_disturb set until = null $$, '42501', null, 'AC-54 c2 · DND can''t be changed directly');
reset role;
select pg_temp.act_as((select meera from t));
set local role authenticated;
select is((select count(*)::int from public.do_not_disturb where user_id = (select priya from t)), 0,
  'AC-54 c3 · a guest who no longer shares a channel with Priya doesn''t see her DND (AC-09)');
reset role;
select pg_temp.act_as(gen_random_uuid());
set local role authenticated;
select is((select count(*)::int from public.do_not_disturb), 0, 'AC-54 c3 · someone outside the workspace sees none');
reset role;

-- an expired row reads as absent
update public.do_not_disturb set until = now() - interval '1 minute' where user_id = (select priya from t);
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is((select count(*)::int from public.do_not_disturb where user_id = (select priya from t)), 0, 'AC-54 c4 · an expired DND reads as off, even for its owner');
reset role;
set local role service_role;
select is((public.clear_dnd((select vikram from t)) ->> 'ok')::boolean, true, 'AC-54 c1 · turning it off');
select is((public.clear_dnd((select vikram from t)) ->> 'ok')::boolean, true, 'AC-54 c1 · twice is fine');
reset role;
select is((select count(*)::int from public.do_not_disturb where user_id = (select vikram from t)), 0, 'AC-54 c1 · and the row is gone');

select * from finish();
rollback;
