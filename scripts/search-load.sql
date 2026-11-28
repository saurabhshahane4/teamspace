-- NFR-Search load dataset (docs/plans/slice-10.md §3.5, ADR-0018): a workspace "Load" with
-- :users people, :channels channels and :messages messages. LOCAL ONLY, never staging.
-- Run through scripts/search-load.ts (`pnpm search:load seed`), which sets the variables:
--   users, channels, messages, syl (a text[] literal of syllables), password_hash.
-- Everything it makes carries ids in the `c1…` ranges below, so `clean` removes exactly it.
-- Afterwards run `supabase db reset`: the other test suites expect the seed's data alone.
--
-- Words are 3 syllables from a 10,000-word vocabulary picked with a skew (random()^3), so a few
-- words are in about half of all messages and most are rare, like real text.

\set ON_ERROR_STOP on
\timing on

set session_replication_role = replica;  -- no Realtime triggers per row, no FK checks: bulk load
set maintenance_work_mem = '512MB';

-- Workspace, people ---------------------------------------------------------------------------
-- user i: c1000000-0000-4000-8000-<i as 12 digits>; 1 admin, then members, the last 40 guests.
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, email_change, email_change_token_new, recovery_token
)
select '00000000-0000-0000-0000-000000000000',
       ('c1000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, 'authenticated', 'authenticated',
       'load-' || lpad(i::text, 4, '0') || '@load.test', :'password_hash', now(),
       '{"provider": "email", "providers": ["email"]}', '{}', now(), now(), '', '', '', ''
  from generate_series(1, :users) i;

insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id, u.id::text,
       jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true), 'email', now(), now(), now()
  from auth.users u where u.email like 'load-%@load.test';

insert into public.profile (id, display_name, avatar_color)
select ('c1000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
       (array['Asha','Bram','Chen','Dara','Esme','Farid','Gita','Hugo','Ines','Jonas','Kavya','Liam','Mina','Noor','Omar'])[1 + i % 15]
         || ' ' ||
       (array['Anand','Brooks','Castro','Dhillon','Evans','Fischer','Gupta','Haddad','Ito','Joshi','Khan','Lopez'])[1 + (i / 15) % 12]
         || ' ' || i,
       1 + i % 6
  from generate_series(1, :users) i;

insert into public.workspace (id, name, created_by)
values ('c1b00000-0000-4000-8000-000000000001', 'Load', 'c1000000-0000-4000-8000-000000000001');

insert into public.workspace_member (workspace_id, user_id, role)
select 'c1b00000-0000-4000-8000-000000000001',
       ('c1000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
       case when i = 1 then 'admin' when i > :users - 40 then 'guest' else 'member' end::public.workspace_role
  from generate_series(1, :users) i;

-- Channels: 70% public, 30% private ---------------------------------------------------------
insert into public.channel (id, workspace_id, name, visibility, created_by)
select ('c1c00000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
       'c1b00000-0000-4000-8000-000000000001', 'load-' || i,
       case when i % 10 < 7 then 'public' else 'private' end::public.channel_visibility,
       'c1000000-0000-4000-8000-000000000001'
  from generate_series(1, :channels) i;

-- Members and guests: every non-guest is in 15 random public channels and 5 random private ones;
-- a guest is in 3 channels. Person 2 (the measured member) is fixed to 15 + 5 as well.
insert into public.channel_member (channel_id, user_id, workspace_id)
select c.id, u.id, 'c1b00000-0000-4000-8000-000000000001'
  from (
    select ('c1000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid as id, i
      from generate_series(1, :users) i
  ) u
  join lateral (
    (select ch.id from public.channel ch
      where ch.workspace_id = 'c1b00000-0000-4000-8000-000000000001' and ch.visibility = 'public'
        and u.i <= :users - 40 and u.i > 0
      order by hashtext(ch.id::text || u.i::text) limit 15)
    union all
    (select ch.id from public.channel ch
      where ch.workspace_id = 'c1b00000-0000-4000-8000-000000000001' and ch.visibility = 'private'
        and u.i <= :users - 40
      order by hashtext(ch.id::text || u.i::text || 'p') limit 5)
    union all
    (select ch.id from public.channel ch
      where ch.workspace_id = 'c1b00000-0000-4000-8000-000000000001' and ch.visibility = 'private'
        and u.i > :users - 40
      order by hashtext(ch.id::text || u.i::text || 'g') limit 3)
  ) c(id) on true;

-- Messages -----------------------------------------------------------------------------------
-- word i = three syllables of base len(syl)
create function pg_temp.word(i int, syl text[]) returns text language sql immutable as $$
  select syl[1 + i % cardinality(syl)] || syl[1 + (i / cardinality(syl)) % cardinality(syl)]
         || syl[1 + (i / (cardinality(syl) * cardinality(syl))) % cardinality(syl)]
$$;
create function pg_temp.pick() returns int language sql volatile as $$
  select floor(10000 * power(random(), 3))::int
$$;

-- 200,000 six-word sentences; a message is two of them (12 words).
create temp table sentence on commit preserve rows as
select s.i,
       pg_temp.word(pg_temp.pick(), :'syl'::text[]) || ' ' || pg_temp.word(pg_temp.pick(), :'syl'::text[]) || ' ' ||
       pg_temp.word(pg_temp.pick(), :'syl'::text[]) || ' ' || pg_temp.word(pg_temp.pick(), :'syl'::text[]) || ' ' ||
       pg_temp.word(pg_temp.pick(), :'syl'::text[]) || ' ' || pg_temp.word(pg_temp.pick(), :'syl'::text[]) as text
  from generate_series(0, 199999) s(i);
create unique index on sentence (i);

-- Drop the index while loading (a bulk build afterwards is far faster), and time the build.
drop index if exists public.message_search_idx;

create temp table raw on commit preserve rows as
select g as n,
       -- channels are not equally busy: a few get most of the traffic
       1 + floor(:channels * power(random(), 2))::int as ch,
       1 + floor((:users - 40) * random())::int as author,
       now() - random() * interval '730 days' as at,
       floor(200000 * random())::int as s1,
       floor(200000 * random())::int as s2
  from generate_series(1, :messages) g;

insert into public.message (channel_id, author_id, seq, change_seq, body, client_msg_id, created_at)
select ('c1c00000-0000-4000-8000-' || lpad(r.ch::text, 12, '0'))::uuid,
       ('c1000000-0000-4000-8000-' || lpad(r.author::text, 12, '0'))::uuid,
       row_number() over (partition by r.ch order by r.at, r.n),
       row_number() over (partition by r.ch order by r.at, r.n),
       a.text || ' ' || b.text, gen_random_uuid(), r.at
  from raw r
  join sentence a on a.i = r.s1
  join sentence b on b.i = r.s2;
drop table raw;

-- Threads: 8% of the messages get one reply each, later in the same channel's numbering.
with parents as (
  select m.id, m.channel_id, m.created_at, m.author_id, m.body,
         row_number() over (partition by m.channel_id order by m.seq) as k
    from public.message m
   where m.parent_id is null and m.channel_id::text like 'c1c00000%' and random() < 0.08
), top as (
  select channel_id, max(seq) as top_seq from public.message
     where parent_id is null and channel_id::text like 'c1c00000%' group by channel_id
)
insert into public.message (channel_id, author_id, parent_id, seq, change_seq, body, client_msg_id, created_at)
select p.channel_id,
       ('c1000000-0000-4000-8000-' || lpad((1 + floor((:users - 40) * random()))::int::text, 12, '0'))::uuid,
       p.id, t.top_seq + p.k, t.top_seq + p.k,
       (select s.text from sentence s where s.i = abs(hashtext(p.id::text)) % 200000),
       gen_random_uuid(), p.created_at + interval '5 minutes'
  from parents p join top t using (channel_id);

update public.message par set reply_count = r.n, last_reply_at = r.last_at
  from (select parent_id, count(*) n, max(created_at) last_at from public.message
         where parent_id is not null and channel_id::text like 'c1c00000%' group by parent_id) r
 where par.id = r.parent_id;

update public.channel c set last_seq = m.top
  from (select channel_id, max(seq) top from public.message group by channel_id) m
 where c.id = m.channel_id and c.workspace_id = 'c1b00000-0000-4000-8000-000000000001';

-- Some deleted messages (their bodies are blanked, as delete_message does)
update public.message set deleted_at = now(), body = ''
 where channel_id::text like 'c1c00000%' and parent_id is null and reply_count = 0 and random() < 0.01;

reset session_replication_role;

-- The index, built once over the loaded rows.
create index message_search_idx on public.message using gin (to_tsvector('simple', body))
  where deleted_at is null;
analyze public.message;
analyze public.channel_member;
analyze public.channel;
analyze public.profile;
