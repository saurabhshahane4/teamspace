-- Thread replies in post_message and delete_message (docs/data-model.md §4.6, §5; ADR-0007; AC-20, AC-36).
-- Called by route handlers as service_role.
begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

create temp table t on commit drop as
select 'a0000000-0000-4000-8000-000000000002'::uuid as priya,
       'a0000000-0000-4000-8000-000000000004'::uuid as vikram,
       'c0000000-0000-4000-8000-000000000001'::uuid as general,
       'c0000000-0000-4000-8000-000000000003'::uuid as project_x;
grant select on t to service_role;
set local role service_role;

create temp table parent on commit drop as
select ((public.post_message((select priya from t), (select general from t), null, 'Lunch on Friday?', gen_random_uuid()))
         -> 'message' ->> 'id')::uuid as id;

create temp table reply_key on commit drop as select gen_random_uuid() as k;
create temp table reply on commit drop as
select public.post_message((select vikram from t), (select general from t), (select id from parent),
         'Yes, count me in', (select k from reply_key)) as res;

select is((select res ->> 'ok' from reply), 'true', 'AC-20 · Vikram can reply to Priya''s message');
select is((select res -> 'message' ->> 'parentId' from reply), (select id::text from parent),
  'AC-20 · the reply is stored with its parent_id');
select is((select reply_count from public.message where id = (select id from parent)), 1,
  'AC-20 · the parent''s reply_count becomes 1');
select ok((select last_reply_at is not null from public.message where id = (select id from parent)),
  'AC-20 · the parent''s last_reply_at is set');
select is(
  (select change_seq from public.message where id = (select id from parent)),
  (select (res -> 'message' ->> 'seq')::bigint + 1 from reply),
  'AC-20 · the reply takes seq n and the parent change_seq n+1');
reset role;
select is(
  (select count(*)::int from realtime.messages
    where topic = 'channel:' || (select general from t) and event = 'message.updated'
      and payload ->> 'messageId' = (select id::text from parent)),
  1, 'AC-20 · a reply sends message.updated for the parent (new reply count)');
set local role service_role;

-- AC-31: the same clientMsgId returns the existing reply and doesn't count it twice
select is(
  (public.post_message((select vikram from t), (select general from t), (select id from parent),
     'Yes, count me in', (select k from reply_key))) ->> 'created',
  'false', 'AC-20 · a repeated clientMsgId returns the existing reply');
select is((select reply_count from public.message where id = (select id from parent)), 1,
  'AC-20 · a repeated clientMsgId doesn''t count the reply twice');

-- invalid parents
select is(
  public.post_message((select priya from t), (select general from t), (select (res -> 'message' ->> 'id')::uuid from reply),
    'Reply to a reply', gen_random_uuid()),
  '{"ok": false, "code": "invalid_parent"}'::jsonb,
  'AC-20 · replying to a reply returns invalid_parent');
select is(
  public.post_message((select priya from t), (select project_x from t), (select id from parent),
    'Wrong channel', gen_random_uuid()),
  '{"ok": false, "code": "invalid_parent"}'::jsonb,
  'AC-20 · replying with a parent from another channel returns invalid_parent');
select is(
  public.post_message((select priya from t), (select general from t), gen_random_uuid(),
    'No such parent', gen_random_uuid()),
  '{"ok": false, "code": "invalid_parent"}'::jsonb,
  'AC-20 · replying to an unknown message returns invalid_parent');

create temp table gone on commit drop as
select ((public.post_message((select priya from t), (select general from t), null, 'Soon gone', gen_random_uuid()))
         -> 'message' ->> 'id')::uuid as id;
select public.delete_message((select priya from t), (select id from gone));
select is(
  public.post_message((select vikram from t), (select general from t), (select id from gone),
    'Too late', gen_random_uuid()),
  '{"ok": false, "code": "invalid_parent"}'::jsonb,
  'AC-20 · replying to a deleted message returns invalid_parent');

-- AC-36: deleting a reply lowers the count; deleting a parent keeps its replies and count
create temp table second_reply on commit drop as
select ((public.post_message((select priya from t), (select general from t), (select id from parent),
         'Booked a table', gen_random_uuid())) -> 'message' ->> 'id')::uuid as id;
select is((select reply_count from public.message where id = (select id from parent)), 2,
  'AC-20 · a second reply makes the count 2');

create temp table before_reply_delete on commit drop as
select change_seq from public.message where id = (select id from parent);
select public.delete_message((select priya from t), (select id from second_reply));
select is((select reply_count from public.message where id = (select id from parent)), 1,
  'AC-36 · deleting a reply lowers the parent''s reply_count');
select ok(
  (select change_seq > (select change_seq from before_reply_delete) from public.message where id = (select id from parent)),
  'AC-36 · the parent takes a newer change_seq when its count drops');

select is(public.delete_message((select priya from t), (select id from parent)), '{"ok": true}'::jsonb,
  'AC-36 · Priya deletes the parent');
select results_eq(
  $$ select reply_count, (select count(*)::int from public.message r
                            where r.parent_id = p.id and r.deleted_at is null)
       from public.message p where p.id = (select id from parent) $$,
  $$ values (1, 1) $$,
  'AC-36 · deleting a parent with replies keeps its replies and reply_count');

reset role;
select * from finish();
rollback;
