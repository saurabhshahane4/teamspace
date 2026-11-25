-- create_channel (docs/data-model.md §4.4, §5; docs/plans/slice-3.md PR 2; ADR-0005: channel.created
-- is audited in the same transaction). Seed: data-model §9.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

create function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

select has_function('public', 'create_channel', array['uuid', 'uuid', 'text', 'text', 'text', 'text'],
  'create_channel(actor, ws, name, visibility, topic, request_id) exists');

-- Priya creates a public channel and is its only member
create temp table pub on commit drop as
select public.create_channel('a0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001',
  'design-s3', 'public', 'Design reviews', null) as res;

select is((select res ->> 'ok' from pub), 'true', 'AC-05 · Priya creates a public channel');
select is((select res -> 'channel' ->> 'name' from pub), 'design-s3', 'AC-05 · the returned channel carries its name');
select is((select res -> 'channel' ->> 'visibility' from pub), 'public', 'AC-05 · the returned channel is public');
select is((select res -> 'channel' ->> 'membership' from pub), 'member', 'AC-05 · the creator is a member');
select is((select res -> 'channel' ->> 'topic' from pub), 'Design reviews', 'AC-11 · the topic is stored');
select is((select array_agg(cm.user_id::text) from public.channel_member cm
            where cm.channel_id = (select (res -> 'channel' ->> 'id')::uuid from pub)),
  array['a0000000-0000-4000-8000-000000000002'], 'AC-05 · Priya is the only member of the new channel');
select is((select count(*)::int from public.audit_event
            where action = 'channel.created' and actor_id = 'a0000000-0000-4000-8000-000000000002'
              and channel_id = (select (res -> 'channel' ->> 'id')::uuid from pub) and outcome = 'allowed'),
  1, 'AC-05 · creating writes one channel.created audit row');
select is((select count(*)::int from realtime.messages m
            where m.topic = 'user:a0000000-0000-4000-8000-000000000002' and m.event = 'membership.changed'
              and m.payload ->> 'channelId' = (select res -> 'channel' ->> 'id' from pub)
              and m.payload ->> 'change' = 'added'),
  1, 'AC-05 · the creator gets membership.changed added, so the sidebar updates');

-- Priya creates a private channel; Vikram can't read it
create temp table priv on commit drop as
select public.create_channel('a0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001',
  'secret-s3', 'private', null, null) as res;
select is((select res -> 'channel' ->> 'visibility' from priv), 'private', 'AC-05 · Priya creates a private channel');
-- The temp table isn't readable as authenticated, so carry the id in a setting.
select set_config('test.priv_id', (select res -> 'channel' ->> 'id' from priv), true);
select pg_temp.act_as('a0000000-0000-4000-8000-000000000004');
set local role authenticated;
select is((select count(*)::int from public.channel where id = current_setting('test.priv_id')::uuid),
  0, 'AC-05 · Vikram reads 0 rows of Priya''s new private channel');
reset role;

-- Who may create
select is(public.create_channel('a0000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000001',
  'guest-s3', 'public', null, null),
  '{"ok": false, "code": "forbidden_role"}'::jsonb, 'AC-05 · Meera (guest) gets forbidden_role');
select is(public.create_channel(gen_random_uuid(), 'b0000000-0000-4000-8000-000000000001',
  'outsider-s3', 'public', null, null),
  '{"ok": false, "code": "forbidden_role"}'::jsonb, 'AC-05 · someone outside the workspace gets forbidden_role');
select is(public.create_channel('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
  'admin-s3', 'private', null, null) ->> 'ok', 'true', 'AC-05 · Arjun (admin) creates a channel');

-- AC-35: unique regardless of case; the name rule
select is(public.create_channel('a0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001',
  'General', 'public', null, null),
  '{"ok": false, "code": "channel_name_taken"}'::jsonb, 'AC-35 · "General" is taken because "general" exists');
select is(public.create_channel('a0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001',
  'finance', 'public', null, null),
  '{"ok": false, "code": "channel_name_taken"}'::jsonb, 'AC-35 · a private channel''s name is taken too');
select is(public.create_channel('a0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001',
  'my channel', 'public', null, null),
  '{"ok": false, "code": "validation_failed"}'::jsonb, 'AC-35 · "my channel" returns validation_failed');
select is(public.create_channel('a0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001',
  '', 'public', null, null),
  '{"ok": false, "code": "validation_failed"}'::jsonb, 'AC-35 · an empty name returns validation_failed');
select is(public.create_channel('a0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001',
  repeat('a', 81), 'public', null, null),
  '{"ok": false, "code": "validation_failed"}'::jsonb, 'AC-35 · an 81-character name returns validation_failed');
select is(public.create_channel('a0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001',
  repeat('a', 80), 'public', null, null) ->> 'ok', 'true', 'AC-35 · an 80-character name is accepted');
select is(public.create_channel('a0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001',
  'topic-s3', 'public', repeat('t', 251), null),
  '{"ok": false, "code": "validation_failed"}'::jsonb, 'AC-11 · a 251-character topic returns validation_failed');
select is(public.create_channel('a0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001',
  'vis-s3', 'secret', null, null),
  '{"ok": false, "code": "validation_failed"}'::jsonb, 'AC-05 · an unknown visibility returns validation_failed');

-- Q-S3-4: a deleted channel's name stays taken
update public.channel set deleted_at = now() where name = 'design-s3';
select is(public.create_channel('a0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001',
  'design-s3', 'public', null, null),
  '{"ok": false, "code": "channel_name_taken"}'::jsonb, 'AC-35 · a deleted channel''s name stays taken (Q-S3-4)');

-- The 200-channel cap counts live channels (BRD §8, data-model §4.4)
insert into public.channel (workspace_id, name, visibility)
select 'b0000000-0000-4000-8000-000000000001', 'fill-' || g, 'public'
  from generate_series(1, 200 - (select count(*)::int from public.channel
                                   where workspace_id = 'b0000000-0000-4000-8000-000000000001'
                                     and deleted_at is null)) as g;
select is(public.create_channel('a0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001',
  'one-too-many', 'public', null, null),
  '{"ok": false, "code": "limit_reached"}'::jsonb, 'AC-35 · the 201st live channel returns limit_reached');

select * from finish();
rollback;
