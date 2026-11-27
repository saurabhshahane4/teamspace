-- mark_read (docs/data-model.md §5; ADR-0008; AC-27) and read_state.updated (§7.2).
-- Uses its own private channel so seed read state doesn't matter (docs/plans/slice-6.md §2).
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

select has_function('public', 'mark_read', array['uuid', 'uuid', 'bigint'], 'mark_read(actor, channel, seq) exists');
select has_trigger('public', 'channel_member', 'read_state_updated_broadcast',
  'channel_member has the read_state.updated trigger');

-- Priya creates a private channel and adds Vikram; Vikram posts three messages (seq 1–3).
create temp table t on commit drop as
select (public.create_channel('a0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001',
          's6-read-' || substr(md5(random()::text), 1, 6), 'private') -> 'channel' ->> 'id')::uuid as ch;
select public.add_channel_member('a0000000-0000-4000-8000-000000000002', (select ch from t),
  'a0000000-0000-4000-8000-000000000004');
select public.post_message('a0000000-0000-4000-8000-000000000004', (select ch from t), null, 'one', gen_random_uuid());
select public.post_message('a0000000-0000-4000-8000-000000000004', (select ch from t), null, 'two', gen_random_uuid());
select public.post_message('a0000000-0000-4000-8000-000000000004', (select ch from t), null, 'three', gen_random_uuid());

create function pg_temp.last_read(uid uuid) returns bigint language sql as $$
  select last_read_seq from public.channel_member where channel_id = (select ch from t) and user_id = uid;
$$;
create function pg_temp.read_events() returns setof jsonb language sql as $$
  select m.payload from realtime.messages m
   where m.topic = 'user:a0000000-0000-4000-8000-000000000002' and m.event = 'read_state.updated'
     and m.payload ->> 'channelId' = (select ch from t)::text;
$$;

select is(public.mark_read('a0000000-0000-4000-8000-000000000002', (select ch from t), 2),
  '{"ok": true, "lastReadSeq": 2}'::jsonb, 'AC-27 · mark_read returns ok with the new lastReadSeq');
select is(pg_temp.last_read('a0000000-0000-4000-8000-000000000002'), 2::bigint,
  'AC-27 · mark_read moves last_read_seq forward');

select is((select count(*)::int from pg_temp.read_events()), 1,
  'AC-27 · mark_read sends one read_state.updated to user:{id}');
select is((select p - 'type' - 'id' from pg_temp.read_events() p),
  jsonb_build_object('channelId', (select ch from t), 'lastReadSeq', 2, 'v', 1),
  'AC-27 · read_state.updated carries channelId and lastReadSeq only');

select is(public.mark_read('a0000000-0000-4000-8000-000000000002', (select ch from t), 1),
  '{"ok": true, "lastReadSeq": 2}'::jsonb, 'AC-27 · mark_read with a lower seq returns the current value');
select is(pg_temp.last_read('a0000000-0000-4000-8000-000000000002'), 2::bigint,
  'AC-27 · mark_read with a lower seq leaves last_read_seq unchanged');
select is((select count(*)::int from pg_temp.read_events()), 1,
  'AC-27 · a mark_read that doesn''t move the value sends nothing');

select public.mark_read('a0000000-0000-4000-8000-000000000002', (select ch from t), 99);
select is(pg_temp.last_read('a0000000-0000-4000-8000-000000000002'), 3::bigint,
  'AC-27 · mark_read past the channel''s last_seq stops at last_seq (Q-S6-3)');

-- Arjun (admin, not a member) and Meera (guest, can't see it)
select is(public.mark_read('a0000000-0000-4000-8000-000000000001', (select ch from t), 3) ->> 'code', 'not_a_member',
  'AC-27 · a workspace admin who isn''t a member gets not_a_member');
select is(public.mark_read('a0000000-0000-4000-8000-000000000003', (select ch from t), 3) ->> 'code', 'channel_not_found',
  'AC-27 · a caller who can''t see the channel gets channel_not_found');
select is(public.mark_read('a0000000-0000-4000-8000-000000000002', gen_random_uuid(), 3) ->> 'code', 'channel_not_found',
  'AC-27 · an unknown channel gets channel_not_found');
select is(public.mark_read('a0000000-0000-4000-8000-000000000002', (select ch from t), -1) ->> 'code', 'validation_failed',
  'AC-27 · a negative seq gets validation_failed');

select * from finish();
rollback;
