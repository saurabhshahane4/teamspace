-- sidebar_state (docs/data-model.md §5, read helpers; AC-12): the caller's channels, under RLS.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

create function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

select pg_temp.act_as('a0000000-0000-4000-8000-000000000002');
set local role authenticated;
select results_eq($$ select name from public.sidebar_state('b0000000-0000-4000-8000-000000000001') order by name $$,
  array['general', 'project-x'], 'AC-12 · Priya''s sidebar lists #general and #project-x, not #finance');
select is((select visibility::text from public.sidebar_state('b0000000-0000-4000-8000-000000000001') where name = 'project-x'),
  'private', 'AC-12 · the sidebar marks #project-x private');
reset role;

select pg_temp.act_as('a0000000-0000-4000-8000-000000000003');
set local role authenticated;
select results_eq($$ select name from public.sidebar_state('b0000000-0000-4000-8000-000000000001') $$,
  array['project-x'], 'AC-12 · Meera''s sidebar lists #project-x only');
reset role;

select pg_temp.act_as('a0000000-0000-4000-8000-000000000004');
set local role authenticated;
select results_eq($$ select name from public.sidebar_state('b0000000-0000-4000-8000-000000000001') order by name $$,
  array['finance', 'general'], 'AC-12 · Vikram''s sidebar lists #finance and #general');
reset role;

-- Not callable signed out
set local role anon;
select throws_ok($$ select * from public.sidebar_state('b0000000-0000-4000-8000-000000000001') $$, '42501', null,
  'anon cannot call sidebar_state');
reset role;

-- AC-26 (ADR-0008): unread = top-level messages after last_read_seq, not the caller's own, not deleted.
-- Its own private channel, so seed read state doesn't matter.
reset role;
create temp table u on commit drop as
select (public.create_channel('a0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001',
          's6-unread-' || substr(md5(random()::text), 1, 6), 'private') -> 'channel' ->> 'id')::uuid as ch;
grant select on u to authenticated;
select public.add_channel_member('a0000000-0000-4000-8000-000000000002', (select ch from u),
  'a0000000-0000-4000-8000-000000000004');
create temp table posts on commit drop as
select public.post_message('a0000000-0000-4000-8000-000000000004', (select ch from u), null, 'v1', gen_random_uuid()) as res;
insert into posts select public.post_message('a0000000-0000-4000-8000-000000000004', (select ch from u), null, 'v2', gen_random_uuid());
insert into posts select public.post_message('a0000000-0000-4000-8000-000000000002', (select ch from u), null, 'p1', gen_random_uuid());
insert into posts select public.post_message('a0000000-0000-4000-8000-000000000004', (select ch from u),
  (select (res -> 'message' ->> 'id')::uuid from posts where res -> 'message' ->> 'body' = 'v1'), 'reply', gen_random_uuid());
insert into posts select public.post_message('a0000000-0000-4000-8000-000000000004', (select ch from u), null, 'gone', gen_random_uuid());
select public.delete_message('a0000000-0000-4000-8000-000000000004',
  (select (res -> 'message' ->> 'id')::uuid from posts where res -> 'message' ->> 'body' = 'gone'));

select pg_temp.act_as('a0000000-0000-4000-8000-000000000002');
set local role authenticated;
select is((select unread_count from public.sidebar_state('b0000000-0000-4000-8000-000000000001') where id = (select ch from u)),
  2, 'AC-26 · unread_count counts others'' top-level messages after last_read_seq, not own, replies or deleted');
select is((select unread_count from public.sidebar_state('b0000000-0000-4000-8000-000000000001') where name = 'project-x'),
  0, 'AC-26 · a channel with no messages has unread_count 0');
reset role;

select pg_temp.act_as('a0000000-0000-4000-8000-000000000004');
set local role authenticated;
select is((select unread_count from public.sidebar_state('b0000000-0000-4000-8000-000000000001') where id = (select ch from u)),
  1, 'AC-26 · Vikram''s unread_count counts Priya''s message only');
reset role;

select public.mark_read('a0000000-0000-4000-8000-000000000002', (select ch from u),
  (select last_seq from public.channel where id = (select ch from u)));
select pg_temp.act_as('a0000000-0000-4000-8000-000000000002');
set local role authenticated;
select is((select unread_count from public.sidebar_state('b0000000-0000-4000-8000-000000000001') where id = (select ch from u)),
  0, 'AC-26 · unread_count drops to 0 after mark_read at the newest seq');
reset role;

select * from finish();
rollback;
