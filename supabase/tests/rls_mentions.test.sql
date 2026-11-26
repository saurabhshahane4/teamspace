-- RLS on message_mention (docs/data-model.md §6: own rows in channels the caller can read; AC-21, AC-23),
-- sidebar_state's mention_count and the mention.created event (§5, §7.2).
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

create function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

create temp table t on commit drop as
select 'a0000000-0000-4000-8000-000000000002'::uuid as priya,
       'a0000000-0000-4000-8000-000000000004'::uuid as vikram,
       'b0000000-0000-4000-8000-000000000001'::uuid as acme,
       'c0000000-0000-4000-8000-000000000001'::uuid as general,
       'c0000000-0000-4000-8000-000000000003'::uuid as project_x;
grant select on t to authenticated, service_role;

-- Vikram mentions Priya in #general, Priya mentions Meera in #project-x (a reply in a thread)
create temp table m on commit drop as
select ((public.post_message((select vikram from t), (select general from t), null,
          format('Ready, <@%s>?', (select priya from t)), gen_random_uuid())) -> 'message' ->> 'id')::uuid as id;
grant select on m to authenticated, service_role;
create temp table px on commit drop as
select ((public.post_message((select priya from t), (select project_x from t), null, 'Spec draft', gen_random_uuid()))
         -> 'message' ->> 'id')::uuid as parent;
select public.post_message((select priya from t), (select project_x from t), (select parent from px),
  'Thoughts, <@a0000000-0000-4000-8000-000000000003>?', gen_random_uuid());

-- Events (§7.2): mention.created on user:{id}, ids only
create temp table ev on commit drop as
select payload from realtime.messages
 where topic = 'user:' || (select priya from t) and event = 'mention.created'
   and payload ->> 'messageId' = (select id::text from m);
select is((select count(*)::int from ev), 1, 'AC-23 · a mention sends one mention.created to user:{id}');
select is((select payload ->> 'channelId' from ev), (select general::text from t), 'AC-23 · the event carries the channel id');
select ok((select payload::text not like '%Ready%' and payload ->> 'v' = '1' from ev),
  'AC-23 · the event carries ids only and v: 1');

-- Priya reads her own mention row only
select pg_temp.act_as('a0000000-0000-4000-8000-000000000002');
set local role authenticated;
select is((select count(*)::int from public.message_mention where message_id = (select id from m)), 1,
  'AC-23 · Priya reads her mention row');
select is((select count(*)::int from public.message_mention where user_id <> (select priya from t)), 0,
  'AC-23 · Priya reads no one else''s mention rows');
select is((select mention_count from public.sidebar_state((select acme from t)) where id = (select general from t)), 1,
  'AC-23 · Priya''s sidebar shows 1 mention in #general');
reset role;

-- Meera's mention in a thread counts towards her badge
select pg_temp.act_as('a0000000-0000-4000-8000-000000000003');
set local role authenticated;
select is((select mention_count from public.sidebar_state((select acme from t)) where id = (select project_x from t)), 1,
  'AC-23 · a mention in a thread counts towards the badge');
reset role;

-- Vikram reads none of Priya's rows
select pg_temp.act_as('a0000000-0000-4000-8000-000000000004');
set local role authenticated;
select is((select count(*)::int from public.message_mention), 0, 'AC-23 · Vikram reads 0 mention rows');
reset role;

-- After she sees it, the count drops
set local role service_role;
select public.mark_mentions_seen((select priya from t), array[(select id from m)]);
reset role;
select pg_temp.act_as('a0000000-0000-4000-8000-000000000002');
set local role authenticated;
select is((select mention_count from public.sidebar_state((select acme from t)) where id = (select general from t)), 0,
  'AC-23 · mention_count drops to 0 after mark_mentions_seen');
reset role;

-- A mention row in a channel Priya left isn't readable
select public.post_message((select vikram from t), (select general from t), null,
  format('Still there, <@%s>?', (select priya from t)), gen_random_uuid());
select public.leave_channel((select priya from t), (select general from t), null);
select pg_temp.act_as('a0000000-0000-4000-8000-000000000002');
set local role authenticated;
-- #general is public, so Priya (member role) can still read it; the row stays readable there.
select is((select count(*)::int from public.message_mention where channel_id = (select general from t)), 2,
  'AC-23 · a public channel''s mentions stay readable to a member-role user who left');
reset role;

-- Meera leaves #project-x: her mention there is no longer readable
select public.leave_channel('a0000000-0000-4000-8000-000000000003', (select project_x from t), null);
select pg_temp.act_as('a0000000-0000-4000-8000-000000000003');
set local role authenticated;
select is((select count(*)::int from public.message_mention), 0,
  'AC-21 · a mention row in a private channel the user left isn''t readable');
reset role;

select * from finish();
rollback;
