-- thread_follow, the follow rules, set_thread_follow, mark_thread_read and thread.changed
-- (docs/data-model.md §4.7n, §5, §6, §7.2; docs/plans/slice-18.md §3.4; docs/decisions.md FF-5;
-- AC-90, AC-87, AC-21, AC-37, AC-45). Seed: data-model §9. Each person posts fewer than 10
-- messages here (the posting limit counts within one transaction, `now()` doesn't move).
begin;
create extension if not exists pgtap with schema extensions;
select plan(58);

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
create function pg_temp.post(p_actor uuid, p_channel uuid, p_parent uuid, p_body text) returns uuid language sql as $$
  select ((public.post_message(p_actor, p_channel, p_parent, p_body, gen_random_uuid())) -> 'message' ->> 'id')::uuid;
$$;
-- The stored row, read as the test owner (no RLS): following, or null when there is no row.
create function pg_temp.following(p_user uuid, p_thread uuid) returns boolean language sql as $$
  select tf.following from public.thread_follow tf where tf.user_id = p_user and tf.message_id = p_thread;
$$;
create function pg_temp.read_mark(p_user uuid, p_thread uuid) returns bigint language sql as $$
  select tf.last_read_seq from public.thread_follow tf where tf.user_id = p_user and tf.message_id = p_thread;
$$;
create function pg_temp.mention(p_user uuid) returns text language sql as $$
  select '<@' || p_user::text || '>';
$$;

-- ── The table ───────────────────────────────────────────────────────────────────────────────
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relname = 'thread_follow' and c.relrowsecurity), 1,
  'AC-90 c1 · thread_follow has row level security on');
select table_privs_are('public', 'thread_follow', 'authenticated', array['SELECT'], 'AC-90 c1 · authenticated holds SELECT only on thread_follow');
select table_privs_are('public', 'thread_follow', 'anon', array[]::text[], 'AC-90 c1 · anon holds nothing on thread_follow');
select has_trigger('public', 'message', 'thread_follow_on_reply', 'AC-90 c2 · message has the follow-on-reply trigger');
select has_trigger('public', 'message_mention', 'thread_follow_on_mention', 'AC-90 c2 · message_mention has the follow-on-mention trigger');
select has_trigger('public', 'thread_follow', 'thread_follow_broadcast', 'AC-90 c7 · thread_follow has its event trigger');
select function_privs_are('public', 'set_thread_follow', array['uuid', 'uuid', 'boolean'], 'authenticated', array[]::text[], 'AC-90 c1 · authenticated cannot execute set_thread_follow');
select function_privs_are('public', 'set_thread_follow', array['uuid', 'uuid', 'boolean'], 'service_role', array['EXECUTE'], 'AC-90 c1 · service_role can execute set_thread_follow');
select function_privs_are('public', 'mark_thread_read', array['uuid', 'uuid'], 'authenticated', array[]::text[], 'AC-87 c4 · authenticated cannot execute mark_thread_read');

-- ── Automatic follows (FF-5) ────────────────────────────────────────────────────────────────
set local role service_role;
create temp table m on commit drop as
select pg_temp.post((select priya from t), (select general from t), null, 'thread one') as t1,
       pg_temp.post((select vikram from t), (select general from t), null, 'thread two') as t2,
       pg_temp.post((select arjun from t), (select general from t), null, 'look ' || pg_temp.mention((select vikram from t))) as t3,
       pg_temp.post((select priya from t), (select project_x from t), null, 'project thread') as px,
       pg_temp.post((select vikram from t), (select finance from t), null, 'finance thread') as fin;
grant select on m to authenticated, service_role;
reset role;

select is(pg_temp.following((select priya from t), (select t1 from m)), null::boolean,
  'AC-90 c2 · a message with no replies yet is no thread: its author follows nothing');
select is(pg_temp.following((select vikram from t), (select t3 from m)), true,
  'AC-90 c2 · a person mentioned in a message follows its thread');

set local role service_role;
create temp table r on commit drop as
select pg_temp.post((select vikram from t), (select general from t), (select t1 from m), 'first reply') as r1;
reset role;
select is(pg_temp.following((select vikram from t), (select t1 from m)), true, 'AC-90 c2 · replying follows the thread');
select is(pg_temp.read_mark((select vikram from t), (select t1 from m)),
  (select seq from public.message where id = (select r1 from r)), 'AC-90 c2 · and marks it read up to the reply');
select is(pg_temp.following((select priya from t), (select t1 from m)), true, 'AC-90 c2 · the first reply follows the thread''s starter');
select is(pg_temp.read_mark((select priya from t), (select t1 from m)), 0::bigint, 'AC-87 c3 · for whom the reply is unread');

set local role service_role;
select pg_temp.post((select arjun from t), (select general from t), (select t2 from m), 'hey ' || pg_temp.mention((select priya from t)));
reset role;
select is(pg_temp.following((select priya from t), (select t2 from m)), true, 'AC-90 c2 · being mentioned in a reply follows the thread');
select is(pg_temp.following((select arjun from t), (select t2 from m)), true, 'AC-90 c2 · and its replier');
select is(pg_temp.following((select vikram from t), (select t2 from m)), true, 'AC-90 c2 · and its starter');

-- ── Explicit follow and unfollow ────────────────────────────────────────────────────────────
set local role service_role;
select is(public.set_thread_follow((select priya from t), (select t1 from m), false),
  '{"ok": true, "changed": true, "following": false}'::jsonb, 'AC-90 c3 · the starter unfollows');
select is((public.set_thread_follow((select priya from t), (select t1 from m), false) ->> 'changed')::boolean, false,
  'AC-90 c3 · unfollowing again changes nothing');
select pg_temp.post((select vikram from t), (select general from t), (select t1 from m), 'second reply');
reset role;
select is(pg_temp.following((select priya from t), (select t1 from m)), false,
  'AC-90 c3 · a later reply by someone else doesn''t follow the starter again');

set local role service_role;
select pg_temp.post((select priya from t), (select general from t), (select t1 from m), 'I am back');
reset role;
select is(pg_temp.following((select priya from t), (select t1 from m)), true, 'AC-90 c3 · replying again follows again');

set local role service_role;
select public.set_thread_follow((select priya from t), (select t2 from m), false);
select pg_temp.post((select arjun from t), (select general from t), (select t2 from m), 'again ' || pg_temp.mention((select priya from t)));
reset role;
select is(pg_temp.following((select priya from t), (select t2 from m)), true,
  'AC-90 c3 · a new mention follows again after an unfollow (mentions still arrive)');

set local role service_role;
select is(public.set_thread_follow((select arjun from t), (select t1 from m), true),
  '{"ok": true, "changed": true, "following": true}'::jsonb, 'AC-90 c3 · anyone who can read a thread can follow it');
select is((public.set_thread_follow((select arjun from t), (select t1 from m), true) ->> 'changed')::boolean, false,
  'AC-90 c3 · following again changes nothing');
reset role;
select is(pg_temp.read_mark((select arjun from t), (select t1 from m)),
  (select max(seq) from public.message where parent_id = (select t1 from m)),
  'AC-90 c3 · a thread followed by hand starts read up to its newest reply');

-- ── Who may follow (the message rule, AC-21, AC-37, AC-45) ──────────────────────────────────
set local role service_role;
create temp table pub on commit drop as
select (public.create_channel((select vikram from t), (select ws from t), 'open-room-18', 'public', null) -> 'channel' ->> 'id')::uuid as id;
create temp table dm on commit drop as
select (public.start_dm((select priya from t), (select ws from t), array[(select vikram from t)]) -> 'channel' ->> 'id')::uuid as id;
create temp table mo on commit drop as
select pg_temp.post((select vikram from t), (select id from pub), null, 'open thread') as op,
       pg_temp.post((select priya from t), (select id from dm), null, 'dm thread') as dmm;
grant select on pub, dm, mo to authenticated, service_role;

select is((public.set_thread_follow((select priya from t), (select op from mo), true) ->> 'ok')::boolean, true,
  'AC-90 c4 · a member can follow a thread in a public channel without joining it');
select is((public.set_thread_follow((select arjun from t), (select op from mo), true) ->> 'ok')::boolean, true,
  'AC-90 c4 · so can an admin');
select is(public.set_thread_follow((select priya from t), (select fin from m), true) ->> 'code', 'message_not_found',
  'AC-37 c1 · a member outside private #finance can''t follow its thread, and learns nothing');
select is(public.set_thread_follow((select arjun from t), (select fin from m), true) ->> 'code', 'message_not_found',
  'AC-37 c1 · nor an admin outside it (no override)');
select is(public.set_thread_follow((select meera from t), (select t1 from m), true) ->> 'code', 'message_not_found',
  'AC-37 c1 · nor a guest outside #general');
select is((public.set_thread_follow((select meera from t), (select px from m), true) ->> 'ok')::boolean, true,
  'AC-90 c4 · an invited guest follows a thread in their channel');
select is(public.set_thread_follow((select arjun from t), (select dmm from mo), true) ->> 'code', 'message_not_found',
  'AC-45 c1 · an admin outside a direct message can''t follow its thread');
select is(public.set_thread_follow((select priya from t), (select r1 from r), true) ->> 'code', 'validation_failed',
  'AC-90 c4 · a reply is no thread of its own');
select is(public.set_thread_follow((select priya from t), gen_random_uuid(), true) ->> 'code', 'message_not_found',
  'AC-90 c4 · an unknown message');
select is(public.set_thread_follow((select priya from t), (select t1 from m), null) ->> 'code', 'validation_failed',
  'AC-90 c4 · following needs a yes or no');
select public.update_channel_topic((select vikram from t), (select id from pub), 'Open topic');
select is(public.set_thread_follow((select vikram from t), (select id from public.message where channel_id = (select id from pub) and kind = 'system' limit 1), true) ->> 'code',
  'message_not_found', 'AC-64 c4 · a system line has no thread to follow');
reset role;

-- ── Reading a thread (AC-87) ────────────────────────────────────────────────────────────────
set local role service_role;
select is(public.mark_thread_read((select priya from t), (select t2 from m)), '{"ok": true, "changed": true}'::jsonb,
  'AC-87 c4 · opening a followed thread marks it read');
reset role;
select is(pg_temp.read_mark((select priya from t), (select t2 from m)),
  (select max(seq) from public.message where parent_id = (select t2 from m)), 'AC-87 c4 · up to its newest reply');
set local role service_role;
select is(public.mark_thread_read((select priya from t), (select t2 from m)), '{"ok": true, "changed": false}'::jsonb,
  'AC-87 c4 · again changes nothing');
select is(public.mark_thread_read((select priya from t), (select fin from m)), '{"ok": true, "changed": false}'::jsonb,
  'AC-37 c1 · a thread the person can''t read is ignored without a word');
select is(public.mark_thread_read((select priya from t), gen_random_uuid()), '{"ok": true, "changed": false}'::jsonb,
  'AC-87 c4 · so is an unknown id');
reset role;

-- ── RLS: private to the person, and only while they can read the thread ──────────────────────
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is((select count(*)::int from public.thread_follow where user_id <> (select priya from t)), 0,
  'AC-90 c5 · a member never reads anyone else''s follows');
select is((select array_agg(message_id order by message_id) from public.thread_follow),
  (select array_agg(x order by x) from unnest(array[(select t1 from m), (select t2 from m), (select op from mo)]) x),
  'AC-90 c5 · Priya reads exactly her own follows (#general, and the public channel she can read)');
select throws_ok($$ insert into public.thread_follow (user_id, message_id, channel_id) values ((select priya from t), (select t3 from m), (select general from t)) $$,
  '42501', null, 'AC-90 c5 · a follow can''t be written directly');
select throws_ok($$ update public.thread_follow set following = false $$,
  '42501', null, 'AC-90 c5 · nor changed directly');
reset role;

select pg_temp.act_as((select arjun from t));
set local role authenticated;
select is((select count(*)::int from public.thread_follow), 3,
  'AC-90 c5 · an admin reads his own three (two #general threads, the public one) and no one else''s');
reset role;

select pg_temp.act_as((select vikram from t));
set local role authenticated;
select ok((select fin from m) <> all (coalesce((select array_agg(message_id) from public.thread_follow), '{}'::uuid[])),
  'AC-90 c5 · a message with no replies is followed only once it has a thread (Vikram''s #finance post)');
reset role;

-- Lost access: the row stays, RLS hides it, and it shows again when access returns (AC-21).
set local role service_role;
select pg_temp.post((select meera from t), (select project_x from t), (select px from m), 'guest reply');
select public.leave_channel((select meera from t), (select project_x from t));
reset role;
select is(pg_temp.following((select meera from t), (select px from m)), true, 'AC-21 c3 · the follow of a guest who left is still stored');
select pg_temp.act_as((select meera from t));
set local role authenticated;
select is((select count(*)::int from public.thread_follow), 0, 'AC-21 c3 · but a guest who left #project-x reads none of it');
reset role;
insert into public.channel_member (channel_id, user_id, workspace_id, added_by)
values ((select project_x from t), (select meera from t), (select ws from t), (select priya from t));
select pg_temp.act_as((select meera from t));
set local role authenticated;
select is((select count(*)::int from public.thread_follow), 1, 'AC-21 c3 · it shows again once she is back');
reset role;

-- A member removed from a private channel
set local role service_role;
select pg_temp.post((select vikram from t), (select finance from t), (select fin from m), 'finance reply');
reset role;
insert into public.channel_member (channel_id, user_id, workspace_id, added_by)
values ((select finance from t), (select priya from t), (select ws from t), (select vikram from t));
set local role service_role;
select is((public.set_thread_follow((select priya from t), (select fin from m), true) ->> 'ok')::boolean, true,
  'AC-90 c4 · once in #finance, Priya can follow its thread');
reset role;
delete from public.channel_member where channel_id = (select finance from t) and user_id = (select priya from t);
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is((select count(*)::int from public.thread_follow where message_id = (select fin from m)), 0,
  'AC-21 c3 · and it drops out of what she reads the moment she is removed');
reset role;
set local role service_role;
select is(public.set_thread_follow((select priya from t), (select fin from m), false) ->> 'code', 'message_not_found',
  'AC-37 c1 · nor can she change it any more');
reset role;

select pg_temp.act_as(null);
set local role anon;
select throws_ok($$ select count(*) from public.thread_follow $$, '42501', null, 'AC-90 c5 · anonymous can''t read thread_follow');
reset role;

-- ── thread.changed: ids only, to the person's own topic (security rule 3) ────────────────────
select ok((select count(*) from realtime.messages where event = 'thread.changed' and topic = 'user:' || (select priya from t)) > 0,
  'AC-90 c7 · a follow change sends thread.changed to the person''s own topic');
select is((select payload - 'id' from realtime.messages
            where event = 'thread.changed' and topic = 'user:' || (select arjun from t)
              and payload ->> 'threadId' = (select op from mo)::text limit 1),
  jsonb_build_object('type', 'thread.changed', 'threadId', (select op from mo), 'v', 1),
  'AC-90 c7 · its payload is the thread id only');
select is((select count(*)::int from realtime.messages where event = 'thread.changed'
            and (payload::text like '%thread one%' or payload::text like '%reply%')), 0,
  'AC-90 c7 · and never message text');
select * from finish();
rollback;
