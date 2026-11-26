-- Browse (docs/api.md §4 "Browse"; SCR-13): the direct read `channel where workspace_id and
-- visibility = 'public'` under RLS, with member counts from channel_member. Seed: data-model §9.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

create function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

-- A public channel Priya isn't in, with Vikram as its only member
insert into public.channel (id, workspace_id, name, visibility, topic)
values ('c0000000-0000-4000-8000-0000000000b3', 'b0000000-0000-4000-8000-000000000001', 'browse-s3', 'public', 'Browse me');
insert into public.channel_member (channel_id, user_id, workspace_id)
values ('c0000000-0000-4000-8000-0000000000b3', 'a0000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000001');

create function pg_temp.browse() returns text[] language sql as $$
  select coalesce(array_agg(name order by name), '{}') from public.channel
   where workspace_id = 'b0000000-0000-4000-8000-000000000001' and visibility = 'public';
$$;

select pg_temp.act_as('a0000000-0000-4000-8000-000000000002');
set local role authenticated;
select ok('browse-s3' = any(pg_temp.browse()), 'AC-06 · Priya''s browse lists a public channel she isn''t in');
select is((select count(*)::int from public.channel_member where channel_id = 'c0000000-0000-4000-8000-0000000000b3'),
  1, 'AC-11 · Priya can count the members of a public channel she isn''t in');
select is((select count(*)::int from public.channel
            where workspace_id = 'b0000000-0000-4000-8000-000000000001' and visibility = 'private'
              and id not in (select channel_id from public.channel_member where user_id = 'a0000000-0000-4000-8000-000000000002')),
  0, 'AC-07 · Priya reads no private channel she isn''t in, so browse can never list #finance');
reset role;

select pg_temp.act_as('a0000000-0000-4000-8000-000000000001');
set local role authenticated;
select ok('browse-s3' = any(pg_temp.browse()), 'AC-06 · Arjun''s browse lists a public channel he isn''t in');
select ok(not ('finance' = any(pg_temp.browse())), 'AC-07 · Arjun''s browse never lists #finance');
reset role;

select pg_temp.act_as('a0000000-0000-4000-8000-000000000003');
set local role authenticated;
select is(pg_temp.browse(), '{}'::text[], 'AC-06 · Meera (guest) browses no public channel she isn''t in');
reset role;

select * from finish();
rollback;
