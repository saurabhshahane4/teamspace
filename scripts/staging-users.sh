#!/usr/bin/env bash
# Creates, or restores, the four demo users on the linked hosted Supabase project
# (ADR-0016, docs/plans/slice-0.md task 5.3). seed.sql never runs on a hosted project
# (docs/data-model.md §9); this script sets up the same people, workspace and channels,
# with a password that comes from your password manager and never touches the repo.
#
#   supabase link --project-ref <staging-ref>        # once
#   read -rs STAGING_DEMO_PASSWORD && export STAGING_DEMO_PASSWORD
#   bash scripts/staging-users.sh
#
# Safe to run again before each learner session. It:
#   - sets all four passwords to STAGING_DEMO_PASSWORD and confirms their emails,
#   - restores their workspace roles, the three channels (undeleting them if needed) and the
#     original channel memberships,
#   - adds the five welcome messages in #general only if #general has none.
# It never deletes anything: messages, threads, extra channels and members that learners
# added stay. audit_event is append-only (ADR-0005), so a full wipe isn't offered.
#
# --local runs it against the local stack instead (for testing this script). It changes the
# local seed users' passwords; `supabase db reset` puts them back.
set -euo pipefail

target="--remote"
if [ "${1:-}" = "--local" ]; then target=""; fi

password="${STAGING_DEMO_PASSWORD:-}"
if [ "${#password}" -lt 10 ]; then
  echo "staging-users: set STAGING_DEMO_PASSWORD (10+ characters, from your password manager)." >&2
  exit 1
fi
if [ "$password" = "teamspace-local-only" ]; then
  echo "staging-users: that is the published local password. Choose a new one for staging." >&2
  exit 1
fi

sql="$(mktemp)"
chmod 600 "$sql"
trap 'rm -f "$sql"' EXIT
quoted="${password//\'/\'\'}" # SQL string literal: double any single quote
case "$password" in *'$demo$'*)
  echo "staging-users: the password can't contain \$demo\$." >&2
  exit 1 ;;
esac

# One DO block: `supabase db query` runs a file as a single statement, and a DO block is
# atomic, so a failure part-way changes nothing.
cat > "$sql" <<SQL
do \$demo\$
begin

-- People (same ids, names and emails as seed.sql)
create temporary table demo_user (id uuid, email text, name text, color int, role public.workspace_role)
  on commit drop;
insert into demo_user values
  ('a0000000-0000-4000-8000-000000000001', 'arjun@acme.test',  'Arjun',  1, 'admin'),
  ('a0000000-0000-4000-8000-000000000002', 'priya@acme.test',  'Priya',  2, 'member'),
  ('a0000000-0000-4000-8000-000000000003', 'meera@acme.test',  'Meera',  3, 'guest'),
  ('a0000000-0000-4000-8000-000000000004', 'vikram@acme.test', 'Vikram', 4, 'member');

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, email_change, email_change_token_new, recovery_token
)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       extensions.crypt('$quoted', extensions.gen_salt('bf')), now(),
       '{"provider": "email", "providers": ["email"]}', jsonb_build_object('display_name', u.name),
       now(), now(), '', '', '', ''
  from demo_user u
on conflict (id) do update
   set encrypted_password = excluded.encrypted_password,
       email_confirmed_at = coalesce(auth.users.email_confirmed_at, now()),
       banned_until = null,
       updated_at = now();

insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id, u.id::text,
       jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
       'email', now(), now(), now()
  from demo_user u
on conflict (provider_id, provider) do nothing;

insert into public.profile (id, display_name, avatar_color)
select id, name, color from demo_user
on conflict (id) do nothing;

-- Workspace and roles
insert into public.workspace (id, name, created_by) values
  ('b0000000-0000-4000-8000-000000000001', 'Acme', 'a0000000-0000-4000-8000-000000000001')
on conflict (id) do nothing;

update public.profile set last_workspace_id = 'b0000000-0000-4000-8000-000000000001'
 where id in (select id from demo_user) and last_workspace_id is null;

insert into public.workspace_member (workspace_id, user_id, role)
select 'b0000000-0000-4000-8000-000000000001', id, role from demo_user
on conflict (workspace_id, user_id) do update set role = excluded.role;

-- Channels and the original memberships
insert into public.channel (id, workspace_id, name, visibility, topic, created_by) values
  ('c0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'general', 'public',
   'Company-wide announcements and chat', 'a0000000-0000-4000-8000-000000000001'),
  ('c0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', 'finance', 'private',
   null, 'a0000000-0000-4000-8000-000000000004'),
  ('c0000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000001', 'project-x', 'private',
   null, 'a0000000-0000-4000-8000-000000000002')
on conflict (id) do update set deleted_at = null;

insert into public.channel_member (channel_id, user_id, workspace_id, added_by) values
  ('c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', null),
  ('c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', null),
  ('c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000001', null),
  ('c0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000001', null),
  ('c0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', null),
  ('c0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000001',
   'a0000000-0000-4000-8000-000000000002')
on conflict (channel_id, user_id) do nothing;

-- Welcome messages, only into an empty #general
insert into public.message (channel_id, author_id, seq, change_seq, body, client_msg_id, created_at)
select 'c0000000-0000-4000-8000-000000000001', m.author, m.seq, m.seq, m.body, gen_random_uuid(),
       now() - make_interval(mins => (6 - m.seq::int) * 10)
  from (values
    (1, 'a0000000-0000-4000-8000-000000000001'::uuid, 'Welcome to teamspace, everyone.'),
    (2, 'a0000000-0000-4000-8000-000000000002'::uuid, 'Thanks Arjun! Glad to be here.'),
    (3, 'a0000000-0000-4000-8000-000000000004'::uuid, 'Morning all. Standup at 10?'),
    (4, 'a0000000-0000-4000-8000-000000000001'::uuid, 'Yes, 10 works.'),
    (5, 'a0000000-0000-4000-8000-000000000002'::uuid, 'See you there.')
  ) as m(seq, author, body)
 where not exists (select 1 from public.message where channel_id = 'c0000000-0000-4000-8000-000000000001');

update public.channel set last_seq = greatest(last_seq, 5)
 where id = 'c0000000-0000-4000-8000-000000000001';

end
\$demo\$;
SQL

summary=$(cat <<'SQL'
select u.email, wm.role,
       (select string_agg('#' || c.name, ' ' order by c.name)
          from public.channel_member cm join public.channel c on c.id = cm.channel_id
         where cm.user_id = u.id and c.deleted_at is null) as channels
  from auth.users u join public.workspace_member wm
    on wm.user_id = u.id and wm.workspace_id = 'b0000000-0000-4000-8000-000000000001'
 where u.id in ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002',
                'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000004')
 order by u.email
SQL
)

where="the linked hosted project"
[ -z "$target" ] && where="the LOCAL stack"
echo "staging-users: creating or restoring Arjun, Priya, Meera and Vikram on $where."
# shellcheck disable=SC2086 # $target is empty or one flag
supabase db query $target --file "$sql"
# shellcheck disable=SC2086
supabase db query $target "$summary"
echo "staging-users: done. Sign in with any of the four emails and the password you set."
