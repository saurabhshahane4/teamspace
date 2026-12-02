-- Slice 19 · scheduled messages and reminders (docs/data-model.md §4.7o, §4.7p, §5, §6, §7.2;
-- docs/plans/slice-19.md §3.4; ADR-0025; AC-93, AC-94, AC-14, AC-37, AC-45, AC-71). The timer is
-- called directly (`run_timers()`), so nothing waits for pg_cron. Seed: data-model §9.
begin;
create extension if not exists pgtap with schema extensions;
select plan(93);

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

-- Makes a waiting row due without waiting (tests only).
create function pg_temp.due(p_id uuid) returns void language sql as $$
  update public.scheduled_message set send_at = now() - interval '1 second' where id = p_id;
$$;
create function pg_temp.due_reminder(p_id uuid) returns void language sql as $$
  update public.reminder set remind_at = now() - interval '1 second' where id = p_id;
$$;
create function pg_temp.sched(p_actor uuid, p_channel uuid, p_body text, p_parent uuid default null)
returns uuid language sql as $$
  select (public.schedule_message(p_actor, p_channel, p_parent, p_body, now() + interval '1 hour', gen_random_uuid())
          -> 'scheduled' ->> 'id')::uuid;
$$;
create function pg_temp.cron_jobs(p_name text) returns integer language plpgsql as $$
declare n integer;
begin
  if to_regclass('cron.job') is null then return -1; end if;
  execute 'select count(*)::int from cron.job where jobname = $1' into n using p_name;
  return n;
end $$;

-- ── Tables, RLS and grants ─────────────────────────────────────────────────────────────────────
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relname in ('scheduled_message', 'reminder') and c.relrowsecurity), 2,
  'AC-93 c1 · scheduled_message and reminder have row level security on');
select table_privs_are('public', x, 'authenticated', array['SELECT'], format('AC-93 c1 · authenticated holds SELECT only on %s', x))
  from unnest(array['scheduled_message', 'reminder']) as x;
select table_privs_are('public', x, 'anon', array[]::text[], format('AC-93 c1 · anon holds nothing on %s', x))
  from unnest(array['scheduled_message', 'reminder']) as x;
select function_privs_are('public', f.name, f.args, r.rolname, array[]::text[],
  format('AC-93 c1 · %s cannot execute %s', r.rolname, f.name))
  from (values
    ('run_timers', array['integer']),
    ('schedule_message', array['uuid', 'uuid', 'uuid', 'text', 'timestamp with time zone', 'uuid']),
    ('update_scheduled_message', array['uuid', 'uuid', 'text', 'timestamp with time zone']),
    ('send_scheduled_now', array['uuid', 'uuid']),
    ('delete_scheduled_message', array['uuid', 'uuid']),
    ('set_reminder', array['uuid', 'uuid', 'timestamp with time zone']),
    ('cancel_reminder', array['uuid', 'uuid']),
    ('mark_reminders_read', array['uuid', 'uuid[]'])
  ) as f(name, args)
  cross join (values ('anon'), ('authenticated')) as r(rolname);
select function_privs_are('public', 'reminder_feed', array['uuid', 'timestamp with time zone', 'uuid', 'integer'],
  'authenticated', array['EXECUTE'], 'AC-94 c1 · authenticated reads reminder_feed (security invoker)');
select function_privs_are('public', 'reminder_feed', array['uuid', 'timestamp with time zone', 'uuid', 'integer'],
  'anon', array[]::text[], 'AC-94 c1 · anon cannot read reminder_feed');
select is(pg_temp.cron_jobs('teamspace-run-timers'), 1, 'ADR-0025 · pg_cron runs public.run_timers() every minute');

-- ── AC-93 · scheduling, as the service role (the route's client) ───────────────────────────────
set local role service_role;
create temp table req on commit drop as select gen_random_uuid() as id;
grant select on req to service_role, authenticated;
select is((public.schedule_message((select priya from t), (select general from t), null, 'later hello', now() + interval '1 hour', (select id from req)) ->> 'created')::boolean, true,
  'AC-93 c1 · a member schedules a message in her channel');
select is((public.schedule_message((select priya from t), (select general from t), null, 'later hello', now() + interval '1 hour', (select id from req)) ->> 'created')::boolean, false,
  'AC-93 c1 · the same request again makes nothing new');
select is(public.schedule_message((select priya from t), (select finance from t), null, 'x', now() + interval '1 hour', gen_random_uuid()) ->> 'code', 'not_a_member',
  'AC-14 c2 · scheduling in private #finance she isn''t in: not_a_member');
select is(public.schedule_message((select meera from t), (select general from t), null, 'x', now() + interval '1 hour', gen_random_uuid()) ->> 'code', 'channel_not_found',
  'AC-37 c1 · a guest outside #general learns nothing');
select is(public.schedule_message((select priya from t), (select general from t), null, '   ', now() + interval '1 hour', gen_random_uuid()) ->> 'code', 'validation_failed',
  'AC-93 c1 · an empty message is refused');
select is(public.schedule_message((select priya from t), (select general from t), null, repeat('a', 4001), now() + interval '1 hour', gen_random_uuid()) ->> 'code', 'message_too_long',
  'AC-41 c1 · over 4,000 characters is refused');
select is(public.schedule_message((select priya from t), (select general from t), null, 'x', now() - interval '1 minute', gen_random_uuid()) ->> 'code', 'validation_failed',
  'AC-93 c1 · a time in the past is refused');
select is(public.schedule_message((select priya from t), (select general from t), null, 'x', now() + interval '121 days', gen_random_uuid()) ->> 'code', 'validation_failed',
  'AC-93 c1 · more than 120 days ahead is refused');
select is((public.schedule_message((select priya from t), (select general from t), null, 'x', now() + interval '119 days', gen_random_uuid()) ->> 'ok')::boolean, true,
  'AC-93 c1 · 119 days ahead is fine');
select is(public.schedule_message((select priya from t), (select general from t), gen_random_uuid(), 'x', now() + interval '1 hour', gen_random_uuid()) ->> 'code', 'invalid_parent',
  'AC-20 c1 · a reply to an unknown parent is refused');
reset role;

-- At most 100 waiting per person.
insert into public.scheduled_message (author_id, workspace_id, channel_id, body, request_id, send_at)
select (select vikram from t), (select ws from t), (select general from t), 'filler', gen_random_uuid(), now() + interval '2 days'
  from generate_series(1, 100);
set local role service_role;
select is(public.schedule_message((select vikram from t), (select general from t), null, 'one more', now() + interval '1 hour', gen_random_uuid()) ->> 'code', 'limit_reached',
  'AC-93 c1 · the 101st waiting message is refused');
reset role;
delete from public.scheduled_message where body = 'filler';

-- Private to the author.
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is((select count(*)::int from public.scheduled_message), 2, 'AC-93 c2 · Priya reads her own scheduled messages');
select throws_ok($$ insert into public.scheduled_message (author_id, workspace_id, channel_id, body, request_id, send_at)
                    values ((select priya from t), (select ws from t), (select general from t), 'x', gen_random_uuid(), now()) $$,
  '42501', null, 'AC-93 c2 · nobody writes scheduled_message directly');
reset role;
select pg_temp.act_as((select vikram from t));
set local role authenticated;
select is((select count(*)::int from public.scheduled_message), 0, 'AC-93 c2 · Vikram, in the same channel, sees none of Priya''s');
reset role;
select pg_temp.act_as((select arjun from t));
set local role authenticated;
select is((select count(*)::int from public.scheduled_message), 0, 'AC-93 c2 · nor does an admin');
reset role;
set local role anon;
select throws_ok($$ select count(*) from public.scheduled_message $$, '42501', null, 'AC-93 c2 · anon reads nothing');
reset role;

-- ── AC-93 · the timer posts as the author, once ────────────────────────────────────────────────
create temp table s on commit drop as
select (select id from public.scheduled_message where request_id = (select id from req)) as hello;
grant select on s to service_role, authenticated;
select pg_temp.due((select hello from s));
delete from realtime.messages where event in ('message.created', 'timers.changed');
set local role service_role;
select lives_ok($$ select public.run_timers() $$, 'AC-93 c3 · the timer runs');
reset role;
select is((select count(*)::int from public.message where channel_id = (select general from t) and body = 'later hello'), 1,
  'AC-93 c3 · the message is posted in #general');
select is((select author_id from public.message where body = 'later hello'), (select priya from t), 'AC-93 c3 · as its author');
select is((select status || ':' || (message_id = (select id from public.message where body = 'later hello'))::text
             from public.scheduled_message where id = (select hello from s)), 'sent:true',
  'AC-93 c3 · the row is marked sent with the message''s id');
select is((select count(*)::int from realtime.messages where event = 'message.created' and topic = 'channel:' || (select general from t)), 1,
  'AC-16 c1 · the post sends the usual message.created event');
select ok((select bool_and(not (payload ? 'body') and payload ? 'timerId')
             from realtime.messages where event = 'timers.changed'),
  'AC-93 c3 · timers.changed carries ids only, the row''s as timerId');
set local role service_role;
select public.run_timers();
reset role;
select is((select count(*)::int from public.message where body = 'later hello'), 1, 'AC-93 c3 · a second run posts nothing again');

-- A retried post: the post already exists under the row's client_msg_id, so the timer adopts it.
create temp table dup on commit drop as
select (public.post_message((select priya from t), (select general from t), null, 'posted once', gen_random_uuid()) -> 'message') as m;
insert into public.scheduled_message (author_id, workspace_id, channel_id, body, request_id, client_msg_id, send_at)
values ((select priya from t), (select ws from t), (select general from t), 'posted once', gen_random_uuid(),
        ((select m from dup) ->> 'clientMsgId')::uuid, now() - interval '1 second');
set local role service_role;
select public.run_timers();
reset role;
select is((select count(*)::int from public.message where body = 'posted once'), 1, 'AC-31 c1 · the same client_msg_id never posts twice');
select is((select status from public.scheduled_message where body = 'posted once'), 'sent', 'AC-31 c1 · and the row is marked sent');

-- ── AC-93 · the checks are made again at send time ─────────────────────────────────────────────
-- Removed: Vikram is added to Priya's private room, schedules, and is taken out.
create temp table room on commit drop as
select (public.create_channel((select priya from t), (select ws from t), 'timer-room', 'private', null) -> 'channel' ->> 'id')::uuid as id;
grant select on room to service_role, authenticated;
select public.add_channel_member((select priya from t), (select id from room), (select vikram from t));
create temp table s2 on commit drop as
select pg_temp.sched((select vikram from t), (select id from room), 'removed later') as removed,
       pg_temp.sched((select meera from t), (select project_x from t), 'guest later') as guest,
       pg_temp.sched((select priya from t), (select project_x from t), 'left later') as left_,
       pg_temp.sched((select vikram from t), (select general from t), 'deactivated later') as deact;
grant select on s2 to service_role, authenticated;
select ok((select removed is not null and guest is not null and left_ is not null and deact is not null from s2),
  'AC-93 c4 · each was schedulable while its author could post');
delete from public.channel_member where channel_id = (select id from room) and user_id = (select vikram from t);
select public.leave_channel((select priya from t), (select project_x from t));
-- A row that skipped schedule_message: Meera (guest) in #general, which she was never in.
insert into public.scheduled_message (author_id, workspace_id, channel_id, body, request_id, send_at)
values ((select meera from t), (select ws from t), (select general from t), 'guest outside', gen_random_uuid(), now() - interval '1 second');
select pg_temp.due(x) from unnest(array[(select removed from s2), (select guest from s2), (select left_ from s2)]) as x;
set local role service_role;
select public.run_timers();
reset role;
-- Deactivated (AC-71): Vikram is still in #general until the admin turns his access off.
select public.set_member_status((select arjun from t), (select ws from t), (select vikram from t), false, 's19');
select pg_temp.due((select deact from s2));
set local role service_role;
select public.run_timers();
reset role;
select is((select status || ':' || failure_code from public.scheduled_message where id = (select removed from s2)), 'failed:not_a_member',
  'AC-93 c4 · removed from a private channel: not posted, marked failed');
select is((select count(*)::int from public.message where body = 'removed later'), 0, 'AC-93 c4 · nothing posted for the removed author');
select is((select status || ':' || failure_code from public.scheduled_message where id = (select left_ from s2)), 'failed:not_a_member',
  'AC-93 c4 · left the channel: not posted, marked failed');
select is((select status || ':' || failure_code from public.scheduled_message where id = (select deact from s2)), 'failed:channel_not_found',
  'AC-71 c9 · deactivated: not posted, marked failed');
select is((select count(*)::int from public.message where body = 'deactivated later'), 0, 'AC-71 c9 · nothing posted for a deactivated author');
select is((select status from public.scheduled_message where id = (select guest from s2)), 'sent',
  'AC-14 c4 · an invited guest''s message in her channel is posted');
select is((select status || ':' || failure_code from public.scheduled_message where body = 'guest outside'), 'failed:channel_not_found',
  'AC-37 c1 · a guest''s message for a channel she isn''t in is never posted');
select is((select count(*)::int from public.message where body = 'guest outside'), 0, 'AC-37 c1 · and nothing appears there');
select public.set_member_status((select arjun from t), (select ws from t), (select vikram from t), true, 's19b');

-- Failed rows stay visible to their author with the reason.
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is((select failure_code from public.scheduled_message where id = (select left_ from s2)), 'not_a_member',
  'AC-93 c4 · Priya still sees why it wasn''t sent');
reset role;

-- ── AC-93 · edit, send now, reschedule, delete ─────────────────────────────────────────────────
create temp table s3 on commit drop as
select pg_temp.sched((select priya from t), (select general from t), 'draft one') as a,
       pg_temp.sched((select priya from t), (select general from t), 'draft two') as b;
grant select on s3 to service_role, authenticated;
set local role service_role;
select is(public.update_scheduled_message((select vikram from t), (select a from s3), 'hijack', null) ->> 'code', 'scheduled_not_found',
  'AC-93 c5 · someone else can''t edit it, and learns nothing');
select is(public.update_scheduled_message((select priya from t), (select a from s3), 'draft one edited', null) -> 'scheduled' ->> 'body', 'draft one edited',
  'AC-93 c5 · the author edits the text');
select ok((public.update_scheduled_message((select priya from t), (select a from s3), null, now() + interval '3 days') -> 'scheduled' ->> 'sendAt')::timestamptz > now() + interval '2 days',
  'AC-93 c5 · and reschedules it');
select is(public.update_scheduled_message((select priya from t), (select a from s3), null, now() + interval '200 days') ->> 'code', 'validation_failed',
  'AC-93 c5 · not beyond 120 days');
select is(public.send_scheduled_now((select vikram from t), (select a from s3)) ->> 'code', 'scheduled_not_found', 'AC-93 c5 · someone else can''t send it');
select is((public.send_scheduled_now((select priya from t), (select a from s3)) ->> 'created')::boolean, true, 'AC-93 c5 · Send now posts it');
select is((public.send_scheduled_now((select priya from t), (select a from s3)) ->> 'created')::boolean, false, 'AC-93 c5 · Send now again posts nothing new');
select is(public.update_scheduled_message((select priya from t), (select a from s3), 'too late', null) ->> 'code', 'scheduled_not_pending',
  'AC-93 c5 · a sent message can''t be edited');
select is(public.send_scheduled_now((select priya from t), (select left_ from s2)) ->> 'code', 'scheduled_not_pending',
  'AC-93 c5 · a message that wasn''t sent can''t be sent again; only deleted');
select is(public.delete_scheduled_message((select vikram from t), (select b from s3)) ->> 'code', 'scheduled_not_found', 'AC-93 c5 · someone else can''t delete it');
select is((public.delete_scheduled_message((select priya from t), (select b from s3)) ->> 'ok')::boolean, true, 'AC-93 c5 · the author deletes it');
select is((public.delete_scheduled_message((select priya from t), (select left_ from s2)) ->> 'ok')::boolean, true, 'AC-93 c5 · and a failed one');
select is(public.delete_scheduled_message((select priya from t), (select a from s3)) ->> 'code', 'scheduled_not_pending', 'AC-93 c5 · a sent one isn''t deletable here');
reset role;
select is((select count(*)::int from public.message where body = 'draft one edited'), 1, 'AC-93 c5 · posted once, with the edited text');

-- ── AC-94 · reminders ──────────────────────────────────────────────────────────────────────────
create temp table m on commit drop as
select (select id from public.message where channel_id = (select general from t) and seq = 1) as gen,
       (public.post_message((select vikram from t), (select finance from t), null, 'finance secret', gen_random_uuid()) -> 'message' ->> 'id')::uuid as fin,
       (public.post_message((select meera from t), (select project_x from t), null, 'px note', gen_random_uuid()) -> 'message' ->> 'id')::uuid as px,
       (public.post_message((select vikram from t), (select general from t), null, 'to be deleted', gen_random_uuid()) -> 'message' ->> 'id')::uuid as gone;
grant select on m to service_role, authenticated;
-- Priya rejoins #project-x for the access-lost case below.
insert into public.channel_member (channel_id, user_id, workspace_id)
select (select project_x from t), (select priya from t), (select ws from t)
 where not exists (select 1 from public.channel_member where channel_id = (select project_x from t) and user_id = (select priya from t));

set local role service_role;
select is((public.set_reminder((select priya from t), (select gen from m), now() + interval '20 minutes') ->> 'created')::boolean, true,
  'AC-94 c1 · Priya sets a reminder on a #general message');
select is((public.set_reminder((select priya from t), (select gen from m), now() + interval '1 hour') ->> 'created')::boolean, false,
  'AC-94 c1 · setting it again moves the same reminder');
select is(public.set_reminder((select priya from t), (select fin from m), now() + interval '1 hour') ->> 'code', 'message_not_found',
  'AC-37 c1 · not on a message she can''t read');
select is(public.set_reminder((select meera from t), (select gen from m), now() + interval '1 hour') ->> 'code', 'message_not_found',
  'AC-37 c1 · nor can a guest outside #general');
select is(public.set_reminder((select priya from t), (select gen from m), now() - interval '1 hour') ->> 'code', 'validation_failed',
  'AC-94 c1 · not in the past');
select is((public.set_reminder((select priya from t), (select px from m), now() + interval '1 hour') ->> 'ok')::boolean, true,
  'AC-94 c1 · on a #project-x message too');
select is((public.set_reminder((select priya from t), (select gone from m), now() + interval '1 hour') ->> 'ok')::boolean, true,
  'AC-94 c1 · and on one that will be deleted');
reset role;

select pg_temp.act_as((select vikram from t));
set local role authenticated;
select is((select count(*)::int from public.reminder), 0, 'AC-94 c2 · reminders are private: Vikram sees none of Priya''s');
reset role;
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is((select count(*)::int from public.reminder), 3, 'AC-94 c2 · Priya sees her three');
reset role;

-- Fire: one stays, one loses access (she leaves #project-x), one's message is deleted.
select public.leave_channel((select priya from t), (select project_x from t));
select public.delete_message((select vikram from t), (select gone from m));
select pg_temp.due_reminder(id) from public.reminder where user_id = (select priya from t);
delete from realtime.messages where event = 'reminder.fired';
set local role service_role;
select public.run_timers();
reset role;
select is((select status from public.reminder where user_id = (select priya from t) and message_id = (select gen from m)), 'fired',
  'AC-94 c3 · the reminder fires at its time');
select is((select count(*)::int from public.reminder where user_id = (select priya from t) and message_id in ((select px from m), (select gone from m))), 0,
  'AC-94 c4 · a reminder on a message she can no longer read, or that was deleted, is dropped');
select is((select count(*)::int from realtime.messages where event = 'reminder.fired' and topic = 'user:' || (select priya from t)), 1,
  'AC-94 c3 · one reminder.fired event, to her own topic only');
select is((select count(*)::int from realtime.messages where event = 'reminder.fired' and (payload ? 'body' or payload::text like '%General%')), 0,
  'AC-94 c3 · the event carries ids only');

select pg_temp.act_as((select priya from t));
set local role authenticated;
select is((select count(*)::int from public.reminder_feed((select ws from t)) where unread and message_id = (select gen from m)), 1,
  'AC-94 c3 · the Reminder item is in her Activity, unread');
select is(public.reminder_unread_count((select ws from t)), 1, 'AC-94 c3 · and counted');
reset role;
select pg_temp.act_as((select vikram from t));
set local role authenticated;
select is((select count(*)::int from public.reminder_feed((select ws from t))), 0, 'AC-94 c3 · nobody else gets it');
reset role;

set local role service_role;
select is((public.mark_reminders_read((select priya from t), array(select id from public.reminder where user_id = (select priya from t))) ->> 'changed')::int, 1,
  'AC-94 c3 · opening it marks it read');
reset role;
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is(public.reminder_unread_count((select ws from t)), 0, 'AC-94 c3 · and the count drops');
reset role;

-- Cancel
set local role service_role;
select public.set_reminder((select priya from t), (select gen from m), now() + interval '1 day');
select is((public.cancel_reminder((select vikram from t), (select id from public.reminder where status = 'pending' and user_id = (select priya from t))) ->> 'changed')::boolean, false,
  'AC-94 c5 · someone else can''t cancel it');
select is((public.cancel_reminder((select priya from t), (select id from public.reminder where status = 'pending' and user_id = (select priya from t))) ->> 'changed')::boolean, true,
  'AC-94 c5 · she cancels it');
reset role;

select * from finish();
rollback;
