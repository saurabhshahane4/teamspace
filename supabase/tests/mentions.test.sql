-- Mentions in post_message, edit_message, delete_message and mark_mentions_seen
-- (docs/data-model.md §4.7, §5; ADR-0007 A7; AC-22, AC-23). Called as service_role.
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

select has_table('public', 'message_mention', 'message_mention exists');
select has_function('public', 'mark_mentions_seen', array['uuid', 'uuid[]'], 'mark_mentions_seen exists');

create temp table t on commit drop as
select 'a0000000-0000-4000-8000-000000000001'::uuid as arjun,
       'a0000000-0000-4000-8000-000000000002'::uuid as priya,
       'a0000000-0000-4000-8000-000000000003'::uuid as meera,
       'a0000000-0000-4000-8000-000000000004'::uuid as vikram,
       'c0000000-0000-4000-8000-000000000001'::uuid as general,
       'c0000000-0000-4000-8000-000000000002'::uuid as finance;
grant select on t to service_role;
set local role service_role;

-- Vikram mentions Priya, Meera (guest, not in #general) and himself in #general
create temp table m on commit drop as
select public.post_message((select vikram from t), (select general from t), null,
  format('Hi <@%s>, <@%s> and <@%s>', (select priya from t), (select meera from t), (select vikram from t)),
  gen_random_uuid()) as res;
create temp table mid on commit drop as select ((select res -> 'message' ->> 'id' from m))::uuid as id;

select is((select res ->> 'ok' from m), 'true', 'AC-22 · a message with mention tokens posts');
select results_eq(
  $$ select user_id from public.message_mention where message_id = (select id from mid) $$,
  $$ select 'a0000000-0000-4000-8000-000000000002'::uuid $$,
  'AC-22 · a <@id> token writes a mention row; Meera (can''t read #general) and the author get none');
select is(
  (select channel_id from public.message_mention where message_id = (select id from mid)),
  (select general from t), 'AC-22 · the mention row carries the channel');
select ok((select seen_at is null from public.message_mention where message_id = (select id from mid)),
  'AC-23 · a new mention is unseen');
select ok(
  (select (res -> 'message' -> 'mentions') @> to_jsonb(array[(select priya from t)::text]) from m),
  'AC-22 · the returned message lists its mentions');

-- Priya can't read #finance: a mention of her there is dropped
select is(
  (select count(*)::int from public.message_mention mm
     join public.message msg on msg.id = mm.message_id
    where msg.id = ((public.post_message((select vikram from t), (select finance from t), null,
                      format('FYI <@%s>', (select priya from t)), gen_random_uuid())) -> 'message' ->> 'id')::uuid),
  0, 'AC-22 · a mention of someone who can''t read the channel is dropped');

-- AC-23: mark_mentions_seen only touches the caller's own rows
select is(public.mark_mentions_seen((select arjun from t), array[(select id from mid)]) ->> 'seen', '0',
  'AC-23 · marking someone else''s mention seen changes nothing');
select ok((select seen_at is null from public.message_mention where message_id = (select id from mid)),
  'AC-23 · Priya''s mention is still unseen');
select is(public.mark_mentions_seen((select priya from t), array[(select id from mid), gen_random_uuid()]) ->> 'seen', '1',
  'AC-23 · Priya marks her mention seen; unknown ids are ignored');
create temp table seen_at on commit drop as
select seen_at from public.message_mention where message_id = (select id from mid);
select ok((select seen_at is not null from seen_at), 'AC-23 · seen_at is set');

-- AC-22: edit adds and removes mentions and keeps seen_at on the kept ones
select is(
  (public.edit_message((select vikram from t), (select id from mid),
     format('Hi <@%s> and <@%s>', (select priya from t), (select arjun from t)))) ->> 'ok',
  'true', 'AC-22 · Vikram edits the message to mention Priya and Arjun');
select results_eq(
  $$ select user_id from public.message_mention where message_id = (select id from mid) order by user_id $$,
  $$ values ('a0000000-0000-4000-8000-000000000001'::uuid), ('a0000000-0000-4000-8000-000000000002'::uuid) $$,
  'AC-22 · edit adds Arjun''s mention');
select is(
  (select seen_at from public.message_mention where message_id = (select id from mid) and user_id = (select priya from t)),
  (select seen_at from seen_at), 'AC-22 · edit keeps seen_at on a kept mention');
select is(
  (public.edit_message((select vikram from t), (select id from mid), 'Hi all')) ->> 'ok', 'true',
  'AC-22 · Vikram edits the mentions out');
select is((select count(*)::int from public.message_mention where message_id = (select id from mid)), 0,
  'AC-22 · edit removes dropped mentions');

-- AC-23: deleting a message removes its mentions
create temp table d on commit drop as
select ((public.post_message((select vikram from t), (select general from t), null,
  format('Ping <@%s>', (select priya from t)), gen_random_uuid())) -> 'message' ->> 'id')::uuid as id;
select public.delete_message((select vikram from t), (select id from d));
select is((select count(*)::int from public.message_mention where message_id = (select id from d)), 0,
  'AC-23 · deleting a message removes its mentions');

reset role;
select * from finish();
rollback;
