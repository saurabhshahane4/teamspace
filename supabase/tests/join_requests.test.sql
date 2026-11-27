-- request_join and decide_join_request (docs/data-model.md §4.9, §5; ADR-0010; docs/plans/slice-7.md PR 2).
-- Each scenario uses a private channel of its own, made here and rolled back.
-- Seed ids: Arjun admin …01, Priya member …02, Meera guest …03, Vikram member …04;
-- #general c…01 (public), #project-x c…03 (private: Priya, Meera).
begin;
create extension if not exists pgtap with schema extensions;
select plan(46);

select has_table('public', 'join_request', 'join_request exists');
select has_function('public', 'request_join', array['uuid', 'uuid', 'text'], 'request_join(actor, channel, request_id) exists');
select has_function('public', 'decide_join_request', array['uuid', 'uuid', 'boolean', 'text'],
  'decide_join_request(actor, request, approve, request_id) exists');

-- Vikram's private channels: ch (requests), ch2 (rate limit), ch3 (another path); pub is public
create temp table t on commit drop as
select (public.create_channel('a0000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000001',
          's7-jr-' || substr(md5(random()::text), 1, 6), 'private') -> 'channel' ->> 'id')::uuid as ch,
       (public.create_channel('a0000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000001',
          's7-jr2-' || substr(md5(random()::text), 1, 6), 'private') -> 'channel' ->> 'id')::uuid as ch2,
       (public.create_channel('a0000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000001',
          's7-jr3-' || substr(md5(random()::text), 1, 6), 'private') -> 'channel' ->> 'id')::uuid as ch3,
       (public.create_channel('a0000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000001',
          's7-jrp-' || substr(md5(random()::text), 1, 6), 'public') -> 'channel' ->> 'id')::uuid as pub;
create temp table r (name text primary key, result jsonb) on commit drop;

create function pg_temp.audits(p_action text, p_outcome text default 'allowed') returns int language sql as $$
  select count(*)::int from public.audit_event
   where action = p_action and outcome::text = p_outcome
     and channel_id in ((select ch from t), (select ch2 from t), (select ch3 from t),
                        'c0000000-0000-4000-8000-000000000003');
$$;

-- AC-32: Priya asks to join
insert into r values ('first', public.request_join('a0000000-0000-4000-8000-000000000002', (select ch from t), 'req-s7-1'));
select is((select result ->> 'ok' from r where name = 'first'), 'true', 'AC-32 · request_join creates a request for a workspace member');
select is((select result -> 'joinRequest' ->> 'status' from r where name = 'first'), 'pending', 'AC-32 · the new request is pending');
select is((select result -> 'joinRequest' ->> 'requesterId' from r where name = 'first'), 'a0000000-0000-4000-8000-000000000002',
  'AC-32 · the request names the requester');
select ok((select (result -> 'joinRequest' ->> 'expiresAt')::timestamptz between now() + interval '14 days' - interval '1 minute'
                                                                         and now() + interval '14 days' + interval '1 minute'
             from r where name = 'first'), 'AC-34 · a request expires 14 days after it was made');
select is((select count(*)::int from public.join_request where channel_id = (select ch from t) and status = 'pending'), 1,
  'AC-32 · one pending row');
select is(pg_temp.audits('join_request.created'), 1, 'AC-32 · request_join audits join_request.created');

select is(public.request_join('a0000000-0000-4000-8000-000000000002', (select ch from t)) ->> 'code', 'request_pending',
  'AC-32 · a second request while one is pending gets request_pending');
select is((select count(*)::int from public.join_request where channel_id = (select ch from t)), 1,
  'AC-32 · a person has at most one pending request per channel');

-- Who may not ask
select is(public.request_join('a0000000-0000-4000-8000-000000000003', (select ch from t)) ->> 'code', 'channel_not_found',
  'AC-32 · a guest gets channel_not_found (ADR-0004 A12)');
select is(public.request_join(gen_random_uuid(), (select ch from t)) ->> 'code', 'channel_not_found',
  'AC-32 · someone outside the workspace gets channel_not_found');
select is(public.request_join('a0000000-0000-4000-8000-000000000004', (select ch from t)) ->> 'code', 'already_member',
  'AC-32 · a channel member gets already_member');
select is(public.request_join('a0000000-0000-4000-8000-000000000002', (select pub from t)) ->> 'code',
  'forbidden_role', 'AC-32 · a public channel gets forbidden_role (Q-S7-12)');
select is(public.request_join('a0000000-0000-4000-8000-000000000002', gen_random_uuid()) ->> 'code', 'channel_not_found',
  'AC-32 · an unknown channel gets channel_not_found');

-- AC-33: who may not decide
select is(public.decide_join_request('a0000000-0000-4000-8000-000000000001',
            (select (result -> 'joinRequest' ->> 'id')::uuid from r where name = 'first'), true) ->> 'code',
  'not_a_member', 'AC-33 · a workspace admin who isn''t in the channel gets not_a_member');
select is(public.decide_join_request('a0000000-0000-4000-8000-000000000002',
            (select (result -> 'joinRequest' ->> 'id')::uuid from r where name = 'first'), true) ->> 'code',
  'not_a_member', 'AC-33 · the requester can''t approve their own request');
select is(public.decide_join_request('a0000000-0000-4000-8000-000000000003',
            (select (result -> 'joinRequest' ->> 'id')::uuid from r where name = 'first'), true) ->> 'code',
  'join_request_not_found', 'AC-33 · a guest outside the channel gets join_request_not_found');
select is(public.decide_join_request('a0000000-0000-4000-8000-000000000004', gen_random_uuid(), true) ->> 'code',
  'join_request_not_found', 'AC-33 · an unknown request gets join_request_not_found');
select is((select status::text from public.join_request where channel_id = (select ch from t)), 'pending',
  'AC-33 · refused decisions change nothing');

-- AC-33: Vikram approves → Priya is a member, through add_channel_member
insert into r values ('approved', public.decide_join_request('a0000000-0000-4000-8000-000000000004',
  (select (result -> 'joinRequest' ->> 'id')::uuid from r where name = 'first'), true, 'req-s7-2'));
select is((select result -> 'joinRequest' ->> 'status' from r where name = 'approved'), 'approved', 'AC-33 · approve returns the approved request');
select ok(exists (select 1 from public.channel_member where channel_id = (select ch from t)
                    and user_id = 'a0000000-0000-4000-8000-000000000002' and added_by = 'a0000000-0000-4000-8000-000000000004'),
  'AC-33 · approval adds the requester, added by the approver');
select ok((select decided_by = 'a0000000-0000-4000-8000-000000000004' and decided_at is not null
             from public.join_request where channel_id = (select ch from t)),
  'AC-33 · approval records decided_by and decided_at');
select is(pg_temp.audits('join_request.approved'), 1, 'AC-33 · approval audits join_request.approved');
select is(pg_temp.audits('channel.member_added'), 1, 'AC-33 · approval audits channel.member_added (add_channel_member)');
select is(public.decide_join_request('a0000000-0000-4000-8000-000000000004',
            (select (result -> 'joinRequest' ->> 'id')::uuid from r where name = 'first'), false) ->> 'code',
  'join_request_not_found', 'AC-33 · a decided request gets join_request_not_found');

-- AC-33: Vikram asks to join #project-x; Meera (guest member) may not decide, Priya declines
insert into r values ('vikram', public.request_join('a0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000003'));
select is(public.decide_join_request('a0000000-0000-4000-8000-000000000003',
            (select (result -> 'joinRequest' ->> 'id')::uuid from r where name = 'vikram'), true) ->> 'code',
  'forbidden_role', 'AC-33 · a guest in the channel gets forbidden_role (PRD §2.2, Q-S7-14)');
insert into r values ('declined', public.decide_join_request('a0000000-0000-4000-8000-000000000002',
  (select (result -> 'joinRequest' ->> 'id')::uuid from r where name = 'vikram'), false, 'req-s7-3'));
select is((select result -> 'joinRequest' ->> 'status' from r where name = 'declined'), 'declined', 'AC-33 · decline returns the declined request');
select ok((select decided_by = 'a0000000-0000-4000-8000-000000000002' and decided_at is not null and status = 'declined'
             from public.join_request where id = (select (result -> 'joinRequest' ->> 'id')::uuid from r where name = 'vikram')),
  'AC-33 · decline sets declined, decided_by and decided_at');
select ok(not exists (select 1 from public.channel_member where channel_id = 'c0000000-0000-4000-8000-000000000003'
                        and user_id = 'a0000000-0000-4000-8000-000000000004'), 'AC-33 · decline adds nobody');
select is(pg_temp.audits('join_request.declined'), 1, 'AC-33 · decline audits join_request.declined');

-- AC-33: 7-day cooldown after a decline
insert into r values ('cooldown', public.request_join('a0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000003'));
select is((select result ->> 'code' from r where name = 'cooldown'), 'request_cooldown',
  'AC-33 · a request within 7 days of a decline gets request_cooldown');
select ok((select (result ->> 'retryAfter')::int between 7 * 86400 - 60 and 7 * 86400 from r where name = 'cooldown'),
  'AC-33 · request_cooldown carries retryAfter, the seconds until 7 days after the decline');
update public.join_request set decided_at = now() - interval '7 days' - interval '1 minute'
 where id = (select (result -> 'joinRequest' ->> 'id')::uuid from r where name = 'vikram');
select is(public.request_join('a0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000003') -> 'joinRequest' ->> 'status',
  'pending', 'AC-33 · 7 days after a decline the requester may ask again');

-- AC-34: expiry without a job
update public.join_request set created_at = now() - interval '15 days', expires_at = now() - interval '1 day'
 where channel_id = 'c0000000-0000-4000-8000-000000000003' and status = 'pending';
select is(public.decide_join_request('a0000000-0000-4000-8000-000000000002',
            (select id from public.join_request where channel_id = 'c0000000-0000-4000-8000-000000000003' and status = 'pending'), true) ->> 'code',
  'join_request_expired', 'AC-34 · deciding a request past expires_at gets join_request_expired');
select is((select count(*)::int from public.join_request
            where channel_id = 'c0000000-0000-4000-8000-000000000003' and requester_id = 'a0000000-0000-4000-8000-000000000004'
              and status = 'expired'), 1, 'AC-34 · deciding an expired request flips it to expired');
update public.join_request set status = 'pending'
 where channel_id = 'c0000000-0000-4000-8000-000000000003' and status = 'expired';
select is(public.request_join('a0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000003') -> 'joinRequest' ->> 'status',
  'pending', 'AC-34 · a request past expires_at doesn''t block a new one');
select is((select count(*)::int from public.join_request
            where channel_id = 'c0000000-0000-4000-8000-000000000003' and requester_id = 'a0000000-0000-4000-8000-000000000004'
              and status = 'expired'), 1, 'AC-34 · request_join flips the old pending row to expired');
select is(public.decide_join_request('a0000000-0000-4000-8000-000000000002',
            (select id from public.join_request where channel_id = 'c0000000-0000-4000-8000-000000000003' and status = 'expired'), true) ->> 'code',
  'join_request_expired', 'AC-34 · an expired request stays join_request_expired');

-- AC-32: 10 requests per user per hour (api.md §5)
insert into public.join_request (channel_id, workspace_id, requester_id, status, created_at)
select (select ch3 from t), 'b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'cancelled',
       now() - interval '10 minutes'
  from generate_series(1, 8);
-- With Priya's earlier request this hour (ch) that makes 9; the 10th is allowed, the 11th isn't.
select is(public.request_join('a0000000-0000-4000-8000-000000000002', (select ch2 from t)) -> 'joinRequest' ->> 'status',
  'pending', 'AC-32 · the 10th request in an hour is allowed');
update public.join_request set status = 'cancelled' where channel_id = (select ch2 from t);
insert into r values ('limited', public.request_join('a0000000-0000-4000-8000-000000000002', (select ch2 from t)));
select is((select result ->> 'code' from r where name = 'limited'), 'rate_limited', 'AC-32 · the 11th request in an hour gets rate_limited');
select ok((select (result ->> 'retryAfter')::int between 1 and 3600 from r where name = 'limited'),
  'AC-32 · rate_limited carries retryAfter');

-- Q-S7-5: joining by another path cancels the pending request
update public.join_request set created_at = now() - interval '2 hours' where requester_id = 'a0000000-0000-4000-8000-000000000002';
insert into r values ('other', public.request_join('a0000000-0000-4000-8000-000000000002', (select ch3 from t)));
select public.add_channel_member('a0000000-0000-4000-8000-000000000004', (select ch3 from t), 'a0000000-0000-4000-8000-000000000002');
select is((select status::text from public.join_request where id = (select (result -> 'joinRequest' ->> 'id')::uuid from r where name = 'other')),
  'cancelled', 'AC-33 · joining by another path cancels the pending request (Q-S7-5)');
select is(public.decide_join_request('a0000000-0000-4000-8000-000000000004',
            (select (result -> 'joinRequest' ->> 'id')::uuid from r where name = 'other'), true) ->> 'code',
  'join_request_not_found', 'AC-33 · a cancelled request can''t be approved');

select is((select count(*)::int from public.join_request
            where channel_id = (select ch from t) and status = 'pending'), 0, 'AC-32 · no pending rows are left on ch');

select * from finish();
rollback;
