-- Files and images (docs/data-model.md §4.7e, §5, §6; docs/plans/slice-12.md §3.1; ADR-0020).
-- The write functions, who reads an attachment row, that `authenticated` can touch neither the
-- table nor the bucket's objects, and that deleting a message queues its objects for removal.
begin;
create extension if not exists pgtap with schema extensions;
select plan(73);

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

-- An object in the bucket, as the Storage service would leave it after an upload.
create function pg_temp.put(p_path text, p_size bigint) returns void language sql as $$
  insert into storage.objects (bucket_id, name, metadata)
  values ('attachments', p_path, jsonb_build_object('size', p_size, 'mimetype', 'image/png'))
$$;
grant execute on function pg_temp.put(text, bigint) to service_role;

select has_function('public', 'create_attachment', array['uuid', 'uuid', 'text', 'bigint', 'text'], 'create_attachment exists');
select has_function('public', 'complete_attachment', array['uuid', 'uuid', 'text', 'text'], 'complete_attachment exists');
select has_function('public', 'sweep_attachments', array['interval', 'integer'], 'sweep_attachments exists');
select ok((select not b.public from storage.buckets b where b.id = 'attachments'), 'AC-57 · the attachments bucket exists and is private');
select is((select file_size_limit from storage.buckets where id = 'attachments'), 26214400::bigint, 'AC-55 · the bucket itself refuses files over 25 MiB');

-- A conversation for the DM cases: Priya and Vikram (Arjun is outside it).
select (public.start_dm((select priya from t), (select ws from t), array[(select vikram from t)]) -> 'channel' ->> 'id')::uuid as dm
  into temp table dmt;
grant select on dmt to authenticated, service_role;

set local role service_role;

-- ── create_attachment ───────────────────────────────────────────────────────────────────────────
create temp table a1 on commit drop as
select (public.create_attachment((select priya from t), (select general from t), 'shot.png', 2048, 'image/png') -> 'attachment' ->> 'id')::uuid as id;
grant select on a1 to authenticated, service_role;

select is((select status from public.attachment where id = (select id from a1)), 'pending', 'AC-55 · a new upload is pending');
select is((select storage_path from public.attachment where id = (select id from a1)),
  (select ws || '/' || general || '/' || (select id from a1) from t),
  'AC-57 · the object path is workspace/channel/attachment with no user text');
select is((select uploader_id from public.attachment where id = (select id from a1)), (select priya from t), 'AC-55 · the uploader is recorded');
select is(public.create_attachment((select vikram from t), (select project_x from t), 'x.txt', 10, 'text/plain') ->> 'code', 'not_a_member',
  'AC-55 · a workspace member outside a private channel can''t attach there');
select is(public.create_attachment((select meera from t), (select general from t), 'x.txt', 10, 'text/plain') ->> 'code', 'channel_not_found',
  'AC-55 · an uninvited guest learns nothing about the channel');
select is(public.create_attachment((select arjun from t), (select dm from dmt), 'x.txt', 10, 'text/plain') ->> 'code', 'channel_not_found',
  'AC-55 · an admin outside a direct message gets nothing, as for posting (AC-45)');
select ok((public.create_attachment((select vikram from t), (select dm from dmt), 'dm.txt', 10, 'text/plain') ->> 'ok')::boolean,
  'AC-55 · a DM participant can attach');
select ok((public.create_attachment((select meera from t), (select project_x from t), 'g.txt', 10, 'text/plain') ->> 'ok')::boolean,
  'AC-55 · an invited guest can attach in their channel');
select is(public.create_attachment((select priya from t), (select general from t), 'big.bin', 26214401, '') ->> 'code', 'file_too_large',
  'AC-55 · a file over 25 MiB is refused');
select is(public.create_attachment((select priya from t), (select general from t), 'zero.bin', 0, '') ->> 'code', 'validation_failed',
  'AC-55 · an empty file is refused');
select is(public.create_attachment((select priya from t), (select general from t), '', 10, '') ->> 'code', 'validation_failed',
  'AC-55 · a file with no name is refused');

-- the cap on unattached uploads: Arjun makes 30, the 31st is refused
select public.create_attachment((select arjun from t), (select general from t), 'f' || g || '.txt', 10, '') from generate_series(1, 30) g;
select is(public.create_attachment((select arjun from t), (select general from t), 'one-too-many.txt', 10, '') ->> 'code', 'limit_reached',
  'AC-55 · 30 unattached uploads is the cap');

-- at the cap, the same person's stale (over an hour old) uploads are reclaimed first
reset role;
update public.attachment set created_at = now() - interval '2 hours' where uploader_id = (select arjun from t) and status <> 'attached';
set local role service_role;
select ok((public.create_attachment((select arjun from t), (select general from t), 'after-reclaim.txt', 10, '') ->> 'ok')::boolean,
  'AC-55 · at the cap, the person''s own stale uploads are reclaimed and a new one is allowed');
select is((select count(*)::int from public.attachment where uploader_id = (select arjun from t) and status <> 'attached'), 1,
  'AC-55 · only the new upload is left');
select ok((select count(*) from public.attachment_cleanup) >= 30, 'AC-57 · and the reclaimed uploads'' objects are queued for removal');

-- ── complete_attachment ─────────────────────────────────────────────────────────────────────────
select is(public.complete_attachment((select priya from t), (select id from a1), 'image', 'image/png') ->> 'code', 'attachment_not_ready',
  'AC-55 · an upload whose bytes aren''t in the bucket isn''t ready');
reset role;
select pg_temp.put((select storage_path from public.attachment where id = (select id from a1)), 999);
set local role service_role;
select is(public.complete_attachment((select priya from t), (select id from a1), 'image', 'image/png') ->> 'code', 'attachment_not_ready',
  'AC-55 · an object of another size than declared isn''t ready');
reset role;
update storage.objects set metadata = jsonb_build_object('size', 2048) where bucket_id = 'attachments' and name = (select storage_path from public.attachment where id = (select id from a1));
set local role service_role;
select is(public.complete_attachment((select vikram from t), (select id from a1), 'image', 'image/png') ->> 'code', 'attachment_not_found',
  'AC-57 · someone else''s upload can''t be completed');
select ok((public.complete_attachment((select priya from t), (select id from a1), 'image', 'image/png') ->> 'ok')::boolean,
  'AC-55 · the uploader completes it');
select is((select kind || ' ' || content_type || ' ' || status from public.attachment where id = (select id from a1)), 'image image/png ready',
  'AC-56 · the sniffed kind and type are stored and the row is ready');

-- ── post_message with attachments ───────────────────────────────────────────────────────────────
-- a second ready upload of Priya's in #general, one in #project-x, one still pending, one of Vikram's
create temp table a2 on commit drop as
select (public.create_attachment((select priya from t), (select general from t), 'notes.pdf', 500, 'application/pdf') -> 'attachment' ->> 'id')::uuid as id,
       (public.create_attachment((select priya from t), (select project_x from t), 'other.pdf', 500, 'application/pdf') -> 'attachment' ->> 'id')::uuid as other_channel,
       (public.create_attachment((select priya from t), (select general from t), 'pending.pdf', 500, 'application/pdf') -> 'attachment' ->> 'id')::uuid as pending,
       (public.create_attachment((select vikram from t), (select general from t), 'v.pdf', 500, 'application/pdf') -> 'attachment' ->> 'id')::uuid as vikrams,
       (public.create_attachment((select priya from t), (select general from t), 'ghost.pdf', 500, 'application/pdf') -> 'attachment' ->> 'id')::uuid as ghost;
grant select on a2 to authenticated, service_role;
reset role;
select pg_temp.put(storage_path, 500) from public.attachment where id in (select id from a2) or id in (select other_channel from a2) or id in (select vikrams from a2) or id in (select ghost from a2);
set local role service_role;
select public.complete_attachment((select priya from t), (select id from a2), 'file', 'application/octet-stream');
select public.complete_attachment((select priya from t), (select other_channel from a2), 'file', 'application/octet-stream');
select public.complete_attachment((select vikram from t), (select vikrams from a2), 'file', 'application/octet-stream');
select public.complete_attachment((select priya from t), (select ghost from a2), 'file', 'application/octet-stream');
reset role;
-- the object is no longer the size the row declared (Storage forbids deleting rows directly)
update storage.objects set metadata = jsonb_build_object('size', 1) where bucket_id = 'attachments' and name = (select storage_path from public.attachment where id = (select ghost from a2));
set local role service_role;

select is(public.post_message((select priya from t), (select general from t), null, 'x', gen_random_uuid(), array[(select vikrams from a2)]) ->> 'code', 'attachment_not_found',
  'AC-55 · someone else''s upload can''t be attached');
select is(public.post_message((select priya from t), (select general from t), null, 'x', gen_random_uuid(), array[(select other_channel from a2)]) ->> 'code', 'attachment_not_found',
  'AC-57 · an upload made for another channel can''t be attached');
select is(public.post_message((select priya from t), (select general from t), null, 'x', gen_random_uuid(), array[(select pending from a2)]) ->> 'code', 'attachment_not_ready',
  'AC-55 · an upload that wasn''t completed can''t be attached');
select is(public.post_message((select priya from t), (select general from t), null, 'x', gen_random_uuid(), array[(select ghost from a2)]) ->> 'code', 'attachment_not_ready',
  'AC-55 · an upload whose object isn''t the declared size can''t be attached');
select is(public.post_message((select priya from t), (select general from t), null, 'x', gen_random_uuid(), array(select gen_random_uuid() from generate_series(1, 11))) ->> 'code', 'too_many_files',
  'AC-55 · more than 10 files is refused');
select is(public.post_message((select priya from t), (select general from t), null, '', gen_random_uuid()) ->> 'code', 'validation_failed',
  'AC-55 · a message with no text and no files is refused');
select is((select count(*)::int from public.message where author_id = (select priya from t) and body = 'x'), 0, 'AC-55 · a refused post stores nothing');

create temp table posted on commit drop as
select public.post_message((select priya from t), (select general from t), null, '', '11111111-1111-4111-8111-111111111111',
                           array[(select id from a1), (select id from a2)]) as r;
grant select on posted to authenticated, service_role;
select ok((select (r ->> 'ok')::boolean and (r ->> 'created')::boolean from posted), 'AC-55 · a files-only message posts');
select is((select count(*)::int from public.attachment where message_id = (select (r -> 'message' ->> 'id')::uuid from posted) and status = 'attached'), 2,
  'AC-55 · both files are attached to it');
select is((select array_agg(id order by position) from public.attachment where message_id = (select (r -> 'message' ->> 'id')::uuid from posted)),
  array[(select id from a1), (select id from a2)], 'AC-55 · in the order they were sent');
select is(public.post_message((select priya from t), (select general from t), null, '', '11111111-1111-4111-8111-111111111111',
                              array[(select id from a1), (select id from a2)]) -> 'message' ->> 'id',
  (select r -> 'message' ->> 'id' from posted),
  'AC-31 · a retry with the same client id returns the same message');
select is(public.post_message((select priya from t), (select general from t), null, '', '11111111-1111-4111-8111-111111111111',
                              array[(select id from a1), (select id from a2)]) ->> 'created', 'false', 'AC-31 · and says it wasn''t created again');
select is(public.post_message((select priya from t), (select general from t), null, 'again', gen_random_uuid(), array[(select id from a1)]) ->> 'code', 'attachment_not_found',
  'AC-55 · a file already on a message can''t be attached twice');
select ok((public.post_message((select priya from t), (select general from t), (select (r -> 'message' ->> 'id')::uuid from posted), '', gen_random_uuid(), array[]::uuid[]) ->> 'ok')::boolean = false,
  'AC-55 · an empty reply with no files is refused');

-- ── who reads an attachment row (RLS) ───────────────────────────────────────────────────────────
-- Priya's two files are in #general. One in the DM and one in #project-x (Priya, Meera) get posted too.
create temp table dm_file on commit drop as
select (public.create_attachment((select vikram from t), (select dm from dmt), 'dm-secret.txt', 20, 'text/plain') -> 'attachment' ->> 'id')::uuid as id;
create temp table px_file on commit drop as
select (public.create_attachment((select priya from t), (select project_x from t), 'px.txt', 20, 'text/plain') -> 'attachment' ->> 'id')::uuid as id;
create temp table fin_file on commit drop as
select (public.create_attachment((select vikram from t), (select finance from t), 'fin.txt', 20, 'text/plain') -> 'attachment' ->> 'id')::uuid as id;
reset role;
select pg_temp.put(storage_path, 20) from public.attachment where id in (select id from dm_file union all select id from px_file union all select id from fin_file);
set local role service_role;
select public.complete_attachment((select vikram from t), (select id from dm_file), 'file', 'application/octet-stream');
select public.complete_attachment((select priya from t), (select id from px_file), 'file', 'application/octet-stream');
select public.complete_attachment((select vikram from t), (select id from fin_file), 'file', 'application/octet-stream');
select public.post_message((select vikram from t), (select dm from dmt), null, 'secret', gen_random_uuid(), array[(select id from dm_file)]);
select public.post_message((select priya from t), (select project_x from t), null, 'px', gen_random_uuid(), array[(select id from px_file)]);
select public.post_message((select vikram from t), (select finance from t), null, 'fin', gen_random_uuid(), array[(select id from fin_file)]);
reset role;
grant select on dm_file, px_file, fin_file to authenticated;

create function pg_temp.sees(p_id uuid) returns int language sql as $$
  select count(*)::int from public.attachment where id = p_id;
$$;
grant execute on function pg_temp.sees(uuid) to authenticated;

select pg_temp.act_as((select priya from t));
set local role authenticated;
select is(pg_temp.sees((select id from a1)), 1, 'AC-57 · a member reads the files of a public channel');
select is(pg_temp.sees((select id from px_file)), 1, 'AC-57 · a member reads the files of their private channel');
select is(pg_temp.sees((select id from fin_file)), 0, 'AC-57 · a non-member of a private channel reads none');
select is(pg_temp.sees((select id from dm_file)), 1, 'AC-57 · a DM participant reads a DM''s files');
select is(pg_temp.sees((select pending from a2)), 0, 'AC-57 · even the uploader can''t read an unattached upload through the API');
reset role;

select pg_temp.act_as((select arjun from t));
set local role authenticated;
select is(pg_temp.sees((select id from a1)), 1, 'AC-57 · an admin reads files in a public channel');
select is(pg_temp.sees((select id from fin_file)), 0, 'AC-57 · an admin outside a private channel reads none');
select is(pg_temp.sees((select id from dm_file)), 0, 'AC-57 · an admin outside a DM reads none (AC-45)');
reset role;

select pg_temp.act_as((select meera from t));
set local role authenticated;
select is(pg_temp.sees((select id from px_file)), 1, 'AC-57 · an invited guest reads files in their channel');
select is(pg_temp.sees((select id from a1)), 0, 'AC-57 · a guest reads none in a channel they aren''t in');
reset role;

select pg_temp.act_as(gen_random_uuid());
set local role authenticated;
select is(pg_temp.sees((select id from a1)), 0, 'AC-57 · someone outside the workspace reads none');
reset role;

-- ── nothing is written, listed or read by `authenticated` ───────────────────────────────────────
select pg_temp.act_as((select priya from t));
set local role authenticated;
select throws_ok($$ insert into public.attachment (workspace_id, channel_id, uploader_id, name, size_bytes, storage_path, status)
                   values ((select ws from t), (select general from t), (select priya from t), 'x', 1, 'p', 'pending') $$, '42501', null,
  'AC-57 · a member can''t insert an attachment row directly (writes go through /api)');
select is((select count(*)::int from storage.objects where bucket_id = 'attachments'), 0, 'AC-57 · authenticated can''t list the bucket''s objects');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('attachments', 'sneaky') $$, '42501', null,
  'AC-57 · authenticated can''t upload to the bucket directly');
create function pg_temp.try_exec(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ran'; exception when others then return sqlstate; end $$;
grant execute on function pg_temp.try_exec(text) to authenticated;
select pg_temp.try_exec($$ update storage.objects set name = name || 'x' where bucket_id = 'attachments' $$);
select pg_temp.try_exec($$ delete from storage.objects where bucket_id = 'attachments' $$);
select pg_temp.try_exec($$ delete from storage.buckets where id = 'attachments' $$);
reset role;
select is((select count(*)::int from storage.objects where bucket_id = 'attachments' and name like '%x'), 0, 'AC-57 · authenticated can''t rename an object');
select ok((select count(*) from storage.objects where bucket_id = 'attachments') >= 5, 'AC-57 · authenticated can''t delete objects');
select ok(exists (select 1 from storage.buckets where id = 'attachments'), 'AC-57 · nor the bucket');
select ok(not has_function_privilege('authenticated', 'public.create_attachment(uuid, uuid, text, bigint, text)', 'execute'),
  'AC-57 · authenticated can''t call the write functions');
select ok(not has_function_privilege('anon', 'public.sweep_attachments(interval, integer)', 'execute'), 'AC-57 · nor anon');

-- ── edit_message keeps a files-only message valid ───────────────────────────────────────────────
set local role service_role;
select ok((public.edit_message((select priya from t), (select (r -> 'message' ->> 'id')::uuid from posted), '') ->> 'ok')::boolean,
  'AC-55 · the text of a message with files can be cleared');
create temp table text_only on commit drop as
select ((public.post_message((select vikram from t), (select general from t), null, 'plain', gen_random_uuid())) -> 'message' ->> 'id')::uuid as id;
select is(public.edit_message((select vikram from t), (select id from text_only), '') ->> 'code', 'validation_failed',
  'AC-55 · but a message without files can''t be emptied');

-- ── delete_message removes the files and queues their objects ───────────────────────────────────
create temp table before_delete on commit drop as
select array_agg(storage_path order by position) as paths from public.attachment where message_id = (select (r -> 'message' ->> 'id')::uuid from posted);
select is(public.delete_message((select vikram from t), (select (r -> 'message' ->> 'id')::uuid from posted)) ->> 'code', 'forbidden_role',
  'AC-57 · someone else can''t delete the message');
select is((select count(*)::int from public.attachment where message_id = (select (r -> 'message' ->> 'id')::uuid from posted)), 2, 'AC-57 · and its files stay');
select ok((public.delete_message((select priya from t), (select (r -> 'message' ->> 'id')::uuid from posted)) ->> 'ok')::boolean, 'AC-57 · the author deletes it');
select is((select count(*)::int from public.attachment where message_id = (select (r -> 'message' ->> 'id')::uuid from posted)), 0, 'AC-57 · its attachment rows are gone');
select is((select array_agg(storage_path order by storage_path) from public.attachment_cleanup where storage_path = any (array(select unnest(paths) from before_delete))),
  (select array_agg(p order by p) from unnest((select paths from before_delete)) p), 'AC-57 · and its objects are queued for removal');

-- ── sweep and discard ───────────────────────────────────────────────────────────────────────────
select ok((public.discard_attachment((select vikram from t), (select vikrams from a2)) ->> 'ok')::boolean, 'AC-55 · the uploader discards an unattached file');
select is((select count(*)::int from public.attachment where id = (select vikrams from a2)), 0, 'AC-55 · the row is gone');
select is(public.discard_attachment((select priya from t), (select id from px_file)) ->> 'code', 'forbidden_role', 'AC-55 · a file on a message can''t be discarded');
create temp table fresh on commit drop as select count(*)::int as n from public.attachment where status <> 'attached';
select public.sweep_attachments('24 hours', 50);
select is((select count(*)::int from public.attachment where status <> 'attached'), (select n from fresh),
  'AC-57 · a fresh unattached upload isn''t swept');
select ok(jsonb_array_length(public.sweep_attachments('0 seconds', 1000) -> 'paths') >= 30, 'AC-57 · abandoned uploads are swept and their objects returned for removal');
select is((select count(*)::int from public.attachment where status <> 'attached'), 0, 'AC-57 · no unattached row is left');
select is((select count(*)::int from public.attachment where status = 'attached'), 3, 'AC-57 · and attached files are never swept');
select public.finish_attachment_cleanup(array(select storage_path from public.attachment_cleanup));
select is((select count(*)::int from public.attachment_cleanup), 0, 'AC-57 · finishing clears the queue');

select * from finish();
rollback;
