-- Grants (docs/data-model.md §1, §6; ADR-0002, ADR-0004).
-- authenticated may only SELECT; anon gets nothing; write functions run as service_role only.
begin;
create extension if not exists pgtap with schema extensions;
select plan(204);

select tables_are(
  'public',
  array['audit_event', 'profile', 'workspace', 'workspace_member', 'channel', 'channel_member', 'message', 'message_revision',
        'invitation', 'invitation_channel', 'message_mention', 'join_request', 'reaction',
        'activity_read', 'channel_mute', 'do_not_disturb', 'attachment', 'attachment_cleanup',
        'user_status', 'message_pin', 'saved_message',
        'workspace_member_deactivated', 'channel_member_dormant', 'dnd_schedule', 'channel_invite_link',
        -- Slice 17 (AC-83 to AC-85)
        'sidebar_section', 'sidebar_star', 'sidebar_placement', 'sidebar_collapsed',
        -- Slice 18 (AC-87, AC-90)
        'thread_follow',
        -- Slice 19 (AC-93, AC-94)
        'scheduled_message', 'reminder'],
  'Slice 0–19 tables exist in public'
);

-- authenticated: SELECT only, on every table
select table_privs_are('public', t, 'authenticated', array['SELECT'],
  format('authenticated holds SELECT only on %s', t))
  from unnest(array['audit_event', 'profile', 'workspace', 'workspace_member', 'channel', 'channel_member', 'message', 'message_revision',
               'message_mention']) as t;

select table_privs_are('public', 'attachment', 'authenticated', array['SELECT'], 'authenticated holds SELECT only on attachment');
select table_privs_are('public', 'attachment_cleanup', 'authenticated', array[]::text[], 'authenticated holds nothing on attachment_cleanup');

-- anon: nothing, on every table
select table_privs_are('public', t, 'anon', array[]::text[],
  format('anon holds no privileges on %s', t))
  from unnest(array['audit_event', 'profile', 'workspace', 'workspace_member', 'channel', 'channel_member', 'message', 'message_revision',
               'message_mention']) as t;

select is_empty(
  $$ select c.relname::text || ' ' || r.rolname || ' ' || p.priv
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
      cross join (values ('anon'), ('authenticated')) as r(rolname)
      cross join (values ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE')) as p(priv)
      where n.nspname = 'public' and c.relkind in ('r', 'p')
        and has_table_privilege(r.rolname, c.oid, p.priv) $$,
  'AC-14 c2 · no public table can be written directly by anon or authenticated'
);

select function_privs_are('public', 'post_message', array['uuid', 'uuid', 'uuid', 'text', 'uuid', 'uuid[]'],
  'authenticated', array[]::text[], 'authenticated cannot execute post_message');
select function_privs_are('public', 'post_message', array['uuid', 'uuid', 'uuid', 'text', 'uuid', 'uuid[]'],
  'anon', array[]::text[], 'anon cannot execute post_message');
select function_privs_are('public', 'post_message', array['uuid', 'uuid', 'uuid', 'text', 'uuid', 'uuid[]'],
  'service_role', array['EXECUTE'], 'service_role can execute post_message');

-- Slice 1 write functions: service_role only (docs/data-model.md §5)
select function_privs_are('public', f.name, f.args, r.rolname, array[]::text[],
  format('%s cannot execute %s', r.rolname, f.name))
  from (values
    ('channel_preview', array['uuid', 'uuid']),
    ('join_channel', array['uuid', 'uuid', 'text']),
    ('add_channel_member', array['uuid', 'uuid', 'uuid', 'text']),
    ('leave_channel', array['uuid', 'uuid', 'text'])
  ) as f(name, args)
  cross join (values ('anon'), ('authenticated')) as r(rolname);
select function_privs_are('public', f.name, f.args, 'service_role', array['EXECUTE'],
  format('service_role can execute %s', f.name))
  from (values
    ('channel_preview', array['uuid', 'uuid']),
    ('join_channel', array['uuid', 'uuid', 'text']),
    ('add_channel_member', array['uuid', 'uuid', 'uuid', 'text']),
    ('leave_channel', array['uuid', 'uuid', 'text'])
  ) as f(name, args);

-- Slice 2 write functions: service_role only (docs/data-model.md §5)
select function_privs_are('public', f.name, f.args, r.rolname, array[]::text[],
  format('AC-18 · %s cannot execute %s', r.rolname, f.name))
  from (values
    ('edit_message', array['uuid', 'uuid', 'text']),
    ('delete_message', array['uuid', 'uuid'])
  ) as f(name, args)
  cross join (values ('anon'), ('authenticated')) as r(rolname);
select function_privs_are('public', f.name, f.args, 'service_role', array['EXECUTE'],
  format('service_role can execute %s', f.name))
  from (values
    ('edit_message', array['uuid', 'uuid', 'text']),
    ('delete_message', array['uuid', 'uuid'])
  ) as f(name, args);

-- Slice 3 write functions: service_role only (docs/data-model.md §5)
select function_privs_are('public', f.name, f.args, r.rolname, array[]::text[],
  format('AC-05 · %s cannot execute %s', r.rolname, f.name))
  from (values
    ('create_channel', array['uuid', 'uuid', 'text', 'text', 'text', 'text']),
    ('update_channel_topic', array['uuid', 'uuid', 'text'])
  ) as f(name, args)
  cross join (values ('anon'), ('authenticated')) as r(rolname);
select function_privs_are('public', f.name, f.args, 'service_role', array['EXECUTE'],
  format('service_role can execute %s', f.name))
  from (values
    ('create_channel', array['uuid', 'uuid', 'text', 'text', 'text', 'text']),
    ('update_channel_topic', array['uuid', 'uuid', 'text'])
  ) as f(name, args);

-- Slice 4 tables (docs/data-model.md §4.10, §6; ADR-0009): authenticated reads invitation through column
-- grants that leave out token_hash, and reads invitation_channel; anon gets nothing.
select table_privs_are('public', t, 'anon', array[]::text[], format('AC-28 · anon holds no privileges on %s', t))
  from unnest(array['invitation', 'invitation_channel']) as t;
select table_privs_are('public', 'invitation_channel', 'authenticated', array['SELECT'],
  'AC-28 · authenticated holds SELECT only on invitation_channel');
select table_privs_are('public', 'invitation', 'authenticated', array[]::text[],
  'AC-28 · authenticated holds no table-wide privilege on invitation (column grants only)');
select is(has_column_privilege('authenticated', 'public.invitation', 'token_hash', 'SELECT'), false,
  'AC-28 · authenticated cannot select invitation.token_hash');
select is(has_column_privilege('authenticated', 'public.invitation', 'email', 'SELECT'), true,
  'AC-28 · authenticated can select invitation.email (rows still filtered by RLS)');

-- Slice 15 (docs/data-model.md §4.10a, §6; ADR-0022): channel_invite_link through column grants that
-- leave out token_hash; anon gets nothing.
select table_privs_are('public', 'channel_invite_link', 'anon', array[]::text[],
  'AC-74 · anon holds no privileges on channel_invite_link');
select table_privs_are('public', 'channel_invite_link', 'authenticated', array[]::text[],
  'AC-74 · authenticated holds no table-wide privilege on channel_invite_link (column grants only)');
select is(has_column_privilege('authenticated', 'public.channel_invite_link', 'token_hash', 'SELECT'), false,
  'AC-74 · authenticated cannot select channel_invite_link.token_hash');
select is(has_column_privilege('authenticated', 'public.channel_invite_link', 'use_count', 'SELECT'), true,
  'AC-74 · authenticated can select channel_invite_link.use_count (rows still filtered by RLS)');

-- Slice 4 write functions: service_role only (docs/data-model.md §5)
select function_privs_are('public', f.name, f.args, r.rolname, array[]::text[],
  format('%s cannot execute %s', r.rolname, f.name))
  from (values
    ('create_workspace', array['uuid', 'text']),
    ('open_workspace', array['uuid', 'uuid']),
    ('create_invitation', array['uuid', 'uuid', 'text', 'text', 'uuid[]', 'bytea', 'text']),
    ('resend_invitation', array['uuid', 'uuid', 'bytea', 'text']),
    ('accept_invitation', array['uuid', 'bytea', 'text']),
    ('lookup_invitation', array['bytea'])
  ) as f(name, args)
  cross join (values ('anon'), ('authenticated')) as r(rolname);
select function_privs_are('public', f.name, f.args, 'service_role', array['EXECUTE'],
  format('service_role can execute %s', f.name))
  from (values
    ('create_workspace', array['uuid', 'text']),
    ('open_workspace', array['uuid', 'uuid']),
    ('create_invitation', array['uuid', 'uuid', 'text', 'text', 'uuid[]', 'bytea', 'text']),
    ('resend_invitation', array['uuid', 'uuid', 'bytea', 'text']),
    ('accept_invitation', array['uuid', 'bytea', 'text']),
    ('lookup_invitation', array['bytea'])
  ) as f(name, args);

-- Slice 5 write function: service_role only (docs/data-model.md §5)
select function_privs_are('public', 'mark_mentions_seen', array['uuid', 'uuid[]'], r.rolname, array[]::text[],
  format('AC-23 · %s cannot execute mark_mentions_seen', r.rolname))
  from (values ('anon'), ('authenticated')) as r(rolname);
select function_privs_are('public', 'mark_mentions_seen', array['uuid', 'uuid[]'], 'service_role', array['EXECUTE'],
  'service_role can execute mark_mentions_seen');

-- mention_candidates is a read helper for signed-in users (security invoker, so RLS applies; AC-21)
select function_privs_are('public', 'mention_candidates', array['uuid', 'text'], 'authenticated', array['EXECUTE'],
  'AC-22 · authenticated can execute mention_candidates');
select function_privs_are('public', 'mention_candidates', array['uuid', 'text'], 'anon', array[]::text[],
  'AC-21 · anon cannot execute mention_candidates');
select is((select prosecdef from pg_proc where oid = 'public.mention_candidates(uuid, text)'::regprocedure), false,
  'AC-21 · mention_candidates runs as the caller (security invoker)');

-- sidebar_state is a read helper for signed-in users (security invoker, so RLS applies)
select function_privs_are('public', 'sidebar_state', array['uuid'], 'authenticated', array['EXECUTE'],
  'authenticated can execute sidebar_state');
select function_privs_are('public', 'sidebar_state', array['uuid'], 'anon', array[]::text[],
  'anon cannot execute sidebar_state');
select is((select prosecdef from pg_proc where oid = 'public.sidebar_state(uuid)'::regprocedure), false,
  'sidebar_state runs as the caller (security invoker)');
select is((select count(*)::int from pg_proc where proname = 'sidebar_state' and pronamespace = 'public'::regnamespace), 1,
  'there is one sidebar_state');

select is(
  (select count(*)::int from information_schema.schemata where schema_name = 'private'),
  1,
  'helpers live in the private schema'
);

-- Slice 6 (AC-27): mark_read is service_role only
select function_privs_are('public', 'mark_read', array['uuid', 'uuid', 'bigint'], 'anon', array[]::text[],
  'anon cannot execute mark_read');
select function_privs_are('public', 'mark_read', array['uuid', 'uuid', 'bigint'], 'authenticated', array[]::text[],
  'authenticated cannot execute mark_read');
select function_privs_are('public', 'mark_read', array['uuid', 'uuid', 'bigint'], 'service_role', array['EXECUTE'],
  'service_role can execute mark_read');

-- Slice 7 (AC-32, AC-33): join_request is read-only for authenticated, nothing for anon; the write
-- functions are service_role only
select table_privs_are('public', 'join_request', 'authenticated', array['SELECT'],
  'AC-32 · authenticated holds SELECT only on join_request');
select table_privs_are('public', 'join_request', 'anon', array[]::text[],
  'AC-32 · anon holds no privileges on join_request');
select function_privs_are('public', f.name, f.args, r.rolname, array[]::text[],
  format('AC-33 · %s cannot execute %s', r.rolname, f.name))
  from (values
    ('request_join', array['uuid', 'uuid', 'text']),
    ('decide_join_request', array['uuid', 'uuid', 'boolean', 'text'])
  ) as f(name, args)
  cross join (values ('anon'), ('authenticated')) as r(rolname);
select function_privs_are('public', f.name, f.args, 'service_role', array['EXECUTE'],
  format('service_role can execute %s', f.name))
  from (values
    ('request_join', array['uuid', 'uuid', 'text']),
    ('decide_join_request', array['uuid', 'uuid', 'boolean', 'text'])
  ) as f(name, args);

-- Slice 8 (AC-46): reaction is read-only for authenticated, nothing for anon; the write functions
-- are service_role only
select table_privs_are('public', 'reaction', 'authenticated', array['SELECT'],
  'AC-46 · authenticated holds SELECT only on reaction');
select table_privs_are('public', 'reaction', 'anon', array[]::text[],
  'AC-46 · anon holds no privileges on reaction');
select function_privs_are('public', f.name, f.args, r.rolname, array[]::text[],
  format('AC-46 · %s cannot execute %s', r.rolname, f.name))
  from (values
    ('add_reaction', array['uuid', 'uuid', 'text', 'text']),
    ('remove_reaction', array['uuid', 'uuid', 'text'])
  ) as f(name, args)
  cross join (values ('anon'), ('authenticated')) as r(rolname);
select function_privs_are('public', f.name, f.args, 'service_role', array['EXECUTE'],
  format('service_role can execute %s', f.name))
  from (values
    ('add_reaction', array['uuid', 'uuid', 'text', 'text']),
    ('remove_reaction', array['uuid', 'uuid', 'text'])
  ) as f(name, args);

-- Slice 9 (AC-42 to AC-45): the DM write functions are service_role only; the two read helpers run
-- as the caller (security invoker) and are never open to anon
select function_privs_are('public', f.name, f.args, r.rolname, array[]::text[],
  format('AC-42 · %s cannot execute %s', r.rolname, f.name))
  from (values
    ('start_dm', array['uuid', 'uuid', 'uuid[]', 'text']),
    ('add_dm_participants', array['uuid', 'uuid', 'uuid[]', 'text'])
  ) as f(name, args)
  cross join (values ('anon'), ('authenticated')) as r(rolname);
select function_privs_are('public', f.name, f.args, 'service_role', array['EXECUTE'],
  format('service_role can execute %s', f.name))
  from (values
    ('start_dm', array['uuid', 'uuid', 'uuid[]', 'text']),
    ('add_dm_participants', array['uuid', 'uuid', 'uuid[]', 'text'])
  ) as f(name, args);
select function_privs_are('public', f.name, f.args, 'authenticated', array['EXECUTE'],
  format('AC-45 · authenticated can execute %s (security invoker, under RLS)', f.name))
  from (values ('dm_state', array['uuid']), ('dm_candidates', array['uuid', 'text'])) as f(name, args);
select function_privs_are('public', f.name, f.args, 'anon', array[]::text[],
  format('AC-45 · anon cannot execute %s', f.name))
  from (values ('dm_state', array['uuid']), ('dm_candidates', array['uuid', 'text'])) as f(name, args);

-- Slice 10 (AC-48, AC-50): search_messages is a definer function for signed-in people only (it
-- searches as auth.uid(), so service_role has no business with it); find_people runs as the caller
select function_privs_are('public', 'search_messages',
  array['uuid', 'text[]', 'text[]', 'text', 'text', 'uuid[]', 'timestamp with time zone', 'uuid', 'integer'],
  r.rolname, r.privs, format('AC-48 · %s on search_messages: %s', r.rolname, r.privs::text))
  from (values ('anon', array[]::text[]), ('service_role', array[]::text[]), ('authenticated', array['EXECUTE'])) as r(rolname, privs);
select function_privs_are('public', 'find_people', array['uuid', 'text'], r.rolname, r.privs,
  format('AC-50 · %s on find_people: %s', r.rolname, r.privs::text))
  from (values ('anon', array[]::text[]), ('authenticated', array['EXECUTE'])) as r(rolname, privs);

-- Slice 11 (AC-51, AC-53, AC-54): the three tables are read-only for authenticated and closed to anon;
-- the write functions are service_role only; the feed and its count run as the caller (under RLS)
select table_privs_are('public', x, 'authenticated', array['SELECT'],
  format('AC-51 · authenticated holds SELECT only on %s', x))
  from unnest(array['activity_read', 'channel_mute', 'do_not_disturb']) as x;
select table_privs_are('public', x, 'anon', array[]::text[],
  format('AC-51 · anon holds no privileges on %s', x))
  from unnest(array['activity_read', 'channel_mute', 'do_not_disturb']) as x;
select function_privs_are('public', f.name, f.args, r.rolname, array[]::text[],
  format('AC-51 · %s cannot execute %s', r.rolname, f.name))
  from (values
    ('mark_activity_read', array['uuid', 'uuid[]']),
    ('set_channel_mute', array['uuid', 'uuid', 'boolean']),
    ('set_dnd', array['uuid', 'timestamp with time zone']),
    ('clear_dnd', array['uuid'])
  ) as f(name, args)
  cross join (values ('anon'), ('authenticated')) as r(rolname);
select function_privs_are('public', f.name, f.args, 'service_role', array['EXECUTE'],
  format('AC-51 · service_role can execute %s', f.name))
  from (values
    ('mark_activity_read', array['uuid', 'uuid[]']),
    ('set_channel_mute', array['uuid', 'uuid', 'boolean']),
    ('set_dnd', array['uuid', 'timestamp with time zone']),
    ('clear_dnd', array['uuid'])
  ) as f(name, args);
select function_privs_are('public', f.name, f.args, r.rolname, r.privs,
  format('AC-51 · %s on %s: %s', r.rolname, f.name, r.privs::text))
  from (values
    ('activity_feed', array['uuid', 'timestamp with time zone', 'uuid', 'integer', 'boolean']),
    ('activity_unread_count', array['uuid'])
  ) as f(name, args)
  cross join (values ('anon', array[]::text[]), ('authenticated', array['EXECUTE'])) as r(rolname, privs);

-- Slice 13 tables and write functions (docs/data-model.md §4.7f to §4.7h, §5, §6)
select table_privs_are('public', x, 'authenticated', array['SELECT'],
  format('AC-58 · authenticated holds SELECT only on %s', x))
  from unnest(array['user_status', 'message_pin', 'saved_message']) as x;
select table_privs_are('public', x, 'anon', array[]::text[],
  format('AC-58 · anon holds no privileges on %s', x))
  from unnest(array['user_status', 'message_pin', 'saved_message']) as x;
select function_privs_are('public', f.name, f.args, r.rolname, array[]::text[],
  format('AC-58 · %s cannot execute %s', r.rolname, f.name))
  from (values
    ('update_profile', array['uuid', 'jsonb']),
    ('set_status', array['uuid', 'text', 'text', 'timestamp with time zone']),
    ('clear_status', array['uuid']),
    ('pin_message', array['uuid', 'uuid']),
    ('unpin_message', array['uuid', 'uuid']),
    ('save_message', array['uuid', 'uuid']),
    ('unsave_message', array['uuid', 'uuid'])
  ) as f(name, args)
  cross join (values ('anon'), ('authenticated')) as r(rolname);
select function_privs_are('public', f.name, f.args, 'service_role', array['EXECUTE'],
  format('AC-58 · service_role can execute %s', f.name))
  from (values
    ('update_profile', array['uuid', 'jsonb']),
    ('set_status', array['uuid', 'text', 'text', 'timestamp with time zone']),
    ('clear_status', array['uuid']),
    ('pin_message', array['uuid', 'uuid']),
    ('unpin_message', array['uuid', 'uuid']),
    ('save_message', array['uuid', 'uuid']),
    ('unsave_message', array['uuid', 'uuid'])
  ) as f(name, args);

-- Slice 14 tables and write functions (docs/data-model.md §4.3a, §4.5a, §4.7i, §5, §6)
select table_privs_are('public', x, 'authenticated', array['SELECT'],
  format('AC-71 · authenticated holds SELECT only on %s', x))
  from unnest(array['workspace_member_deactivated', 'channel_member_dormant', 'dnd_schedule']) as x;
select table_privs_are('public', x, 'anon', array[]::text[],
  format('AC-71 · anon holds no privileges on %s', x))
  from unnest(array['workspace_member_deactivated', 'channel_member_dormant', 'dnd_schedule']) as x;
select function_privs_are('public', f.name, f.args, r.rolname, r.privs,
  format('AC-71 · %s holds %s on %s', r.rolname, array_to_string(r.privs, ','), f.name))
  from (values
    ('rename_workspace', array['uuid', 'uuid', 'text', 'text']),
    ('set_member_role', array['uuid', 'uuid', 'uuid', 'text', 'text']),
    ('set_member_status', array['uuid', 'uuid', 'uuid', 'boolean', 'text']),
    ('touch_member', array['uuid', 'uuid']),
    ('list_members', array['uuid', 'uuid', 'text']),
    ('set_avatar', array['uuid', 'text']),
    ('clear_avatar', array['uuid']),
    ('update_preferences', array['uuid', 'jsonb']),
    ('set_dnd_schedule', array['uuid', 'jsonb'])
  ) as f(name, args)
  cross join (values ('anon', array[]::text[]), ('authenticated', array[]::text[]), ('service_role', array['EXECUTE'])) as r(rolname, privs);

select * from finish();
rollback;
