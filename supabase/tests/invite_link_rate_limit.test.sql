-- Invitation emails through one invite link: 100 per link per hour (ADR-0030, superseding the 20 in
-- ADR-0022), still inside the workspace's 100 invitations per hour (docs/api.md §5). AC-76.
-- Own file: it fills the workspace's hourly invitation budget, which would starve invite_links.test.sql.
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

create temp table ids on commit drop as select
  'a0000000-0000-4000-8000-000000000001'::uuid as arjun,
  'c0000000-0000-4000-8000-000000000001'::uuid as general;

create temp table made on commit drop as
select public.create_invite_link((select arjun from ids), (select general from ids), 'member', 7, null,
  sha256('il-rate'::bytea), 'req-rate-1') as res;
select is((select res ->> 'ok' from made), 'true', 'set-up · Arjun creates a member link to #general');

-- Requests 1 to 20: the old limit would have stopped at 20.
create temp table first20 on commit drop as
select n, public.request_link_invitation(sha256('il-rate'::bytea), format('rate-%s@example.test', n),
  sha256(format('inv-rate-%s', n)::bytea), null) as res
from generate_series(1, 20) n;
select is((select count(*) from first20 where res ->> 'send' = 'true'), 20::bigint,
  'AC-76 · the first 20 link requests each send an invitation');

select is(public.request_link_invitation(sha256('il-rate'::bytea), 'rate-21@example.test',
  sha256('inv-rate-21'::bytea), null) ->> 'send', 'true',
  'AC-76 · the 21st link request in an hour still sends (limit is 100 per link, not 20)');

-- Requests 22 to 100.
create temp table rest on commit drop as
select n, public.request_link_invitation(sha256('il-rate'::bytea), format('rate-%s@example.test', n),
  sha256(format('inv-rate-%s', n)::bytea), null) as res
from generate_series(22, 100) n;
select is((select count(*) from rest where res ->> 'send' = 'true'), 79::bigint,
  'AC-76 · requests 22 to 100 through one link all send');

select is(public.request_link_invitation(sha256('il-rate'::bytea), 'rate-101@example.test',
  sha256('inv-rate-101'::bytea), null) ->> 'code', 'rate_limited',
  'AC-76 · the 101st link request in an hour gets rate_limited');

select * from finish();
rollback;
