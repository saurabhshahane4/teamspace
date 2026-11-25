-- message.updated / message.deleted on channel:{id} (docs/data-model.md §7.2, docs/api.md §6, ADR-0003).
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

select has_trigger('public', 'message', 'message_changed_broadcast', 'message has the update broadcast trigger');

create temp table posted on commit drop as
select ((public.post_message('a0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001',
          null, 'Draft', gen_random_uuid())) -> 'message' ->> 'id')::uuid as id;

select public.edit_message('a0000000-0000-4000-8000-000000000002', (select id from posted), 'Final');
create temp table upd on commit drop as
select m.payload from realtime.messages m
 where m.topic = 'channel:c0000000-0000-4000-8000-000000000001' and m.event = 'message.updated'
   and m.payload ->> 'messageId' = (select id::text from posted);

select is((select count(*)::int from upd), 1, 'AC-18 · an edit sends one message.updated');
-- realtime.send adds its own envelope fields (type, id); everything else must be ids only.
select is((select payload - 'type' - 'id' from upd),
  jsonb_build_object('messageId', (select id from posted), 'parentId', null,
    'changeSeq', (select change_seq from public.message where id = (select id from posted)), 'v', 1),
  'AC-18 · message.updated carries ids and changeSeq only, never the body');

select public.delete_message('a0000000-0000-4000-8000-000000000002', (select id from posted));
create temp table del on commit drop as
select m.payload from realtime.messages m
 where m.topic = 'channel:c0000000-0000-4000-8000-000000000001' and m.event = 'message.deleted'
   and m.payload ->> 'messageId' = (select id::text from posted);

select is((select count(*)::int from del), 1, 'AC-18 · a delete sends one message.deleted');
select is((select payload - 'type' - 'id' from del),
  jsonb_build_object('messageId', (select id from posted), 'parentId', null,
    'changeSeq', (select change_seq from public.message where id = (select id from posted)), 'v', 1),
  'AC-18 · message.deleted carries ids and changeSeq only');
select is((select count(*)::int from realtime.messages m
            where m.event = 'message.updated' and m.payload ->> 'messageId' = (select id::text from posted)),
  1, 'a delete does not also send message.updated');

select * from finish();
rollback;
