-- Profile settings columns, preferences, avatar, the do-not-disturb schedule, touch_member and the
-- workspace.renamed event (docs/data-model.md §4.1, §4.7i, §5, §7; docs/plans/slice-14.md Q-S14-2,
-- Q-S14-4, Q-S14-11, Q-S14-12, Q-S14-15; AC-66, AC-67, AC-68, AC-70). Seed: data-model §9.
begin;
create extension if not exists pgtap with schema extensions;
select plan(46);

create temp table t on commit drop as
select 'a0000000-0000-4000-8000-000000000001'::uuid as arjun,
       'a0000000-0000-4000-8000-000000000002'::uuid as priya,
       'a0000000-0000-4000-8000-000000000003'::uuid as meera,
       'a0000000-0000-4000-8000-000000000004'::uuid as vikram,
       'b0000000-0000-4000-8000-000000000001'::uuid as ws;
grant select on t to authenticated, service_role;

create function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

-- Tables, RLS, grants
select has_table('public', 'dnd_schedule', 'AC-67 · dnd_schedule exists');
select has_table('public', 'workspace_member_deactivated', 'AC-71 · workspace_member_deactivated exists');
select has_table('public', 'channel_member_dormant', 'AC-71 · channel_member_dormant exists');
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relname in ('dnd_schedule', 'workspace_member_deactivated', 'channel_member_dormant') and c.relrowsecurity), 3,
  'SEC-01 · the three new tables have row level security on');
select table_privs_are('public', 'dnd_schedule', 'authenticated', array['SELECT'], 'AC-67 · authenticated holds SELECT only on dnd_schedule');
select table_privs_are('public', 'workspace_member_deactivated', 'authenticated', array['SELECT'], 'AC-71 · SELECT only on workspace_member_deactivated');
select table_privs_are('public', 'channel_member_dormant', 'authenticated', array['SELECT'], 'AC-71 · SELECT only on channel_member_dormant');
select table_privs_are('public', 'dnd_schedule', 'anon', array[]::text[], 'AC-67 · anon holds nothing on dnd_schedule');
select has_column('public', 'profile', 'avatar_path', 'AC-66 · profile.avatar_path');
select has_column('public', 'profile', 'theme', 'AC-68 · profile.theme');
select has_column('public', 'profile', 'density', 'AC-68 · profile.density');
select has_column('public', 'workspace_member', 'last_active_at', 'AC-71 · workspace_member.last_active_at');
select is((select count(*)::int from storage.buckets where id = 'avatars' and not public), 1, 'AC-66 · the avatars bucket exists and is private');
select is((select count(*)::int from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname ilike '%avatar%'), 0,
  'AC-66 · no storage policy for the browser: avatars are reached only through /api');

set local role service_role;

-- update_profile: display name (AC-66)
select is((public.update_profile((select priya from t), '{"displayName": "  Priya S  "}') ->> 'ok')::boolean, true, 'AC-66 c1 · the display name is saved');
select is((select display_name from public.profile where id = (select priya from t)), 'Priya S', 'AC-66 c1 · trimmed');
select is(public.update_profile((select priya from t), '{"displayName": "   "}') ->> 'code', 'validation_failed', 'AC-66 c1 · a blank name is refused');
select is(public.update_profile((select priya from t), jsonb_build_object('displayName', repeat('x', 81))) ->> 'code', 'validation_failed', 'AC-66 c1 · 81 characters are refused');
select is(public.update_profile((select priya from t), '{"displayName": null}') ->> 'code', 'validation_failed', 'AC-66 c1 · the name can''t be cleared');
select is((public.update_profile((select priya from t), jsonb_build_object('displayName', repeat('é', 80))) ->> 'ok')::boolean, true, 'AC-66 c1 · 80 characters are fine');
select public.update_profile((select priya from t), '{"displayName": "Priya"}');

-- Avatar
select is((public.set_avatar((select priya from t), (select priya from t)::text || '/a.webp') ->> 'ok')::boolean, true, 'AC-66 c2 · the avatar path is saved');
select isnt((select avatar_updated_at from public.profile where id = (select priya from t)), null, 'AC-66 c2 · and the version is set');
select is(public.set_avatar((select priya from t), (select vikram from t)::text || '/a.webp') ->> 'code', 'validation_failed', 'AC-66 c2 · a path under another person''s folder is refused');
select is(public.set_avatar((select priya from t), (select priya from t)::text || '/../x.webp') ->> 'code', 'validation_failed', 'AC-66 c2 · a path with .. is refused');
select is(public.set_avatar((select priya from t), (select priya from t)::text || '/b.svg') ->> 'code', 'validation_failed', 'AC-66 c2 · an svg path is refused');
select is(public.set_avatar((select priya from t), (select priya from t)::text || '/b.webp') ->> 'previous', (select priya from t)::text || '/a.webp',
  'AC-66 c2 · replacing returns the previous path so the route can delete the object');
select is(public.clear_avatar((select priya from t)) ->> 'previous', (select priya from t)::text || '/b.webp', 'AC-66 c2 · clearing returns the path too');
select is((select avatar_path from public.profile where id = (select priya from t)), null, 'AC-66 c2 · and no avatar is left');

-- Preferences
select is((public.update_preferences((select priya from t), '{"theme": "dark", "density": "compact", "notifyReplies": false}') ->> 'ok')::boolean, true,
  'AC-68 c1 · theme, density and a notification kind are saved');
select is((select theme || '/' || density || '/' || notify_replies::text || '/' || notify_dms::text from public.profile where id = (select priya from t)), 'dark/compact/false/true',
  'AC-67 c2 · unchanged keys keep their values; defaults are on');
select is(public.update_preferences((select priya from t), '{"theme": "purple"}') ->> 'code', 'validation_failed', 'AC-68 c1 · an unknown theme is refused');
select is(public.update_preferences((select priya from t), '{"notifyDms": "yes"}') ->> 'code', 'validation_failed', 'AC-67 c2 · a non-boolean is refused');

-- do-not-disturb schedule
select is((public.set_dnd_schedule((select priya from t), '{"enabled": true, "days": [1,2,3,4,5], "start": "22:00", "end": "07:00"}') ->> 'ok')::boolean, true,
  'AC-67 c4 · a schedule that crosses midnight is saved');
select is((select start_minute::int || '-' || end_minute::int from public.dnd_schedule where user_id = (select priya from t)), '1320-420', 'AC-67 c4 · as minutes after midnight');
select is(public.set_dnd_schedule((select priya from t), '{"enabled": true, "days": [], "start": "22:00", "end": "07:00"}') ->> 'code', 'validation_failed', 'AC-67 c4 · enabled needs a day');
select is(public.set_dnd_schedule((select priya from t), '{"enabled": true, "days": [1], "start": "09:00", "end": "09:00"}') ->> 'code', 'validation_failed', 'AC-67 c4 · start and end must differ');
select is(public.set_dnd_schedule((select priya from t), '{"enabled": true, "days": [7], "start": "09:00", "end": "10:00"}') ->> 'code', 'validation_failed', 'AC-67 c4 · a day above 6 is refused');
select is(public.set_dnd_schedule((select priya from t), '{"enabled": true, "days": [1], "start": "25:00", "end": "10:00"}') ->> 'code', 'validation_failed', 'AC-67 c4 · 25:00 is refused');
select is((public.set_dnd_schedule((select priya from t), '{"enabled": false, "days": [1], "start": "09:00", "end": "10:00"}') ->> 'ok')::boolean, true, 'AC-67 c4 · switching it off keeps the row');
select is((select count(*)::int from realtime.messages where event = 'dnd.changed' and payload ->> 'userId' = (select priya from t)::text), 2,
  'AC-67 c4 · each change sends dnd.changed (ids only) so the avatar mark follows');

-- touch_member
select is((public.touch_member((select priya from t), (select ws from t)) ->> 'ok')::boolean, true, 'AC-71 c7 · the heartbeat answers with the role');
select isnt((select last_active_at from public.workspace_member where user_id = (select priya from t)), null, 'AC-71 c7 · and records last_active_at');
select public.touch_member((select priya from t), (select ws from t));
update public.workspace_member set last_active_at = now() - interval '10 minutes' where user_id = (select priya from t);
select public.touch_member((select priya from t), (select ws from t));
select ok((select last_active_at > now() - interval '1 minute' from public.workspace_member where user_id = (select priya from t)), 'AC-71 c7 · a touch after 5 minutes updates it');

-- workspace.renamed
select public.rename_workspace((select arjun from t), (select ws from t), 'Renamed Co', 'r1');
select is((select count(*)::int from realtime.messages where event = 'workspace.renamed' and topic = 'workspace:' || (select ws from t)
            and payload ->> 'workspaceId' = (select ws from t)::text and not (payload::text like '%Renamed%')), 1,
  'AC-70 c3 · renaming sends workspace.renamed on workspace:{id} with ids only');
reset role;

-- dnd_schedule visibility follows the profile
set local role service_role;
select public.set_dnd_schedule((select vikram from t), '{"enabled": true, "days": [1], "start": "09:00", "end": "10:00"}');
reset role;
select pg_temp.act_as((select meera from t));
set local role authenticated;
select is((select array_agg(user_id) from public.dnd_schedule), array[(select priya from t)],
  'AC-09 · a guest sees the schedule of Priya (shares #project-x) and not of Vikram (shares nothing)');
reset role;
select pg_temp.act_as((select vikram from t));
set local role authenticated;
select is((select count(*)::int from public.dnd_schedule), 2, 'AC-67 c4 · a colleague sees them (the avatar mark needs it)');
reset role;

select * from finish();
rollback;
