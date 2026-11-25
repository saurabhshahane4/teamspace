-- post_message (docs/data-model.md §5, ADR-0007). Called by route handlers as service_role.
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

create temp table t on commit drop as
select (select id from auth.users where email = 'priya@acme.test') as priya,
       (select id from auth.users where email = 'meera@acme.test') as meera,
       (select id from public.channel where name = 'general') as general,
       (select id from public.channel where name = 'finance') as finance,
       (select id from public.channel where name = 'project-x') as project_x,
       (select last_seq from public.channel where name = 'general') as general_seq_before,
       '00000000-0000-4000-8000-00000000c001'::uuid as cmid1,
       '00000000-0000-4000-8000-00000000c002'::uuid as cmid2;

grant select on t to service_role;
set local role service_role;

create temp table r1 on commit drop as
select public.post_message((select priya from t), (select general from t), null, 'Hello team', (select cmid1 from t)) as res;

select is((select (res ->> 'ok')::boolean from r1), true, 'AC-13 · a channel member can post');
select is((select (res ->> 'created')::boolean from r1), true, 'AC-13 · first post reports created');

select is(
  (select author_id from public.message where id = (select (res -> 'message' ->> 'id')::uuid from r1)),
  (select priya from t), 'AC-13 · stores the author');
select is(
  (select channel_id from public.message where id = (select (res -> 'message' ->> 'id')::uuid from r1)),
  (select general from t), 'AC-13 · stores the channel');
select ok(
  (select created_at is not null from public.message where id = (select (res -> 'message' ->> 'id')::uuid from r1)),
  'AC-13 · stores the time');
select is(
  (select seq from public.message where id = (select (res -> 'message' ->> 'id')::uuid from r1)),
  (select general_seq_before + 1 from t), 'seq is the channel''s last_seq + 1');
select is(
  (select change_seq from public.message where id = (select (res -> 'message' ->> 'id')::uuid from r1)),
  (select general_seq_before + 1 from t), 'change_seq equals seq on insert');

create temp table r2 on commit drop as
select public.post_message((select priya from t), (select general from t), null, 'Second', (select cmid2 from t)) as res;
select is((select (res -> 'message' ->> 'seq')::bigint from r2), (select general_seq_before + 2 from t),
  'seq increments for the next message');
select is((select last_seq from public.channel where id = (select general from t)), (select general_seq_before + 2 from t),
  'channel.last_seq follows');

-- AC-31: repeating client_msg_id returns the same message and inserts nothing
create temp table r3 on commit drop as
select public.post_message((select priya from t), (select general from t), null, 'Hello team', (select cmid1 from t)) as res;
select is((select res -> 'message' ->> 'id' from r3), (select res -> 'message' ->> 'id' from r1),
  'AC-31 · a repeated client_msg_id returns the same message id');
select is((select (res ->> 'created')::boolean from r3), false, 'AC-31 · a repeated client_msg_id reports not created');
select is((select count(*)::int from public.message where client_msg_id = (select cmid1 from t)), 1,
  'AC-31 · a repeated client_msg_id inserts no duplicate');

-- Non-member
select is(
  public.post_message((select priya from t), (select finance from t), null, 'let me in', gen_random_uuid()),
  '{"ok": false, "code": "not_a_member"}'::jsonb,
  'AC-14 c2 · a non-member gets not_a_member');
select is((select count(*)::int from public.message where channel_id = (select finance from t) and body = 'let me in'), 0,
  'AC-14 c2 · nothing is inserted for a non-member');

-- Guest posting in their channel (AC-14 c4)
select is(
  (public.post_message((select meera from t), (select project_x from t), null, 'guest here', gen_random_uuid()) ->> 'ok')::boolean,
  true, 'AC-14 c4 · an invited guest can post in their channel');

-- Too long
select is(
  public.post_message((select priya from t), (select general from t), null, repeat('a', 4001), gen_random_uuid()),
  '{"ok": false, "code": "message_too_long"}'::jsonb,
  'AC-41 · over 4,000 characters returns message_too_long');

reset role;
select * from finish();
rollback;
