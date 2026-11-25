-- The RLS matrix (docs/trd.md §5.3): seed users × channel, channel_member, message
-- on #finance (private, Vikram), #project-x (private, Priya + Meera) and #general (public).
begin;
create extension if not exists pgtap with schema extensions;
select plan(31);

-- One message in each private channel, so "0 rows" means filtered, not empty.
insert into public.message (channel_id, author_id, seq, change_seq, body, client_msg_id) values
  ('c0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000004', 1001, 1001, 'finance secret', gen_random_uuid()),
  ('c0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000002', 1001, 1001, 'project-x note', gen_random_uuid());

create function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

-- counts(channel) → channel rows, channel_member rows, message rows visible to the current role
create function pg_temp.seen(ch uuid) returns int[] language sql as $$
  select array[
    (select count(*)::int from public.channel where id = ch),
    (select count(*)::int from public.channel_member where channel_id = ch),
    (select count(*)::int from public.message where channel_id = ch)
  ];
$$;
grant execute on function pg_temp.seen(uuid) to authenticated;

-- Priya (member): #finance nothing, #project-x read, #general read
select pg_temp.act_as('a0000000-0000-4000-8000-000000000002');
set local role authenticated;
select is((pg_temp.seen('c0000000-0000-4000-8000-000000000002'))[1], 0, 'AC-07 · Priya reads 0 channel rows of #finance');
select is((pg_temp.seen('c0000000-0000-4000-8000-000000000002'))[2], 0, 'AC-07 · Priya reads 0 channel_member rows of #finance');
select is((pg_temp.seen('c0000000-0000-4000-8000-000000000002'))[3], 0, 'AC-14 c2 · Priya reads 0 messages of #finance');
select is((pg_temp.seen('c0000000-0000-4000-8000-000000000003'))[1], 1, 'AC-12 · Priya reads #project-x, where she is a member');
select is((pg_temp.seen('c0000000-0000-4000-8000-000000000003'))[2], 2, 'Priya reads the 2 members of #project-x');
select is((pg_temp.seen('c0000000-0000-4000-8000-000000000003'))[3], 1, 'Priya reads the messages of #project-x');
select is((pg_temp.seen('c0000000-0000-4000-8000-000000000001'))[1], 1, 'Priya reads #general');
select is((pg_temp.seen('c0000000-0000-4000-8000-000000000001'))[3], 5, 'Priya reads the 5 messages of #general');
reset role;

-- Arjun (admin, not joined to #finance): nothing of #finance until joined, nothing of #project-x
select pg_temp.act_as('a0000000-0000-4000-8000-000000000001');
set local role authenticated;
select is((pg_temp.seen('c0000000-0000-4000-8000-000000000002'))[1], 0, 'AC-14 c6 · Arjun (admin, not joined) reads 0 channel rows of #finance');
select is((pg_temp.seen('c0000000-0000-4000-8000-000000000002'))[2], 0, 'AC-14 c6 · Arjun (admin, not joined) reads 0 channel_member rows of #finance');
select is((pg_temp.seen('c0000000-0000-4000-8000-000000000002'))[3], 0, 'AC-14 c6 · Arjun (admin, not joined) reads 0 messages of #finance');
select is((pg_temp.seen('c0000000-0000-4000-8000-000000000003'))[3], 0, 'Arjun (admin, not joined) reads 0 messages of #project-x');
select is((pg_temp.seen('c0000000-0000-4000-8000-000000000001'))[1], 1, 'Arjun reads #general');
select is((pg_temp.seen('c0000000-0000-4000-8000-000000000001'))[3], 5, 'Arjun reads the messages of #general');
reset role;

-- Meera (guest, invited to #project-x): only #project-x
select pg_temp.act_as('a0000000-0000-4000-8000-000000000003');
set local role authenticated;
select is((pg_temp.seen('c0000000-0000-4000-8000-000000000002'))[1], 0, 'AC-09 · Meera (guest) reads 0 channel rows of #finance');
select is((pg_temp.seen('c0000000-0000-4000-8000-000000000002'))[3], 0, 'AC-09 · Meera (guest) reads 0 messages of #finance');
select is((pg_temp.seen('c0000000-0000-4000-8000-000000000003'))[1], 1, 'AC-14 c4 · Meera (guest) reads #project-x, where she is invited');
select is((pg_temp.seen('c0000000-0000-4000-8000-000000000003'))[3], 1, 'AC-14 c4 · Meera (guest) reads the messages of #project-x');
select is((pg_temp.seen('c0000000-0000-4000-8000-000000000001'))[1], 0, 'AC-09 · Meera (guest) reads 0 channel rows of #general');
select is((pg_temp.seen('c0000000-0000-4000-8000-000000000001'))[2], 0, 'AC-09 · Meera (guest) reads 0 channel_member rows of #general');
select is((pg_temp.seen('c0000000-0000-4000-8000-000000000001'))[3], 0, 'AC-09 · Meera (guest) reads 0 messages of #general');
reset role;

-- Vikram (member of #finance and #general, not #project-x)
select pg_temp.act_as('a0000000-0000-4000-8000-000000000004');
set local role authenticated;
select is((pg_temp.seen('c0000000-0000-4000-8000-000000000002'))[1], 1, 'AC-12 · Vikram reads #finance, where he is a member');
select is((pg_temp.seen('c0000000-0000-4000-8000-000000000002'))[3], 1, 'Vikram reads the messages of #finance');
select is((pg_temp.seen('c0000000-0000-4000-8000-000000000003'))[1], 0, 'AC-07 · Vikram reads 0 channel rows of #project-x');
select is((pg_temp.seen('c0000000-0000-4000-8000-000000000003'))[3], 0, 'AC-14 c2 · Vikram reads 0 messages of #project-x');
select is((pg_temp.seen('c0000000-0000-4000-8000-000000000001'))[3], 5, 'Vikram reads the messages of #general');
reset role;

-- A deleted channel reads as nothing, even for a member (AC-37)
update public.channel set deleted_at = now() where id = 'c0000000-0000-4000-8000-000000000003';
select pg_temp.act_as('a0000000-0000-4000-8000-000000000002');
set local role authenticated;
select is((pg_temp.seen('c0000000-0000-4000-8000-000000000003'))[1], 0, 'AC-37 · a deleted channel reads 0 channel rows for a former member');
select is((pg_temp.seen('c0000000-0000-4000-8000-000000000003'))[3], 0, 'AC-37 · a deleted channel reads 0 messages for a former member');
reset role;

-- Anonymous: nothing at all
set local role anon;
select throws_ok($$ select count(*) from public.channel $$, '42501', null, 'anon cannot select from channel');
select throws_ok($$ select count(*) from public.channel_member $$, '42501', null, 'anon cannot select from channel_member');
select throws_ok($$ select count(*) from public.message $$, '42501', null, 'anon cannot select from message');
reset role;

select * from finish();
rollback;
