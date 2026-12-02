-- AC-51 thread-reply items and activity.created follow thread follows (AC-90, FF-5;
-- docs/plans/slice-18.md §3.4; migration 20261203210000_slice18_activity_follows.sql). Unfollowing
-- stops thread-reply items and the event behind reply notifications (AC-52); mentions still arrive.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

create temp table t on commit drop as
select 'a0000000-0000-4000-8000-000000000001'::uuid as arjun,
       'a0000000-0000-4000-8000-000000000002'::uuid as priya,
       'a0000000-0000-4000-8000-000000000004'::uuid as vikram,
       'b0000000-0000-4000-8000-000000000001'::uuid as ws,
       'c0000000-0000-4000-8000-000000000001'::uuid as general;
grant select on t to authenticated, service_role;

create function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.post(p_actor uuid, p_parent uuid, p_body text) returns uuid language sql as $$
  select ((public.post_message(p_actor, 'c0000000-0000-4000-8000-000000000001', p_parent, p_body, gen_random_uuid())) -> 'message' ->> 'id')::uuid;
$$;
create function pg_temp.told(p_user uuid, p_message uuid) returns integer language sql as $$
  select count(*)::integer from realtime.messages
   where event = 'activity.created' and topic = 'user:' || p_user::text and payload ->> 'messageId' = p_message::text;
$$;
create function pg_temp.kind_of(p_message uuid) returns text language sql as $$
  select f.kind from public.activity_feed('b0000000-0000-4000-8000-000000000001', null, null, 100, false) f
   where f.message_id = p_message;
$$;
grant execute on function pg_temp.kind_of(uuid) to authenticated;

set local role service_role;
create temp table m on commit drop as select pg_temp.post((select priya from t), null, 'thread of Priya') as t1;
grant select on m to authenticated;
create temp table r1 on commit drop as select pg_temp.post((select vikram from t), (select t1 from m), 'reply one') as id;
grant select on r1 to authenticated;
reset role;
select is(pg_temp.told((select priya from t), (select id from r1)), 1, 'AC-90 c6 · the starter, following, is told of a reply');
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is(pg_temp.kind_of((select id from r1)), 'reply', 'AC-51 c8 · and it is a reply item in her Activity');
reset role;

set local role service_role;
select public.set_thread_follow((select priya from t), (select t1 from m), false);
create temp table r2 on commit drop as select pg_temp.post((select arjun from t), (select t1 from m), 'reply two') as id;
grant select on r2 to authenticated;
reset role;
select is(pg_temp.told((select priya from t), (select id from r2)), 0, 'AC-90 c6 · after unfollowing she is not told of the next reply (no notification either)');
select is(pg_temp.told((select vikram from t), (select id from r2)), 1, 'AC-90 c6 · the others following still are');
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is(pg_temp.kind_of((select id from r2)), null, 'AC-51 c8 · the reply is no item in her Activity');
reset role;
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is(pg_temp.kind_of((select id from r1)), null, 'AC-51 c8 · nor are the thread''s earlier replies');
reset role;

set local role service_role;
create temp table r3 on commit drop as select pg_temp.post((select arjun from t), (select t1 from m), 'over to you <@' || (select priya from t) || '>') as id;
grant select on r3 to authenticated;
reset role;
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is(pg_temp.kind_of((select id from r3)), 'mention', 'AC-90 c6 · a mention in the unfollowed thread still arrives');
reset role;
select ok(exists (select 1 from realtime.messages where event = 'mention.created' and topic = 'user:' || (select priya from t)
                  and payload ->> 'messageId' = (select id from r3)::text), 'AC-90 c6 · with its mention.created event');

set local role service_role;
select public.set_thread_follow((select priya from t), (select t1 from m), false);
create temp table r4 on commit drop as select pg_temp.post((select vikram from t), (select t1 from m), 'reply four') as id;
grant select on r4 to authenticated;
reset role;
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is(pg_temp.kind_of((select id from r4)), null, 'AC-51 c8 · unfollowed again, the next reply is no item');
reset role;
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is(pg_temp.kind_of((select id from r3)), 'mention', 'AC-51 c8 · while the mention stays');
reset role;

-- A starter who unfollowed before any reply isn't told of the first one
set local role service_role;
create temp table t2 on commit drop as select pg_temp.post((select arjun from t), null, 'quiet thread') as id;
grant select on t2 to authenticated;
select public.set_thread_follow((select arjun from t), (select id from t2), false);
create temp table r5 on commit drop as select pg_temp.post((select vikram from t), (select id from t2), 'reply to quiet') as id;
grant select on r5 to authenticated;
reset role;
select is(pg_temp.told((select arjun from t), (select id from r5)), 0, 'AC-90 c6 · a starter who unfollowed first is not told of the first reply');
select pg_temp.act_as((select arjun from t));
set local role authenticated;
select is(pg_temp.kind_of((select id from r5)), null, 'AC-51 c8 · and gets no item for it');
reset role;

-- Following by hand brings the items and events
set local role service_role;
select public.set_thread_follow((select priya from t), (select id from t2), true);
create temp table r6 on commit drop as select pg_temp.post((select vikram from t), (select id from t2), 'reply after follow') as id;
grant select on r6 to authenticated;
reset role;
select is(pg_temp.told((select priya from t), (select id from r6)), 1, 'AC-90 c6 · someone who follows by hand is told of new replies');
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is(pg_temp.kind_of((select id from r6)), 'reply', 'AC-51 c8 · and gets them as reply items');
reset role;

select * from finish();
rollback;
