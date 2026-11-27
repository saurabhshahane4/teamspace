-- leave_channel (docs/data-model.md §4.5, §5): leaving deletes the membership; messages keep their author (AC-15).
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

create function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

create temp table l on commit drop as
select public.leave_channel('a0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001') as res;

select is((select res ->> 'ok' from l), 'true', 'AC-15 · Priya may leave #general');
select is((select count(*)::int from public.channel_member
            where channel_id = 'c0000000-0000-4000-8000-000000000001' and user_id = 'a0000000-0000-4000-8000-000000000002'),
  0, 'AC-15 · Priya no longer has a channel_member row for #general');
select is((select count(*)::int from public.message
            where channel_id = 'c0000000-0000-4000-8000-000000000001' and author_id = 'a0000000-0000-4000-8000-000000000002'),
  2, 'AC-15 · Priya''s 2 earlier messages in #general keep her as author');
select is((select count(*)::int from public.audit_event
            where action = 'channel.left' and actor_id = 'a0000000-0000-4000-8000-000000000002'
              and channel_id = 'c0000000-0000-4000-8000-000000000001' and outcome = 'allowed'),
  1, 'one channel.left audit row is written');

-- Vikram still sees Priya's messages attributed to her
select pg_temp.act_as('a0000000-0000-4000-8000-000000000004');
set local role authenticated;
select is((select count(*)::int from public.message m
             join public.profile p on p.id = m.author_id
            where m.channel_id = 'c0000000-0000-4000-8000-000000000001' and p.display_name = 'Priya'),
  2, 'AC-15 · a channel member still sees Priya''s name on her messages after she left');
reset role;

select is(public.leave_channel('a0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000002'),
  '{"ok": false, "code": "not_a_member"}'::jsonb, 'leaving a channel you aren''t in returns not_a_member');
select is(public.leave_channel('a0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001'),
  '{"ok": false, "code": "channel_not_found"}'::jsonb, 'a guest leaving a channel she can''t see gets channel_not_found');

select * from finish();
rollback;
