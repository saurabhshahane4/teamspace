-- profile.title and profile.time_zone, update_profile (docs/data-model.md §4.1, §5, §6;
-- docs/plans/slice-13.md Q-S13-5, Q-S13-6; AC-59, AC-09). Seed: data-model §9.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

create temp table t on commit drop as
select 'a0000000-0000-4000-8000-000000000001'::uuid as arjun,
       'a0000000-0000-4000-8000-000000000002'::uuid as priya,
       'a0000000-0000-4000-8000-000000000003'::uuid as meera,
       'a0000000-0000-4000-8000-000000000004'::uuid as vikram;
grant select on t to authenticated, service_role;

create function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

select has_column('public', 'profile', 'title', 'AC-59 c1 · profile has a title');
select has_column('public', 'profile', 'time_zone', 'AC-59 c1 · profile has a time zone');
select has_function('public', 'update_profile', array['uuid', 'jsonb'], 'AC-59 c1 · update_profile(actor, patch) exists');

-- Writing
set local role service_role;
select is(public.update_profile((select priya from t), '{"title": "  Staff engineer ", "timeZone": "Asia/Kolkata"}'::jsonb),
  '{"ok": true, "displayName": "Priya", "title": "Staff engineer", "timeZone": "Asia/Kolkata"}'::jsonb,
  'AC-59 c1 · both fields are saved, the title trimmed');
select is(public.update_profile((select priya from t), '{"title": "Lead"}'::jsonb) ->> 'timeZone', 'Asia/Kolkata',
  'AC-59 c1 · a missing key is unchanged');
select is(public.update_profile((select priya from t), '{"timeZone": "UTC"}'::jsonb) ->> 'title', 'Lead',
  'AC-59 c1 · the other way round too');
select is(public.update_profile((select priya from t), '{"timeZone": "Mars/Olympus"}'::jsonb) ->> 'code', 'validation_failed',
  'AC-59 c2 · an unknown time zone is refused');
select is(public.update_profile((select priya from t), '{"timeZone": "asia/kolkata"}'::jsonb) ->> 'code', 'validation_failed',
  'AC-59 c2 · IANA names are matched exactly (the route sends canonical names)');
select is(public.update_profile((select priya from t), jsonb_build_object('title', repeat('t', 81))) ->> 'code', 'validation_failed',
  'AC-59 c2 · a title of 81 characters is refused');
select is((public.update_profile((select priya from t), jsonb_build_object('title', repeat('t', 80))) ->> 'ok')::boolean, true,
  'AC-59 c2 · 80 characters are fine');
select is(public.update_profile((select priya from t), jsonb_build_object('title', 'bad' || chr(7) || 'bell')) ->> 'code', 'validation_failed',
  'AC-59 c2 · control characters are refused');
select is(public.update_profile((select priya from t), '{"title": "   "}'::jsonb) -> 'title', 'null'::jsonb,
  'AC-59 c1 · an empty title clears it');
select is(public.update_profile((select priya from t), '{"timeZone": null}'::jsonb) -> 'timeZone', 'null'::jsonb,
  'AC-59 c1 · a null time zone clears it');
select is(public.update_profile(gen_random_uuid(), '{"title": "x"}'::jsonb) ->> 'code', 'validation_failed',
  'AC-59 c2 · a person without a profile gets nothing written');

-- Visibility is the profile's (AC-09)
select public.update_profile((select priya from t), '{"title": "Engineer", "timeZone": "Europe/Berlin"}'::jsonb);
select public.update_profile((select vikram from t), '{"title": "Finance lead", "timeZone": "Asia/Tokyo"}'::jsonb);
reset role;

select pg_temp.act_as((select arjun from t));
set local role authenticated;
select is((select count(*)::int from public.profile where title is not null), 2,
  'AC-59 c3 · an admin reads both people''s titles');
reset role;

select pg_temp.act_as((select vikram from t));
set local role authenticated;
select is((select title from public.profile where id = (select priya from t)), 'Engineer',
  'AC-59 c3 · a member reads a colleague''s title');
select is((select time_zone from public.profile where id = (select priya from t)), 'Europe/Berlin',
  'AC-59 c3 · and time zone');
reset role;

select pg_temp.act_as((select meera from t));
set local role authenticated;
select is((select title from public.profile where id = (select priya from t)), 'Engineer',
  'AC-09 c1 · a guest reads the title of someone in a shared channel (#project-x)');
select is((select count(*)::int from public.profile where id = (select vikram from t)), 0,
  'AC-09 c1 · a guest cannot read a stranger''s profile row, so not their title or zone either');
select is((select count(*)::int from public.profile where title = 'Finance lead' or time_zone = 'Asia/Tokyo'), 0,
  'AC-09 c1 · nor find them by those values');
select throws_ok($$ update public.profile set title = 'hacked' where id = (select meera from t) $$, '42501', null,
  'AC-59 c4 · nobody writes a profile directly (writes go through /api)');
reset role;

set local role anon;
select throws_ok($$ select title from public.profile $$, '42501', null, 'AC-09 c1 · anon reads nothing');
reset role;

select function_privs_are('public', 'update_profile', array['uuid', 'jsonb'], 'authenticated', array[]::text[],
  'AC-59 c4 · authenticated cannot execute update_profile');
select function_privs_are('public', 'update_profile', array['uuid', 'jsonb'], 'service_role', array['EXECUTE'],
  'AC-59 c4 · service_role can');

select * from finish();
rollback;
