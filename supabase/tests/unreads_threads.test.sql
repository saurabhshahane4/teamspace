-- unread_conversations, mark_conversations_read, mark_unread (and read_state.updated `back`),
-- followed_threads and thread_unread_count (docs/data-model.md §5, §7.2; docs/plans/slice-18.md
-- §3.4; AC-86, AC-87, AC-88, AC-89, AC-53, AC-21, AC-37, AC-45). The three reads are `security
-- invoker`, so their matrix is the policies'; each role's rows are asserted here. Seed: data-model §9.
begin;
create extension if not exists pgtap with schema extensions;
select plan(50);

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
create function pg_temp.post(p_actor uuid, p_channel uuid, p_parent uuid, p_body text) returns uuid language sql as $$
  select ((public.post_message(p_actor, p_channel, p_parent, p_body, gen_random_uuid())) -> 'message' ->> 'id')::uuid;
$$;
create function pg_temp.seq_of(p_message uuid) returns bigint language sql as $$
  select seq from public.message where id = p_message;
$$;
grant execute on function pg_temp.seq_of(uuid) to authenticated, service_role;

-- Everyone starts with nothing unread, whatever the seed left.
update public.channel_member cm set last_read_seq = c.last_seq from public.channel c where c.id = cm.channel_id;

set local role service_role;
create temp table dm on commit drop as
select (public.start_dm((select priya from t), (select ws from t), array[(select vikram from t)]) -> 'channel' ->> 'id')::uuid as id;
create temp table m on commit drop as
select pg_temp.post((select vikram from t), (select general from t), null, 'general one') as g1,
       pg_temp.post((select vikram from t), (select general from t), null, 'general two') as g2,
       pg_temp.post((select priya from t), (select project_x from t), null, 'project one') as p1,
       pg_temp.post((select vikram from t), (select finance from t), null, 'finance one') as f1;
create temp table d on commit drop as
select pg_temp.post((select vikram from t), (select id from dm), null, 'direct one') as d1;
grant select on dm, m, d to authenticated, service_role;
reset role;
update public.message set created_at = now() - interval '10 minutes' where id = (select g1 from m);
update public.message set created_at = now() - interval '5 minutes' where id = (select g2 from m);
update public.message set created_at = now() - interval '1 minute' where id = (select d1 from d);

create function pg_temp.unread_ids() returns uuid[] language sql as $$
  select coalesce(array_agg(u.channel_id order by u.latest_at desc, u.channel_id), '{}'::uuid[])
    from public.unread_conversations((select ws from t)) u;
$$;
grant execute on function pg_temp.unread_ids() to authenticated;

-- ── AC-86: who sees which conversation ──────────────────────────────────────────────────────
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is(pg_temp.unread_ids(), array[(select id from dm), (select general from t)],
  'AC-86 c1 · a member sees each conversation with others'' unread messages, most recently active first');
select is((select unread_count from public.unread_conversations((select ws from t)) where channel_id = (select general from t)), 2,
  'AC-86 c1 · with its unread count, as the sidebar counts it');
select is((select name from public.unread_conversations((select ws from t)) where channel_id = (select id from dm)), null,
  'AC-86 c1 · a direct message carries no channel name (the page titles it by its people)');
select ok((select finance from t) <> all (pg_temp.unread_ids()),
  'AC-07 c1 · a private channel she isn''t in never appears');
select ok((select project_x from t) <> all (pg_temp.unread_ids()),
  'AC-86 c1 · her own messages don''t make a conversation unread');
reset role;

select pg_temp.act_as((select arjun from t));
set local role authenticated;
select is(pg_temp.unread_ids(), array[(select general from t)],
  'AC-86 c2 · an admin sees only conversations he is in: no #finance, no one else''s direct message');
reset role;

select pg_temp.act_as((select meera from t));
set local role authenticated;
select is(pg_temp.unread_ids(), array[(select project_x from t)], 'AC-86 c2 · an invited guest sees only her channel');
reset role;

select pg_temp.act_as((select vikram from t));
set local role authenticated;
select is(pg_temp.unread_ids(), '{}'::uuid[], 'AC-86 c2 · someone who wrote everything has nothing unread');
reset role;

set local role anon;
select throws_ok($$ select * from public.unread_conversations((select ws from t)) $$, '42501', null,
  'AC-86 c2 · anonymous can''t call unread_conversations');
select throws_ok($$ select * from public.followed_threads((select ws from t)) $$, '42501', null,
  'AC-87 c5 · anonymous can''t call followed_threads');
reset role;

-- ── AC-86 · muted conversations (AC-53) ─────────────────────────────────────────────────────
set local role service_role;
select public.set_channel_mute((select priya from t), (select general from t), true);
reset role;
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is(pg_temp.unread_ids(), array[(select id from dm)], 'AC-53 c7 · a muted channel is left out of Unreads');
reset role;
set local role service_role;
create temp table g3 on commit drop as
select pg_temp.post((select vikram from t), (select general from t), null, 'ping <@' || (select priya from t) || '>') as id;
grant select on g3 to authenticated, service_role;
reset role;
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is(pg_temp.unread_ids(), array[(select general from t), (select id from dm)],
  'AC-53 c7 · unless it has an unread mention of her');
select is((select muted from public.unread_conversations((select ws from t)) where channel_id = (select general from t)), true,
  'AC-53 c7 · and it says it is muted');
reset role;

-- ── AC-86 · Mark as read, one and all ───────────────────────────────────────────────────────
set local role service_role;
select is(public.mark_conversations_read((select priya from t), (select ws from t),
            array[(select general from t), (select finance from t)], array[pg_temp.seq_of((select id from g3)), 999]),
  '{"ok": true, "marked": 1}'::jsonb, 'AC-86 c3 · Mark as read moves her read position; a channel she isn''t in is ignored');
reset role;
select is((select last_read_seq from public.channel_member where channel_id = (select general from t) and user_id = (select priya from t)),
  pg_temp.seq_of((select id from g3)), 'AC-86 c3 · up to the newest message she was shown');
select ok((select seen_at is not null from public.message_mention where message_id = (select id from g3) and user_id = (select priya from t)),
  'AC-86 c3 · and the mention in it is seen, so the badge clears too (AC-23)');
select is((select count(*)::int from public.channel_member where channel_id = (select finance from t) and user_id = (select priya from t)), 0,
  'AC-37 c1 · nothing is written for #finance');
set local role service_role;
select is(public.mark_conversations_read((select priya from t), (select ws from t), array[(select id from dm)], array[999]),
  '{"ok": true, "marked": 1}'::jsonb, 'AC-86 c4 · Mark all as read: a seq past the end stops at the conversation''s last message');
select is(public.mark_conversations_read((select priya from t), (select ws from t), array[(select id from dm)], array[1]),
  '{"ok": true, "marked": 0}'::jsonb, 'AC-86 c4 · and never moves a read position back');
select is(public.mark_conversations_read(gen_random_uuid(), (select ws from t), array[(select general from t)], array[1]) ->> 'code',
  'workspace_not_found', 'AC-86 c4 · someone outside the workspace gets workspace_not_found');
select is(public.mark_conversations_read((select priya from t), (select ws from t), array[(select general from t)], array[1, 2]::bigint[]) ->> 'code',
  'validation_failed', 'AC-86 c4 · the lists must match');
select is(public.mark_conversations_read((select priya from t), (select ws from t), array[(select general from t)], array[-1]::bigint[]) ->> 'code',
  'validation_failed', 'AC-86 c4 · a seq is never negative');
reset role;
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is(pg_temp.unread_ids(), '{}'::uuid[], 'AC-86 c4 · then nothing is unread');
reset role;
select ok((select count(*) from realtime.messages where event = 'read_state.updated' and topic = 'user:' || (select priya from t)) >= 2,
  'AC-86 c5 · each conversation marked read sends read_state.updated to her own topic (every tab)');

-- Lost access: a guest who left drops the conversation at once (AC-21)
set local role service_role;
select public.leave_channel((select meera from t), (select project_x from t));
reset role;
select pg_temp.act_as((select meera from t));
set local role authenticated;
select is(pg_temp.unread_ids(), '{}'::uuid[], 'AC-21 c3 · a guest who left #project-x no longer sees it in Unreads');
reset role;

-- ── AC-88 · Mark unread ─────────────────────────────────────────────────────────────────────
set local role service_role;
select public.set_channel_mute((select priya from t), (select general from t), false);
select is(public.mark_unread((select priya from t), (select g1 from m)),
  jsonb_build_object('ok', true, 'channelId', (select general from t), 'lastReadSeq', pg_temp.seq_of((select g1 from m)) - 1),
  'AC-88 c1 · Mark unread moves her read position to just before the message');
reset role;
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is((select unread_count from public.unread_conversations((select ws from t)) where channel_id = (select general from t)), 3,
  'AC-88 c1 · the conversation counts unread from there (AC-26)');
select is((select unread_count from public.sidebar_state((select ws from t)) where id = (select general from t)), 3,
  'AC-88 c1 · and so does the sidebar''s own read');
reset role;
select is((select payload - 'id' from realtime.messages
            where event = 'read_state.updated' and topic = 'user:' || (select priya from t) and payload ? 'back'),
  jsonb_build_object('type', 'read_state.updated', 'channelId', (select general from t),
                     'lastReadSeq', pg_temp.seq_of((select g1 from m)) - 1, 'back', true, 'v', 1),
  'AC-88 c2 · read_state.updated says the position moved back, with ids and numbers only');
select is((select count(*)::int from realtime.messages
            where event = 'read_state.updated' and topic = 'user:' || (select priya from t) and not payload ? 'back'
              and payload ->> 'channelId' = (select id from dm)::text), 1,
  'AC-88 c2 · a forward move keeps the old payload (no back key)');

set local role service_role;
create temp table rp on commit drop as
select pg_temp.post((select vikram from t), (select general from t), (select g1 from m), 'a reply') as id;
grant select on rp to authenticated, service_role;
create temp table pub on commit drop as
select (public.create_channel((select vikram from t), (select ws from t), 'open-room-18b', 'public', null) -> 'channel' ->> 'id')::uuid as id;
grant select on pub to authenticated, service_role;
select is(public.mark_unread((select priya from t), (select id from rp)) ->> 'code', 'validation_failed',
  'AC-88 c3 · a reply can''t be marked unread (the conversation counts top-level messages)');
select is(public.mark_unread((select priya from t), (select f1 from m)) ->> 'code', 'message_not_found',
  'AC-37 c1 · a message in a private channel she isn''t in is not found');
select is(public.mark_unread((select arjun from t), (select d1 from d)) ->> 'code', 'message_not_found',
  'AC-45 c1 · an admin outside a direct message gets not found');
select is(public.mark_unread((select priya from t), gen_random_uuid()) ->> 'code', 'message_not_found', 'AC-88 c3 · an unknown id');
create temp table op on commit drop as
select pg_temp.post((select vikram from t), (select id from pub), null, 'open post') as id;
grant select on op to authenticated, service_role;
select is(public.mark_unread((select priya from t), (select id from op)) ->> 'code', 'not_a_member',
  'AC-88 c3 · someone reading a public channel without joining it has no read position to move');
reset role;

-- ── AC-87 · followed threads ────────────────────────────────────────────────────────────────
set local role service_role;
create temp table th on commit drop as
select pg_temp.post((select arjun from t), (select general from t), null, 'thread A') as a,
       pg_temp.post((select vikram from t), (select finance from t), null, 'thread F') as f;
create temp table ra on commit drop as select pg_temp.post((select vikram from t), (select general from t), (select a from th), 'A1') as a1;
create temp table rb on commit drop as select pg_temp.post((select priya from t), (select general from t), (select a from th), 'A2') as a2;
create temp table rc on commit drop as select pg_temp.post((select arjun from t), (select general from t), (select a from th), 'A3') as a3;
create temp table rf on commit drop as select pg_temp.post((select vikram from t), (select finance from t), (select f from th), 'F1') as f1;
grant select on th, ra, rb, rc, rf to authenticated, service_role;
reset role;
-- A row Arjun can't use: a follow of a #finance thread he isn't in (as if he had lost access).
insert into public.thread_follow (user_id, message_id, channel_id) values ((select arjun from t), (select f from th), (select finance from t));
-- One transaction has one now(): give thread A an older last reply, so the order is testable.
update public.message set last_reply_at = now() - interval '1 minute' where id in ((select a from th), (select g1 from m));

create function pg_temp.thread_ids() returns uuid[] language sql as $$
  select coalesce(array_agg(f.thread_id order by f.thread_id), '{}'::uuid[]) from public.followed_threads((select ws from t)) f;
$$;
-- What the caller's own selects allow: followed rows they can read, of threads with replies.
create function pg_temp.plain_ids() returns uuid[] language sql as $$
  select coalesce(array_agg(p.id order by p.id), '{}'::uuid[])
    from public.thread_follow tf
    join public.message p on p.id = tf.message_id and p.reply_count > 0
    join public.channel c on c.id = p.channel_id and c.workspace_id = (select ws from t)
   where tf.following;
$$;
grant execute on function pg_temp.thread_ids(), pg_temp.plain_ids() to authenticated;

select pg_temp.act_as((select priya from t));
set local role authenticated;
select ok((select a from th) = any (pg_temp.thread_ids()), 'AC-87 c1 · a member sees the thread she replied in');
select is(pg_temp.thread_ids(), pg_temp.plain_ids(), 'AC-87 c5 · followed_threads returns exactly what her own selects allow');
select is((select unread_count from public.followed_threads((select ws from t)) where thread_id = (select a from th)), 1,
  'AC-87 c2 · with the replies after her own as unread');
select is(public.thread_unread_count((select ws from t)), 1, 'AC-89 c2 · the Threads mark counts one unread thread');
reset role;

select pg_temp.act_as((select arjun from t));
set local role authenticated;
select ok((select f from th) <> all (pg_temp.thread_ids()), 'AC-21 c3 · an admin''s follow of a #finance thread he can''t read is not listed');
select is(pg_temp.thread_ids(), pg_temp.plain_ids(), 'AC-87 c5 · and the admin''s list equals his own selects');
select is((select unread_count from public.followed_threads((select ws from t)) where thread_id = (select a from th)), 0,
  'AC-87 c2 · replying marks the thread read for the replier');
reset role;

select pg_temp.act_as((select vikram from t));
set local role authenticated;
select is(pg_temp.thread_ids(), pg_temp.plain_ids(), 'AC-87 c5 · Vikram''s list equals his own selects (#finance included, he is in it)');
select is((select unread_count from public.followed_threads((select ws from t)) where thread_id = (select a from th)), 2,
  'AC-87 c2 · two replies after his are unread for him');
select is((select f.thread_id from public.followed_threads((select ws from t), null, null, 1) f), (select f from th),
  'AC-87 c3 · most recent reply first');
reset role;

select pg_temp.act_as((select meera from t));
set local role authenticated;
select is(pg_temp.thread_ids(), '{}'::uuid[], 'AC-21 c3 · a guest outside #general sees none of its threads');
reset role;

-- Muted: listed, not counted unread (AC-53)
set local role service_role;
select public.set_channel_mute((select vikram from t), (select general from t), true);
reset role;
select pg_temp.act_as((select vikram from t));
set local role authenticated;
select is((select muted from public.followed_threads((select ws from t)) where thread_id = (select a from th)), true,
  'AC-53 c7 · a muted channel''s thread is still listed, marked muted');
select is((select unread_count from public.followed_threads((select ws from t)) where thread_id = (select a from th)), 0,
  'AC-53 c7 · but not counted unread');
reset role;

-- Unfollowed: gone from the list
set local role service_role;
select public.set_thread_follow((select priya from t), (select a from th), false);
reset role;
select pg_temp.act_as((select priya from t));
set local role authenticated;
select ok((select a from th) <> all (pg_temp.thread_ids()), 'AC-90 c3 · an unfollowed thread leaves the Threads view');
select is(public.thread_unread_count((select ws from t)), 0, 'AC-89 c2 · and the Threads mark');
reset role;

select * from finish();
rollback;
