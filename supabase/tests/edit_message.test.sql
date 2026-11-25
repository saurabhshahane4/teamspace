-- edit_message (docs/data-model.md §5, ADR-0007 A8). Called by route handlers as service_role.
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

select has_function('public', 'edit_message', array['uuid', 'uuid', 'text'], 'edit_message exists');

create temp table t on commit drop as
select 'a0000000-0000-4000-8000-000000000002'::uuid as priya,
       'a0000000-0000-4000-8000-000000000003'::uuid as meera,
       'a0000000-0000-4000-8000-000000000004'::uuid as vikram,
       'c0000000-0000-4000-8000-000000000001'::uuid as general;
grant select on t to service_role;
set local role service_role;

create temp table posted on commit drop as
select ((public.post_message((select priya from t), (select general from t), null, 'First draft', gen_random_uuid()))
         -> 'message' ->> 'id')::uuid as id;
create temp table before_edit on commit drop as
select change_seq from public.message where id = (select id from posted);

create temp table r on commit drop as
select public.edit_message((select priya from t), (select id from posted), 'Second draft') as res;

select is((select (res ->> 'ok')::boolean from r), true, 'AC-18 · the author can edit her message');
select is((select body from public.message where id = (select id from posted)), 'Second draft',
  'AC-18 · the new body is stored');
select ok((select edited_at is not null from public.message where id = (select id from posted)),
  'AC-18 · edited_at is set, so the message shows "(edited)"');
select ok((select change_seq > (select change_seq from before_edit) from public.message where id = (select id from posted)),
  'AC-18 · the edit takes a newer change_seq (NFR-Reconnect)');
select is((select change_seq from public.message where id = (select id from posted)),
  (select last_seq from public.channel where id = (select general from t)),
  'the new change_seq is the channel''s last_seq');
select is((select (res -> 'message' ->> 'editedAt') is not null from r), true,
  'AC-18 · the returned message carries editedAt');
select is((select body from public.message_revision where message_id = (select id from posted)), 'First draft',
  'AC-18 · the old body is kept in message_revision');

select is(public.edit_message((select vikram from t), (select id from posted), 'Not mine'),
  '{"ok": false, "code": "forbidden_role"}'::jsonb,
  'AC-18 · Vikram can''t edit Priya''s message');
select is(public.edit_message((select meera from t), (select id from posted), 'Not mine'),
  '{"ok": false, "code": "message_not_found"}'::jsonb,
  'AC-18 · a caller who can''t read the channel gets message_not_found');
select is(public.edit_message((select priya from t), (select id from posted), repeat('a', 4001)),
  '{"ok": false, "code": "message_too_long"}'::jsonb,
  'AC-41 · an edit over 4,000 characters returns message_too_long');
select is(public.edit_message((select priya from t), (select id from posted), ''),
  '{"ok": false, "code": "validation_failed"}'::jsonb,
  'an empty edit returns validation_failed');

select public.delete_message((select priya from t), (select id from posted));
select is(public.edit_message((select priya from t), (select id from posted), 'Too late'),
  '{"ok": false, "code": "message_not_found"}'::jsonb,
  'AC-18 · a deleted message can''t be edited');

reset role;
select * from finish();
rollback;
