-- Activity feed and unread count (docs/data-model.md §5, §6; docs/plans/slice-11.md Q-S11-1 to
-- Q-S11-4; AC-51, AC-53). `activity_feed` is a `security invoker` function, so what it lists is what
-- the caller's own `select` on `message` allows: private channels they aren't in, conversations they
-- aren't part of and admins who aren't members give nothing (AC-07, AC-21, AC-45, AC-09).
begin;
create extension if not exists pgtap with schema extensions;
select plan(46);

create temp table t on commit drop as
select 'a0000000-0000-4000-8000-000000000001'::uuid as arjun,
       'a0000000-0000-4000-8000-000000000002'::uuid as priya,
       'a0000000-0000-4000-8000-000000000003'::uuid as meera,
       'a0000000-0000-4000-8000-000000000004'::uuid as vikram,
       'b0000000-0000-4000-8000-000000000001'::uuid as ws,
       'c0000000-0000-4000-8000-000000000001'::uuid as general,
       'c0000000-0000-4000-8000-000000000003'::uuid as project_x;
grant select on t to authenticated, service_role;

create function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

-- The scenario, written as the service role (the write functions).
set local role service_role;

create temp table dm on commit drop as
select (public.start_dm((select priya from t), (select ws from t), array[(select vikram from t)]) -> 'channel' ->> 'id')::uuid as one,
       (public.start_dm((select priya from t), (select ws from t), array[(select vikram from t), (select arjun from t)]) -> 'channel' ->> 'id')::uuid as grp;
grant select on dm to authenticated, service_role;

create function pg_temp.post(p_actor uuid, p_channel uuid, p_parent uuid, p_body text) returns uuid language sql as $$
  select ((public.post_message(p_actor, p_channel, p_parent, p_body, gen_random_uuid())) -> 'message' ->> 'id')::uuid;
$$;

create temp table m on commit drop as
select
  -- a mention of Vikram in #general (m1), and a mention of Priya? she is mentioned by Vikram (m1b)
  pg_temp.post((select priya from t), (select general from t), null, 'hi <@' || (select vikram from t) || '> look') as m1,
  pg_temp.post((select vikram from t), (select general from t), null, 'hi <@' || (select priya from t) || '> and you') as m1b,
  -- Priya's thread T and replies by Vikram (r1) and Arjun (r2)
  pg_temp.post((select priya from t), (select general from t), null, 'thread of Priya') as t1;
create temp table r on commit drop as
select pg_temp.post((select vikram from t), (select general from t), (select t1 from m), 'reply by Vikram') as r1,
       pg_temp.post((select arjun from t), (select general from t), (select t1 from m), 'reply by Arjun') as r2;
-- Arjun's thread T2: Vikram replies, Priya never took part
create temp table x on commit drop as
select pg_temp.post((select arjun from t), (select general from t), null, 'thread of Arjun') as t2;
create temp table r3 on commit drop as
select pg_temp.post((select vikram from t), (select general from t), (select t2 from x), 'reply to Arjun') as r3;
-- conversations
create temp table d on commit drop as
select pg_temp.post((select priya from t), (select one from dm), null, 'direct to Vikram') as d1,
       pg_temp.post((select priya from t), (select grp from dm), null, 'group hello') as g1,
       pg_temp.post((select vikram from t), (select one from dm), null, 'direct to Priya') as d2;
-- #project-x (private: Priya, Meera)
create temp table p on commit drop as
select pg_temp.post((select priya from t), (select project_x from t), null, 'for <@' || (select meera from t) || '> only') as p1;
-- a mention that is deleted, and one that is too old
create temp table gone on commit drop as
select pg_temp.post((select priya from t), (select general from t), null, 'oops <@' || (select vikram from t) || '>') as del,
       pg_temp.post((select priya from t), (select general from t), null, 'ancient <@' || (select vikram from t) || '>') as old;
select public.delete_message((select priya from t), (select del from gone));
reset role;
update public.message set created_at = now() - interval '31 days' where id = (select old from gone);
-- Conversation messages count only from when the person joined (Q-S11-1): make that earlier.
update public.channel_member set joined_at = now() - interval '2 hours'
 where channel_id in (select one from dm union select grp from dm);
-- distinct times so order is testable: m1 oldest ... newest d2
update public.message set created_at = now() - interval '50 minutes' where id = (select m1 from m);
update public.message set created_at = now() - interval '40 minutes' where id = (select r1 from r);
update public.message set created_at = now() - interval '30 minutes' where id = (select r2 from r);
update public.message set created_at = now() - interval '20 minutes' where id = (select d1 from d);
update public.message set created_at = now() - interval '10 minutes' where id = (select d2 from d);
grant select on m, r, r3, x, d, p, gone to authenticated, service_role;

create function pg_temp.feed(p_unread boolean default false) returns uuid[] language sql as $$
  select coalesce(array_agg(f.message_id order by f.message_id), '{}'::uuid[])
    from public.activity_feed((select ws from t), null, null, 100, p_unread) f;
$$;
create function pg_temp.kind_of(p_message uuid) returns text language sql as $$
  select f.kind from public.activity_feed((select ws from t), null, null, 100, false) f where f.message_id = p_message;
$$;
create function pg_temp.unread_of(p_message uuid) returns boolean language sql as $$
  select f.unread from public.activity_feed((select ws from t), null, null, 100, false) f where f.message_id = p_message;
$$;
create function pg_temp.sorted(variadic p_ids uuid[]) returns uuid[] language sql as $$
  select coalesce(array_agg(i order by i), '{}'::uuid[]) from unnest(p_ids) i;
$$;
grant execute on function pg_temp.feed(boolean), pg_temp.kind_of(uuid), pg_temp.unread_of(uuid), pg_temp.sorted(uuid[]) to authenticated;

-- Vikram: a mention (m1), the replies of others in the thread he replied in (r2) and in Priya's
-- thread... r2 yes; r1 is his own; r3 is his own; conversations: d1 and g1 by Priya
select pg_temp.act_as((select vikram from t));
set local role authenticated;
select is(pg_temp.feed(),
  pg_temp.sorted((select m1 from m), (select r2 from r), (select d1 from d), (select g1 from d)),
  'AC-51 c1 · a member sees the mention of them, replies by others in a thread they replied in, and messages in their conversations');
select is(pg_temp.kind_of((select m1 from m)), 'mention', 'AC-51 c1 · a mention is a mention');
select is(pg_temp.kind_of((select r2 from r)), 'reply', 'AC-51 c1 · a reply in their thread is a reply');
select is(pg_temp.kind_of((select d1 from d)), 'dm', 'AC-51 c1 · a top-level conversation message is a dm item');
select ok(not ((select r1 from r) = any (pg_temp.feed())) and not ((select d2 from d) = any (pg_temp.feed())),
  'AC-51 c1 · their own messages and replies are never listed');
select ok(not ((select del from gone) = any (pg_temp.feed())), 'AC-51 c1 · a deleted message is never listed');
select ok(not ((select old from gone) = any (pg_temp.feed())), 'AC-51 c1 · nothing older than 30 days is listed');
select is((select count(*)::int from public.activity_feed((select ws from t), null, null, 100, false) f
            where f.message_id = (select r3 from r3)), 0,
  'AC-51 c1 · his own reply in Arjun''s thread is not listed for him');
select is(public.activity_unread_count((select ws from t)), 4, 'AC-51 c2 · all four items start unread, and the count says so');

-- Order and paging: newest first, no gaps or repeats
select is((select f.message_id from public.activity_feed((select ws from t), null, null, 1, false) f),
  (select g1 from d), 'AC-51 c3 · newest first (the group message, sent now, is first)');
select is((select array_agg(f.message_id order by f.created_at desc, f.message_id desc)
             from public.activity_feed((select ws from t), null, null, 100, false) f
            where f.message_id <> (select g1 from d)),
  array[(select d1 from d), (select r2 from r), (select m1 from m)]::uuid[],
  'AC-51 c3 · then by time, descending');
select is((select array_agg(f.message_id order by f.created_at desc, f.message_id desc)
             from public.activity_feed((select ws from t),
               (select created_at from public.message where id = (select d1 from d)),
               (select d1 from d), 100, false) f),
  array[(select r2 from r), (select m1 from m)]::uuid[],
  'AC-51 c3 · the keyset continues after a row with no gap and no repeat');
reset role;

-- Reading clears unread state: a seen mention, a conversation read past its message, an opened reply
set local role service_role;
select public.mark_mentions_seen((select vikram from t), array[(select m1 from m)]);
reset role;
select pg_temp.act_as((select vikram from t));
set local role authenticated;
select is(pg_temp.unread_of((select m1 from m)), false, 'AC-51 c2 · a mention seen anywhere is read (AC-23)');
select is(public.activity_unread_count((select ws from t)), 3, 'AC-51 c2 · and the count drops');
reset role;

set local role service_role;
select public.mark_read((select vikram from t), (select one from dm), 100);
reset role;
select pg_temp.act_as((select vikram from t));
set local role authenticated;
select is(pg_temp.unread_of((select d1 from d)), false, 'AC-51 c2 · reading the conversation reads its items (AC-27)');
select is(pg_temp.unread_of((select g1 from d)), true, 'AC-51 c2 · another conversation stays unread');
reset role;

set local role service_role;
select is((public.mark_activity_read((select vikram from t), array[(select r2 from r), (select p1 from p)]) ->> 'ok')::boolean, true,
  'AC-51 c2 · mark_activity_read answers ok');
reset role;
select is((select count(*)::int from public.activity_read where user_id = (select vikram from t)), 1,
  'AC-51 c2 · it records the item they can read and ignores the one in a private channel they cannot');
select pg_temp.act_as((select vikram from t));
set local role authenticated;
select is(pg_temp.unread_of((select r2 from r)), false, 'AC-51 c2 · an opened reply is read');
select is(pg_temp.feed(true), pg_temp.sorted((select g1 from d)), 'AC-51 c2 · unread_only lists what is left');
select is(public.activity_unread_count((select ws from t)), 1, 'AC-51 c2 · and the count agrees');
reset role;

-- Priya: the replies in her thread (r1 and r2), the mention by Vikram (m1b) and Vikram's message
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is(pg_temp.feed(),
  pg_temp.sorted((select m1b from m), (select r1 from r), (select r2 from r), (select d2 from d)),
  'AC-51 c1 · the author of a thread sees every reply by others, mentions of them, and the others'' conversation messages');
select ok(not ((select r3 from r3) = any (pg_temp.feed())),
  'AC-51 c1 · a reply in a thread someone else started and they never took part in is not listed');
reset role;

-- Arjun (admin): the group conversation, replies in the threads he took part in; nothing private
select pg_temp.act_as((select arjun from t));
set local role authenticated;
select is(pg_temp.feed(),
  pg_temp.sorted((select g1 from d), (select r1 from r), (select r3 from r3)),
  'AC-45 c1 · an admin sees the group they are in and their threads, and no one-to-one of other people');
select ok(not ((select d1 from d) = any (pg_temp.feed())) and not ((select d2 from d) = any (pg_temp.feed())),
  'AC-45 c1 · an admin who isn''t a participant sees no direct message item');
select ok(not ((select p1 from p) = any (pg_temp.feed())),
  'AC-07 c1 · an admin outside a private channel sees none of its items');
reset role;

-- Meera (guest, invited to #project-x): the mention there
select pg_temp.act_as((select meera from t));
set local role authenticated;
select is(pg_temp.feed(), pg_temp.sorted((select p1 from p)),
  'AC-09 c1 · a guest sees mentions in their invited channel and nothing from other channels or conversations');
select is(pg_temp.unread_of((select p1 from p)), true, 'AC-51 c2 · and it is unread');
reset role;

-- Removed from a private channel: items vanish at once, count included
set local role service_role;
select public.leave_channel((select meera from t), (select project_x from t));
reset role;
select pg_temp.act_as((select meera from t));
set local role authenticated;
select is(pg_temp.feed(), '{}'::uuid[], 'AC-51 c4 · someone who left a private channel loses its items at once');
select is(public.activity_unread_count((select ws from t)), 0, 'AC-51 c4 · and the count');
reset role;

-- Someone outside the workspace sees nothing
select pg_temp.act_as(gen_random_uuid());
set local role authenticated;
select is(pg_temp.feed(), '{}'::uuid[], 'AC-51 c4 · someone outside the workspace sees nothing');
reset role;

-- Equivalence: whatever the feed lists is a message the same person can select
create function pg_temp.leaks() returns int language sql as $$
  select count(*)::int from public.activity_feed((select ws from t), null, null, 100, false) f
   where not exists (select 1 from public.message mm where mm.id = f.message_id);
$$;
grant execute on function pg_temp.leaks() to authenticated;
select pg_temp.act_as((select arjun from t));
set local role authenticated;
select is(pg_temp.leaks(), 0, 'AC-51 c4 · every item is a message the caller can select (admin)');
reset role;
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is(pg_temp.leaks(), 0, 'AC-51 c4 · every item is a message the caller can select (member)');
reset role;

-- Mute (AC-53): a muted channel's replies stop counting, a mention in it still does
set local role service_role;
select public.set_channel_mute((select priya from t), (select general from t), true);
reset role;
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is(pg_temp.unread_of((select r1 from r)), false, 'AC-53 c1 · a reply in a muted channel is listed but not unread');
select is(pg_temp.unread_of((select m1b from m)), true, 'AC-53 c1 · a mention in a muted channel is still unread');
select is(pg_temp.unread_of((select d2 from d)), true, 'AC-53 c1 · a conversation that is not muted still counts');
select is(public.activity_unread_count((select ws from t)), 2, 'AC-53 c1 · the count is the mention and the conversation message');
reset role;
set local role service_role;
select public.set_channel_mute((select priya from t), (select one from dm), true);
reset role;
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is(pg_temp.unread_of((select d2 from d)), false, 'AC-53 c3 · a muted conversation does not raise the count');
select is(public.activity_unread_count((select ws from t)), 1, 'AC-53 c3 · only the mention is left');
reset role;

-- Other people's reads don't leak: activity_read is one's own
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is((select count(*)::int from public.activity_read), 0, 'AC-51 c2 · Priya sees none of Vikram''s read marks');
reset role;
select pg_temp.act_as((select vikram from t));
set local role authenticated;
select is((select count(*)::int from public.activity_read), 1, 'AC-51 c2 · Vikram sees his own');
reset role;

-- Hostile arguments never raise
select pg_temp.act_as((select vikram from t));
set local role authenticated;
select lives_ok($$ select * from public.activity_feed((select ws from t), null, null, 0, false) $$, 'AC-51 c5 · a zero limit lives');
select is((select count(*)::int from public.activity_feed((select ws from t), null, null, 5000, false)), 4,
  'AC-51 c5 · a huge limit is capped and still returns the same four items');
select is((select count(*)::int from public.activity_feed(gen_random_uuid(), null, null, 100, false)), 0,
  'AC-51 c5 · an unknown workspace lists nothing');
reset role;

-- anon cannot call the functions
set local role anon;
select throws_ok($$ select * from public.activity_feed((select ws from t)) $$, '42501', null, 'AC-51 c5 · anon cannot read the feed');
select throws_ok($$ select public.activity_unread_count((select ws from t)) $$, '42501', null, 'AC-51 c5 · anon cannot read the count');
reset role;

select * from finish();
rollback;
