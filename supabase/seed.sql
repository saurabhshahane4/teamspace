-- Local seed data (docs/data-model.md §9, docs/plans/slice-0.md task 2.2).
-- LOCAL ONLY. Never run on staging or production; staging users come from
-- scripts/create-staging-users.ts with passwords that never touch the repo.
--
-- Users (local password for all four: teamspace-local-only):
--   Arjun  arjun@acme.test   admin
--   Priya  priya@acme.test   member
--   Meera  meera@acme.test   guest, invited to #project-x
--   Vikram vikram@acme.test  member
-- Channels: #general (public: Arjun, Priya, Vikram), #finance (private: Vikram),
--           #project-x (private: Priya, Meera). 5 messages in #general.

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, email_change, email_change_token_new, recovery_token
)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       extensions.crypt('teamspace-local-only', extensions.gen_salt('bf')), now(),
       '{"provider": "email", "providers": ["email"]}', jsonb_build_object('display_name', u.name),
       now(), now(), '', '', '', ''
  from (values
    ('a0000000-0000-4000-8000-000000000001'::uuid, 'arjun@acme.test', 'Arjun'),
    ('a0000000-0000-4000-8000-000000000002'::uuid, 'priya@acme.test', 'Priya'),
    ('a0000000-0000-4000-8000-000000000003'::uuid, 'meera@acme.test', 'Meera'),
    ('a0000000-0000-4000-8000-000000000004'::uuid, 'vikram@acme.test', 'Vikram')
  ) as u(id, email, name);

insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id, u.id::text,
       jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
       'email', now(), now(), now()
  from auth.users u
 where u.email in ('arjun@acme.test', 'priya@acme.test', 'meera@acme.test', 'vikram@acme.test');

insert into public.profile (id, display_name, avatar_color) values
  ('a0000000-0000-4000-8000-000000000001', 'Arjun', 1),
  ('a0000000-0000-4000-8000-000000000002', 'Priya', 2),
  ('a0000000-0000-4000-8000-000000000003', 'Meera', 3),
  ('a0000000-0000-4000-8000-000000000004', 'Vikram', 4);

insert into public.workspace (id, name, created_by) values
  ('b0000000-0000-4000-8000-000000000001', 'Acme', 'a0000000-0000-4000-8000-000000000001');

update public.profile set last_workspace_id = 'b0000000-0000-4000-8000-000000000001';

insert into public.workspace_member (workspace_id, user_id, role) values
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'admin'),
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'member'),
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000003', 'guest'),
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000004', 'member');

insert into public.channel (id, workspace_id, name, visibility, topic, created_by) values
  ('c0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'general', 'public',
   'Company-wide announcements and chat', 'a0000000-0000-4000-8000-000000000001'),
  ('c0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', 'finance', 'private',
   null, 'a0000000-0000-4000-8000-000000000004'),
  ('c0000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000001', 'project-x', 'private',
   null, 'a0000000-0000-4000-8000-000000000002');

insert into public.channel_member (channel_id, user_id, workspace_id, added_by) values
  ('c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', null),
  ('c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', null),
  ('c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000001', null),
  ('c0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000001', null),
  ('c0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', null),
  ('c0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000001',
   'a0000000-0000-4000-8000-000000000002');

-- 5 messages in #general, oldest first.
insert into public.message (channel_id, author_id, seq, change_seq, body, client_msg_id, created_at)
select 'c0000000-0000-4000-8000-000000000001', m.author, m.seq, m.seq, m.body, gen_random_uuid(),
       now() - make_interval(mins => (6 - m.seq::int) * 10)
  from (values
    (1, 'a0000000-0000-4000-8000-000000000001'::uuid, 'Welcome to teamspace, everyone.'),
    (2, 'a0000000-0000-4000-8000-000000000002'::uuid, 'Thanks Arjun! Glad to be here.'),
    (3, 'a0000000-0000-4000-8000-000000000004'::uuid, 'Morning all. Standup at 10?'),
    (4, 'a0000000-0000-4000-8000-000000000001'::uuid, 'Yes, 10 works.'),
    (5, 'a0000000-0000-4000-8000-000000000002'::uuid, 'See you there.')
  ) as m(seq, author, body);

update public.channel set last_seq = 5 where id = 'c0000000-0000-4000-8000-000000000001';
