-- Sidebar sections (docs/plans/slice-17.md §3.4; docs/data-model.md §4.7j to §4.7m, §5, §6, §7.2;
-- AC-83 to AC-85, AC-37, AC-45, AC-71). Stars, personal sections, placements and collapsed state are
-- private to their owner; a conversation the owner can no longer read drops out by RLS.
-- Seed: data-model §9 (Priya member of #general and #project-x; Meera guest in #project-x; Vikram
-- member of #general and #finance; Arjun admin in #general only).
begin;
create extension if not exists pgtap with schema extensions;
select plan(109);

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

-- A public channel Priya isn't in, a DM of Priya and Vikram, and a second workspace of Priya's.
create temp table x on commit drop as
select (public.create_channel((select vikram from t), (select ws from t), 's17-open-' || substr(md5(random()::text), 1, 6), 'public', null, null) -> 'channel' ->> 'id')::uuid as pub,
       (public.start_dm((select priya from t), (select ws from t), array[(select vikram from t)], null) -> 'channel' ->> 'id')::uuid as dm,
       (public.create_workspace((select priya from t), 'Side project') -> 'workspace' ->> 'id')::uuid as ws2;
grant select on x to authenticated, service_role;

-- Every new table: RLS on, SELECT only for authenticated, nothing for anon
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relname = tbl and c.relrowsecurity), 1,
  format('AC-83 c1 · %s has row level security on', tbl))
  from unnest(array['sidebar_section', 'sidebar_star', 'sidebar_placement', 'sidebar_collapsed']) as tbl;
select table_privs_are('public', tbl, 'authenticated', array['SELECT'], format('AC-83 c1 · authenticated holds SELECT only on %s', tbl))
  from unnest(array['sidebar_section', 'sidebar_star', 'sidebar_placement', 'sidebar_collapsed']) as tbl;
select table_privs_are('public', tbl, 'anon', array[]::text[], format('AC-83 c1 · anon holds nothing on %s', tbl))
  from unnest(array['sidebar_section', 'sidebar_star', 'sidebar_placement', 'sidebar_collapsed']) as tbl;
select function_privs_are('public', f.name, f.args, 'authenticated', array[]::text[],
  format('AC-83 c1 · authenticated cannot execute %s', f.name))
  from (values ('set_sidebar_star', array['uuid', 'uuid', 'boolean']),
               ('create_sidebar_section', array['uuid', 'uuid', 'text']),
               ('rename_sidebar_section', array['uuid', 'uuid', 'text']),
               ('delete_sidebar_section', array['uuid', 'uuid']),
               ('move_to_sidebar_section', array['uuid', 'uuid', 'uuid']),
               ('set_sidebar_collapsed', array['uuid', 'uuid', 'text', 'boolean'])) as f(name, args);
select function_privs_are('public', 'set_sidebar_collapsed', array['uuid', 'uuid', 'text', 'boolean'], 'service_role', array['EXECUTE'],
  'AC-83 c1 · service_role executes the sidebar write functions');

-- AC-84 · who may star what
set local role service_role;
select is((public.set_sidebar_star((select priya from t), (select general from t), true) ->> 'changed')::boolean, true, 'AC-84 c1 · Priya stars #general');
select is((public.set_sidebar_star((select priya from t), (select general from t), true) ->> 'changed')::boolean, false, 'AC-84 c1 · starring again changes nothing');
select is((public.set_sidebar_star((select priya from t), (select project_x from t), true) ->> 'ok')::boolean, true, 'AC-84 c1 · Priya stars private #project-x, which she is in');
select is((public.set_sidebar_star((select priya from t), (select dm from x), true) ->> 'ok')::boolean, true, 'AC-84 c1 · Priya stars her direct message');
select is((public.set_sidebar_star((select meera from t), (select project_x from t), true) ->> 'ok')::boolean, true, 'AC-84 c1 · a guest stars a channel she was invited to');
select is(public.set_sidebar_star((select meera from t), (select general from t), true) ->> 'code', 'channel_not_found', 'AC-37 c1 · a guest can''t star #general, and learns nothing');
select is(public.set_sidebar_star((select priya from t), (select finance from t), true) ->> 'code', 'channel_not_found', 'AC-37 c1 · a member can''t star private #finance she isn''t in');
select is(public.set_sidebar_star((select arjun from t), (select finance from t), true) ->> 'code', 'channel_not_found', 'AC-37 c1 · nor can an admin outside it');
select is(public.set_sidebar_star((select arjun from t), (select dm from x), true) ->> 'code', 'channel_not_found', 'AC-45 c1 · an admin can''t star a DM he isn''t in');
select is(public.set_sidebar_star((select priya from t), (select pub from x), true) ->> 'code', 'not_a_member', 'AC-84 c2 · a public channel she can read but isn''t in gives not_a_member');
select is(public.set_sidebar_star((select priya from t), gen_random_uuid(), true) ->> 'code', 'channel_not_found', 'AC-84 c2 · an unknown id gives channel_not_found');
select is((public.set_sidebar_star((select vikram from t), (select general from t), true) ->> 'ok')::boolean, true, 'AC-84 c1 · Vikram stars #general for himself');
select is((public.set_sidebar_star((select vikram from t), (select general from t), false) ->> 'changed')::boolean, true, 'AC-84 c1 · and unstars it');
select is((public.set_sidebar_star((select vikram from t), (select general from t), false) ->> 'changed')::boolean, false, 'AC-84 c1 · unstarring again changes nothing');
reset role;

-- AC-85 · personal sections: names, uniqueness, cap
create temp table s on commit drop as
select (public.create_sidebar_section((select priya from t), (select ws from t), '  Projects  ') -> 'section' ->> 'id')::uuid as projects;
grant select on s to authenticated, service_role;
set local role service_role;
select is((select name from public.sidebar_section where id = (select projects from s)), 'Projects', 'AC-85 c1 · a section is created with its name trimmed');
select is(public.create_sidebar_section((select priya from t), (select ws from t), 'PROJECTS') ->> 'code', 'section_name_taken', 'AC-85 c2 · names are unique per person regardless of case');
select is(public.create_sidebar_section((select priya from t), (select ws from t), '   ') ->> 'code', 'validation_failed', 'AC-85 c2 · an empty name is refused');
select is(public.create_sidebar_section((select priya from t), (select ws from t), repeat('a', 41)) ->> 'code', 'validation_failed', 'AC-85 c2 · a 41-character name is refused');
select is((public.create_sidebar_section((select priya from t), (select ws from t), repeat('b', 40)) ->> 'ok')::boolean, true, 'AC-85 c2 · a 40-character name is fine');
select is(public.create_sidebar_section((select priya from t), (select ws from t), E'Tab\there') ->> 'code', 'validation_failed', 'AC-85 c2 · a control character is refused');
select is((public.create_sidebar_section((select vikram from t), (select ws from t), 'Projects') ->> 'ok')::boolean, true, 'AC-85 c2 · another person may use the same name');
select is((public.create_sidebar_section((select priya from t), (select ws2 from x), 'Projects') ->> 'ok')::boolean, true, 'AC-85 c2 · so may Priya in another workspace');
select is((public.create_sidebar_section((select meera from t), (select ws from t), 'Client') ->> 'ok')::boolean, true, 'AC-85 c1 · a guest has personal sections too (PRD §2.2)');
select is(public.create_sidebar_section((select meera from t), (select ws2 from x), 'Nope') ->> 'code', 'workspace_not_found', 'AC-85 c2 · not in a workspace someone isn''t in');
select public.create_sidebar_section((select priya from t), (select ws from t), 'Extra ' || n) from generate_series(1, 18) as n;
select is((select count(*)::int from public.sidebar_section where user_id = (select priya from t) and workspace_id = (select ws from t)), 20, 'AC-85 c3 · Priya now has 20 sections');
select is(public.create_sidebar_section((select priya from t), (select ws from t), 'One too many') ->> 'code', 'limit_reached', 'AC-85 c3 · the 21st gives limit_reached');
select is((public.create_sidebar_section((select priya from t), (select ws2 from x), 'Second') ->> 'ok')::boolean, true, 'AC-85 c3 · the cap is per workspace');
select throws_ok($$ insert into public.sidebar_section (user_id, workspace_id, name) values ((select priya from t), (select ws from t), repeat('c', 41)) $$,
  '23514', null, 'AC-85 c2 · the table itself refuses a 41-character name');

-- Rename
select is(public.rename_sidebar_section((select priya from t), (select projects from s), 'extra 1') ->> 'code', 'section_name_taken', 'AC-85 c4 · renaming to another of her names in any case is refused');
select is(public.rename_sidebar_section((select priya from t), (select projects from s), 'PROJECTS') -> 'section' ->> 'name', 'PROJECTS', 'AC-85 c4 · renaming to its own name in another case is fine');
select is(public.rename_sidebar_section((select priya from t), (select projects from s), '') ->> 'code', 'validation_failed', 'AC-85 c4 · renaming to nothing is refused');
select is(public.rename_sidebar_section((select vikram from t), (select projects from s), 'Mine now') ->> 'code', 'section_not_found', 'AC-85 c4 · someone else''s section is section_not_found');
select is(public.rename_sidebar_section((select priya from t), gen_random_uuid(), 'X') ->> 'code', 'section_not_found', 'AC-85 c4 · an unknown section is section_not_found');
select is(public.rename_sidebar_section((select priya from t), (select projects from s), 'Projects') -> 'section' ->> 'name', 'Projects', 'AC-85 c4 · Priya renames it back');

-- Move to…
select is((public.move_to_sidebar_section((select priya from t), (select general from t), (select projects from s)) ->> 'changed')::boolean, true, 'AC-85 c5 · Priya moves #general into Projects');
select is((public.move_to_sidebar_section((select priya from t), (select general from t), (select projects from s)) ->> 'changed')::boolean, false, 'AC-85 c5 · moving it there again changes nothing');
select is((public.move_to_sidebar_section((select priya from t), (select project_x from t), (select projects from s)) ->> 'ok')::boolean, true, 'AC-85 c5 · and #project-x');
select is((public.move_to_sidebar_section((select priya from t), (select dm from x), (select projects from s)) ->> 'ok')::boolean, true, 'AC-85 c5 · a direct message can be moved too');
select is(public.move_to_sidebar_section((select priya from t), (select general from t),
  (select id from public.sidebar_section where user_id = (select vikram from t) limit 1)) ->> 'code', 'section_not_found', 'AC-85 c5 · not into someone else''s section');
select is(public.move_to_sidebar_section((select priya from t), (select general from t),
  (select id from public.sidebar_section where user_id = (select priya from t) and workspace_id = (select ws2 from x) limit 1)) ->> 'code', 'section_not_found', 'AC-85 c5 · not into a section of another workspace');
select is(public.move_to_sidebar_section((select priya from t), (select finance from t), (select projects from s)) ->> 'code', 'channel_not_found', 'AC-37 c1 · not a private channel she isn''t in');
select is(public.move_to_sidebar_section((select priya from t), (select pub from x), (select projects from s)) ->> 'code', 'not_a_member', 'AC-85 c5 · not a public channel she isn''t in');
select is(public.move_to_sidebar_section((select arjun from t), (select dm from x), null) ->> 'code', 'channel_not_found', 'AC-45 c1 · an admin can''t touch a DM he isn''t in');
select is((public.move_to_sidebar_section((select priya from t), (select dm from x), null) ->> 'changed')::boolean, true, 'AC-85 c5 · moving back to Direct messages removes the placement');
select is((public.move_to_sidebar_section((select priya from t), (select dm from x), (select projects from s)) ->> 'ok')::boolean, true, 'AC-85 c5 · and in again');
select is((public.move_to_sidebar_section((select meera from t), (select project_x from t),
  (select id from public.sidebar_section where user_id = (select meera from t))) ->> 'ok')::boolean, true, 'AC-85 c5 · Meera moves #project-x into her own section');
select throws_ok($$ insert into public.sidebar_placement (user_id, channel_id, section_id) values ((select vikram from t), (select general from t), (select projects from s)) $$,
  '23503', null, 'AC-85 c5 · the table refuses a placement in another person''s section');

-- AC-83 · collapse
select is((public.set_sidebar_collapsed((select priya from t), (select ws from t), 'channels', true) ->> 'changed')::boolean, true, 'AC-83 c2 · Priya collapses Channels');
select is((public.set_sidebar_collapsed((select priya from t), (select ws from t), 'channels', true) ->> 'changed')::boolean, false, 'AC-83 c2 · collapsing again changes nothing');
select is((public.set_sidebar_collapsed((select priya from t), (select ws from t), 'starred', true) ->> 'ok')::boolean, true, 'AC-83 c2 · and Starred');
select is((public.set_sidebar_collapsed((select priya from t), (select ws from t), 'dms', true) ->> 'ok')::boolean, true, 'AC-83 c2 · and Direct messages');
select is((public.set_sidebar_collapsed((select priya from t), (select ws from t), 'dms', false) ->> 'changed')::boolean, true, 'AC-83 c2 · and expands Direct messages again');
select is((public.set_sidebar_collapsed((select priya from t), (select ws from t), (select projects from s)::text, true) ->> 'changed')::boolean, true, 'AC-83 c2 · a personal section collapses');
select is(public.set_sidebar_collapsed((select priya from t), (select ws from t), 'threads', true) ->> 'code', 'section_not_found', 'AC-83 c2 · an unknown section name is section_not_found');
select is(public.set_sidebar_collapsed((select vikram from t), (select ws from t), (select projects from s)::text, true) ->> 'code', 'section_not_found', 'AC-83 c2 · someone else''s section is section_not_found');
select is(public.set_sidebar_collapsed((select priya from t), (select ws2 from x), (select projects from s)::text, true) ->> 'code', 'section_not_found', 'AC-83 c2 · a section of another workspace is section_not_found');
select is(public.set_sidebar_collapsed((select meera from t), (select ws2 from x), 'channels', true) ->> 'code', 'workspace_not_found', 'AC-83 c2 · not in a workspace someone isn''t in');
select is((public.set_sidebar_collapsed((select meera from t), (select ws from t), 'channels', true) ->> 'ok')::boolean, true, 'AC-83 c2 · Meera collapses her own Channels');
reset role;

-- RLS matrix: owner, other member, guest, admin, anonymous
select pg_temp.act_as((select priya from t));
set local role authenticated;
select results_eq($$ select channel_id from public.sidebar_star order by channel_id $$,
  $$ select unnest(array[(select general from t), (select project_x from t), (select dm from x)]) order by 1 $$,
  'AC-84 c3 · Priya reads her own three stars');
select is((select count(*)::int from public.sidebar_section where workspace_id = (select ws from t)), 20, 'AC-85 c6 · Priya reads her 20 sections here');
select is((select count(*)::int from public.sidebar_placement), 3, 'AC-85 c6 · and her three placements');
select results_eq($$ select section from public.sidebar_collapsed where workspace_id = (select ws from t) order by section $$,
  array['channels', 'starred'], 'AC-83 c3 · and her collapsed built-in sections');
select is((select collapsed from public.sidebar_section where id = (select projects from s)), true, 'AC-83 c3 · and the collapsed state of her own section');
select throws_ok($$ insert into public.sidebar_star (user_id, channel_id) values ((select priya from t), (select pub from x)) $$,
  '42501', null, 'AC-84 c3 · a star can''t be written directly');
select throws_ok($$ update public.sidebar_section set name = 'Hacked' $$, '42501', null, 'AC-85 c6 · a section can''t be changed directly');
select throws_ok($$ delete from public.sidebar_collapsed $$, '42501', null, 'AC-83 c3 · collapsed state can''t be deleted directly');
reset role;

select pg_temp.act_as((select vikram from t));
set local role authenticated;
select is((select count(*)::int from public.sidebar_star where user_id <> (select vikram from t)), 0, 'AC-84 c3 · Vikram, in #general and the DM with Priya, sees none of her stars');
select is((select count(*)::int from public.sidebar_section where user_id <> (select vikram from t)), 0, 'AC-85 c6 · nor her sections');
select is((select count(*)::int from public.sidebar_placement where user_id <> (select vikram from t)), 0, 'AC-85 c6 · nor her placements');
select is((select count(*)::int from public.sidebar_collapsed where user_id <> (select vikram from t)), 0, 'AC-83 c3 · nor her collapsed state');
select is((select count(*)::int from public.sidebar_section), 1, 'AC-85 c6 · he reads only his own section');
reset role;

select pg_temp.act_as((select meera from t));
set local role authenticated;
select is((select count(*)::int from public.sidebar_star), 1, 'AC-84 c3 · Meera (guest) reads only her own star');
select is((select count(*)::int from public.sidebar_section), 1, 'AC-85 c6 · and her own section');
select is((select count(*)::int from public.sidebar_placement), 1, 'AC-85 c6 · and her own placement');
reset role;

select pg_temp.act_as((select arjun from t));
set local role authenticated;
select is((select count(*)::int from public.sidebar_star) + (select count(*)::int from public.sidebar_section)
        + (select count(*)::int from public.sidebar_placement) + (select count(*)::int from public.sidebar_collapsed), 0,
  'AC-84 c3 · an admin has no override: Arjun reads nobody''s sidebar');
reset role;

set local role anon;
select throws_ok($$ select * from public.sidebar_star $$, '42501', null, 'AC-84 c3 · anon reads nothing');
reset role;

-- A conversation the owner can no longer read drops out of every section (AC-84)
delete from public.channel_member where channel_id = (select project_x from t) and user_id = (select priya from t);
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is((select count(*)::int from public.sidebar_star where channel_id = (select project_x from t)), 0, 'AC-84 c4 · removed from #project-x, Priya no longer reads its star');
select is((select count(*)::int from public.sidebar_placement where channel_id = (select project_x from t)), 0, 'AC-84 c4 · nor its placement');
select is((select count(*)::int from public.sidebar_star), 2, 'AC-84 c4 · her other stars stay');
reset role;
set local role service_role;
select is(public.set_sidebar_star((select priya from t), (select project_x from t), false) ->> 'code', 'channel_not_found', 'AC-84 c4 · and she can''t change it any more');
reset role;
-- Access comes back: so does the star (the row was never deleted)
insert into public.channel_member (channel_id, user_id, workspace_id) values ((select project_x from t), (select priya from t), (select ws from t));
select pg_temp.act_as((select priya from t));
set local role authenticated;
select is((select count(*)::int from public.sidebar_star where channel_id = (select project_x from t)), 1, 'AC-84 c4 · added back, the star shows again');
reset role;

-- A deactivated person reads none of it (AC-71)
set local role service_role;
select is((public.set_member_status((select arjun from t), (select ws from t), (select meera from t), false, null) ->> 'ok')::boolean, true, 'set-up · Arjun deactivates Meera');
reset role;
select pg_temp.act_as((select meera from t));
set local role authenticated;
select is((select count(*)::int from public.sidebar_star) + (select count(*)::int from public.sidebar_section)
        + (select count(*)::int from public.sidebar_placement) + (select count(*)::int from public.sidebar_collapsed), 0,
  'AC-71 c1 · a deactivated guest reads none of her sidebar rows');
reset role;
set local role service_role;
select is(public.create_sidebar_section((select meera from t), (select ws from t), 'After') ->> 'code', 'workspace_not_found', 'AC-71 c1 · and can''t write any');
reset role;

-- Delete: placements go, so conversations go back to Channels or Direct messages
set local role service_role;
select is(public.delete_sidebar_section((select vikram from t), (select projects from s)) ->> 'code', 'section_not_found', 'AC-85 c7 · Vikram can''t delete Priya''s section');
select is((public.delete_sidebar_section((select priya from t), (select projects from s)) ->> 'ok')::boolean, true, 'AC-85 c7 · Priya deletes Projects');
select is((select count(*)::int from public.sidebar_placement where section_id = (select projects from s)), 0, 'AC-85 c7 · its conversations are no longer in any section');
select is(public.delete_sidebar_section((select priya from t), (select projects from s)) ->> 'code', 'section_not_found', 'AC-85 c7 · deleting it again is section_not_found');
reset role;

-- sidebar.changed: the owner's own topic, the workspace id only
delete from realtime.messages where event = 'sidebar.changed';
set local role service_role;
select public.set_sidebar_star((select priya from t), (select general from t), false);
select public.set_sidebar_star((select priya from t), (select general from t), false);
reset role;
select is((select array_agg(payload - 'id') from realtime.messages where event = 'sidebar.changed' and topic = 'user:' || (select priya from t)),
  array[jsonb_build_object('type', 'sidebar.changed', 'workspaceId', (select ws from t), 'v', 1)],
  'AC-83 c4 · one sidebar.changed on Priya''s own topic, with the workspace id only; none for a no-op');
select is((select count(*)::int from realtime.messages where event = 'sidebar.changed' and topic <> 'user:' || (select priya from t)), 0,
  'AC-83 c4 · to nobody else');

select * from finish();
rollback;
