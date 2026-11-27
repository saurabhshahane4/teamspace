-- RLS on channel and message (docs/data-model.md §6, docs/trd.md §5.3).
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

-- A message in each private channel, so "0 rows" means filtered, not empty.
insert into public.message (channel_id, author_id, seq, change_seq, body, client_msg_id)
select c.id, (select id from auth.users where email = 'vikram@acme.test'), c.last_seq + 1000, c.last_seq + 1000,
       'finance secret', gen_random_uuid()
  from public.channel c where c.name = 'finance';
insert into public.message (channel_id, author_id, seq, change_seq, body, client_msg_id)
select c.id, (select id from auth.users where email = 'priya@acme.test'), c.last_seq + 1000, c.last_seq + 1000,
       'project-x note', gen_random_uuid()
  from public.channel c where c.name = 'project-x';

create temp table ids on commit drop as
select (select id from public.channel where name = 'general') as general,
       (select id from public.channel where name = 'finance') as finance,
       (select id from public.channel where name = 'project-x') as project_x;
grant select on ids to authenticated, anon;

create function pg_temp.act_as(email text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', (select id from auth.users u where u.email = act_as.email), 'role', 'authenticated')::text,
    true);
$$;

-- Priya (member): reads #general, nothing of #finance, reads #project-x
select pg_temp.act_as('priya@acme.test');
set local role authenticated;
select is((select count(*)::int from public.message where channel_id = (select general from ids)), 5,
  'AC-14 · Priya reads the 5 seeded messages in #general');
select is((select count(*)::int from public.message where channel_id = (select finance from ids)), 0,
  'AC-14 c2 · Priya reads 0 messages of #finance');
select is((select count(*)::int from public.channel where id = (select finance from ids)), 0,
  'AC-07 · Priya reads 0 channel rows of #finance (name not leaked)');
select is((select count(*)::int from public.message where channel_id = (select project_x from ids)), 1,
  'Priya reads #project-x, where she is a member');
select throws_ok(
  $$ insert into public.message (channel_id, author_id, seq, change_seq, body, client_msg_id)
     values ((select general from ids), auth.uid(), 999999, 999999, 'direct', gen_random_uuid()) $$,
  '42501', null, 'AC-14 c2 · a direct insert into message as authenticated is rejected');
reset role;

-- Meera (guest in #project-x): nothing of #general or #finance
select pg_temp.act_as('meera@acme.test');
set local role authenticated;
select is((select count(*)::int from public.message where channel_id = (select general from ids)), 0,
  'AC-09 · Meera (guest) reads 0 messages of #general');
select is((select count(*)::int from public.channel where id = (select general from ids)), 0,
  'AC-09 · Meera (guest) reads 0 channel rows of #general');
select is((select count(*)::int from public.message where channel_id = (select finance from ids)), 0,
  'Meera (guest) reads 0 messages of #finance');
select is((select count(*)::int from public.message where channel_id = (select project_x from ids)), 1,
  'AC-14 c4 · Meera (guest) reads #project-x, where she is invited');
reset role;

-- Arjun (admin, not joined to #finance): reads #general, nothing of #finance
select pg_temp.act_as('arjun@acme.test');
set local role authenticated;
select is((select count(*)::int from public.message where channel_id = (select general from ids)), 5,
  'Arjun (admin) reads #general');
select is((select count(*)::int from public.message where channel_id = (select finance from ids)), 0,
  'Arjun (admin, not joined) reads 0 messages of #finance');
reset role;

-- Vikram (member of #finance)
select pg_temp.act_as('vikram@acme.test');
set local role authenticated;
select is((select count(*)::int from public.message where channel_id = (select finance from ids)), 1,
  'Vikram reads #finance, where he is a member');
reset role;

-- Anonymous: no access at all
set local role anon;
select throws_ok($$ select count(*) from public.message $$, '42501', null,
  'anon cannot select from message');
select throws_ok($$ select count(*) from public.channel $$, '42501', null,
  'anon cannot select from channel');
reset role;

select * from finish();
rollback;
