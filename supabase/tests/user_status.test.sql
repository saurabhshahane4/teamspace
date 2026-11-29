-- user_status, set_status, clear_status and the status.changed event (docs/data-model.md §4.7f, §5,
-- §6, §7.2; docs/plans/slice-13.md Q-S13-1 to Q-S13-5, Q-S13-19; AC-58, AC-09). Seed: data-model §9.
begin;
create extension if not exists pgtap with schema extensions;
select plan(31);

create temp table t on commit drop as
select 'a0000000-0000-4000-8000-000000000001'::uuid as arjun,
       'a0000000-0000-4000-8000-000000000002'::uuid as priya,
       'a0000000-0000-4000-8000-000000000003'::uuid as meera,
       'a0000000-0000-4000-8000-000000000004'::uuid as vikram,
       'b0000000-0000-4000-8000-000000000001'::uuid as ws;
grant select on t to authenticated, service_role;

create function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relname = 'user_status' and c.relrowsecurity), 1,
  'AC-58 c1 · user_status has row level security on');
select table_privs_are('public', 'user_status', 'authenticated', array['SELECT'], 'AC-58 c1 · authenticated holds SELECT only on user_status');
select table_privs_are('public', 'user_status', 'anon', array[]::text[], 'AC-58 c1 · anon holds nothing on user_status');

-- Writing
set local role service_role;
select is((public.set_status((select priya from t), '🌴', 'On holiday', now() + interval '1 hour') ->> 'ok')::boolean, true,
  'AC-58 c1 · a status with an emoji, text and an end is saved');
select is((select text from public.user_status where user_id = (select priya from t)), 'On holiday', 'AC-58 c1 · the text is stored');
select is((public.set_status((select priya from t), '🏖️', '', null) ->> 'ok')::boolean, true,
  'AC-58 c1 · saving again replaces it; text may be empty and the end null (does not clear)');
select is((select count(*)::int from public.user_status where user_id = (select priya from t)), 1, 'AC-58 c1 · one row per person');
select is(public.set_status((select priya from t), '', 'x', null) ->> 'code', 'validation_failed', 'AC-58 c2 · an empty emoji is refused');
select is(public.set_status((select priya from t), '🌴', repeat('x', 101), null) ->> 'code', 'validation_failed', 'AC-58 c2 · 101 characters of text are refused');
select is((public.set_status((select priya from t), '🌴', repeat('x', 100), null) ->> 'ok')::boolean, true, 'AC-58 c2 · 100 characters are fine');
select is(public.set_status((select priya from t), '🌴', 'x', now() - interval '1 minute') ->> 'code', 'validation_failed', 'AC-58 c2 · an end in the past is refused');
select is(public.set_status((select priya from t), '🌴', 'x', now() + interval '9 days') ->> 'code', 'validation_failed', 'AC-58 c2 · an end more than 8 days away is refused');
select is((public.set_status((select priya from t), '🌴', 'x', now() + interval '7 days 23 hours') ->> 'ok')::boolean, true, 'AC-58 c2 · just under 8 days is fine');
select is(public.set_status((select priya from t), '🌴', 'bell' || chr(7), null) ->> 'code', 'validation_failed', 'AC-58 c2 · control characters in the text are refused');

-- Who sees it
select public.set_status((select priya from t), '🌴', 'On holiday', now() + interval '1 hour');
select public.set_status((select vikram from t), '💻', 'Heads down', null);
reset role;

select pg_temp.act_as((select priya from t));
set local role authenticated;
select is((select count(*)::int from public.user_status), 2, 'AC-58 c3 · a member reads their own status and a colleague''s');
select throws_ok($$ insert into public.user_status (user_id, emoji) values ((select priya from t), 'x') $$, '42501', null,
  'AC-58 c3 · a status can''t be written directly');
reset role;
select pg_temp.act_as((select arjun from t));
set local role authenticated;
select is((select count(*)::int from public.user_status), 2, 'AC-58 c3 · an admin reads both');
reset role;
select pg_temp.act_as((select meera from t));
set local role authenticated;
select is((select array_agg(emoji) from public.user_status), array['🌴'],
  'AC-09 c1 · a guest sees only the status of someone in a shared channel (Priya in #project-x), not Vikram''s');
reset role;

-- Expiry: a row past its end is hidden from everyone, its owner included, and nothing deletes it
update public.user_status set clear_at = now() - interval '1 minute' where user_id = (select priya from t);
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is((select count(*)::int from public.user_status where user_id = (select priya from t)), 0,
  'AC-58 c4 · an expired status is hidden, even from its owner');
select is((select count(*)::int from public.user_status), 1, 'AC-58 c4 · the one that does not clear still shows');
reset role;
select is((select count(*)::int from public.user_status where user_id = (select priya from t)), 1,
  'AC-58 c4 · the row stays (no job deletes it); the next set_status replaces it');

-- Clearing
set local role service_role;
select is((public.clear_status((select vikram from t)) ->> 'ok')::boolean, true, 'AC-58 c5 · clearing works');
select is((public.clear_status((select vikram from t)) ->> 'ok')::boolean, true, 'AC-58 c5 · and is idempotent');
select is((select count(*)::int from public.user_status where user_id = (select vikram from t)), 0, 'AC-58 c5 · the row is gone');
reset role;

-- Event: ids only, on every workspace topic of the person
delete from realtime.messages where event = 'status.changed';
set local role service_role;
select public.set_status((select priya from t), '☕', 'Coffee', null);
reset role;
select is((select payload - 'id' from realtime.messages where event = 'status.changed' and topic = 'workspace:' || (select ws from t) limit 1),
  jsonb_build_object('type', 'status.changed', 'userId', (select priya from t), 'v', 1),
  'AC-58 c6 · status.changed carries the user id and nothing else');
select is((select count(*)::int from realtime.messages where event = 'status.changed' and payload::text like '%Coffee%'), 0,
  'AC-58 c6 · never the text or the emoji');
set local role service_role;
select public.clear_status((select priya from t));
reset role;
select is((select count(*)::int from realtime.messages where event = 'status.changed' and topic = 'workspace:' || (select ws from t)), 2,
  'AC-58 c6 · clearing sends it again');

select function_privs_are('public', 'set_status', array['uuid', 'text', 'text', 'timestamptz'], 'authenticated', array[]::text[],
  'AC-58 c3 · authenticated cannot execute set_status');
select function_privs_are('public', 'set_status', array['uuid', 'text', 'text', 'timestamptz'], 'service_role', array['EXECUTE'],
  'AC-58 c3 · service_role can');

select * from finish();
rollback;
