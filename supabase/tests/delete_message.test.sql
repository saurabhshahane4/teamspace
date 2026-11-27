-- delete_message (docs/data-model.md §5, ADR-0007 A8). Called by route handlers as service_role.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

select has_function('public', 'delete_message', array['uuid', 'uuid'], 'delete_message exists');

create temp table t on commit drop as
select 'a0000000-0000-4000-8000-000000000002'::uuid as priya,
       'a0000000-0000-4000-8000-000000000003'::uuid as meera,
       'a0000000-0000-4000-8000-000000000004'::uuid as vikram,
       'c0000000-0000-4000-8000-000000000001'::uuid as general;
grant select on t to service_role;
set local role service_role;

create temp table posted on commit drop as
select ((public.post_message((select priya from t), (select general from t), null, 'Oops, wrong channel', gen_random_uuid()))
         -> 'message' ->> 'id')::uuid as id;
create temp table before_delete on commit drop as
select change_seq from public.message where id = (select id from posted);

select is(public.delete_message((select vikram from t), (select id from posted)),
  '{"ok": false, "code": "forbidden_role"}'::jsonb,
  'AC-18 · Vikram can''t delete Priya''s message');
select is(public.delete_message((select meera from t), (select id from posted)),
  '{"ok": false, "code": "message_not_found"}'::jsonb,
  'AC-18 · a caller who can''t read the channel gets message_not_found');

select is(public.delete_message((select priya from t), (select id from posted)), '{"ok": true}'::jsonb,
  'AC-18 · the author can delete her message');
select ok((select deleted_at is not null from public.message where id = (select id from posted)),
  'AC-18 · deleted_at is set');
select is((select body from public.message where id = (select id from posted)), '',
  'AC-18 · the body is blanked');
select ok((select change_seq > (select change_seq from before_delete) from public.message where id = (select id from posted)),
  'AC-18 · the delete takes a newer change_seq (NFR-Reconnect)');
select is((select body from public.message_revision where message_id = (select id from posted)), 'Oops, wrong channel',
  'AC-18 · the old body is kept in message_revision');

select is(public.delete_message((select priya from t), (select id from posted)),
  '{"ok": false, "code": "message_not_found"}'::jsonb,
  'AC-18 · deleting twice returns message_not_found');

reset role;
select * from finish();
rollback;
