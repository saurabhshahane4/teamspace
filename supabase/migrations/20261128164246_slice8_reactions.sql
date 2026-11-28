-- Slice 8 · reactions (docs/plans/slice-8.md §3.1; docs/data-model.md §4.7a, §5, §6, §7.2; AC-46).
-- The table ships with its RLS, grants and pgTAP (security rule 2). Write functions return
-- { ok: false, code } instead of raising (ADR-0004). The event carries ids only (security rule 3).

create table public.reaction (
  message_id uuid not null references public.message (id) on delete cascade, -- AC-46
  user_id uuid not null references public.profile (id) on delete cascade, -- AC-46
  emoji text not null check (char_length(emoji) between 1 and 32), -- Q-S8-3: the API checks it is one emoji
  -- Copied from the message so RLS is one helper call, as message_mention does (Q-S8-1).
  channel_id uuid not null references public.channel (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);

-- The per-message read the client batches, and "at most 20 distinct emoji" (Q-S8-3).
create index reaction_message_idx on public.reaction (message_id, created_at);

alter table public.reaction enable row level security;

revoke all on table public.reaction from anon, authenticated;
grant select on table public.reaction to authenticated;

-- data-model §6: whoever can read the channel reads who reacted (Q-S8-16).
create policy reaction_select on public.reaction
  for select to authenticated
  using (private.can_read_channel(channel_id));

-- AC-46 (Q-S8-2): anyone who can post where the message is, which is a channel member of any
-- role, may react. A caller who can't read the channel may not learn the message exists (AC-37).
create function private.reaction_target(p_actor uuid, p_message uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_channel uuid;
begin
  select m.channel_id into v_channel
    from public.message m
   where m.id = p_message and m.deleted_at is null; -- Q-S8-7
  if v_channel is null or not private.actor_can_read_channel(p_actor, v_channel) then
    return jsonb_build_object('ok', false, 'code', 'message_not_found');
  end if;
  if not exists (
    select 1 from public.channel_member cm where cm.channel_id = v_channel and cm.user_id = p_actor
  ) then
    return jsonb_build_object('ok', false, 'code', 'not_a_member');
  end if;
  return jsonb_build_object('ok', true, 'channelId', v_channel);
end;
$$;

revoke all on function private.reaction_target(uuid, uuid) from public, anon, authenticated;

-- AC-46: adds the actor's reaction. Idempotent: `changed` is false when it was already there.
create function public.add_reaction(p_actor uuid, p_message uuid, p_emoji text, p_request_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target jsonb;
  v_rows integer;
begin
  v_target := private.reaction_target(p_actor, p_message);
  if not (v_target ->> 'ok')::boolean then
    return v_target;
  end if;
  if p_emoji is null or char_length(p_emoji) not between 1 and 32 then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;

  -- One writer at a time per message, so the 20-emoji cap can't be passed by two at once.
  perform pg_advisory_xact_lock(hashtextextended(p_message::text, 8));

  if not exists (select 1 from public.reaction where message_id = p_message and emoji = p_emoji)
     and (select count(distinct emoji) from public.reaction where message_id = p_message) >= 20 then
    return jsonb_build_object('ok', false, 'code', 'limit_reached');
  end if;

  insert into public.reaction (message_id, user_id, emoji, channel_id)
  values (p_message, p_actor, p_emoji, (v_target ->> 'channelId')::uuid)
  on conflict do nothing;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('ok', true, 'changed', v_rows > 0);
end;
$$;

-- AC-46: removes the actor's own reaction. Idempotent.
create function public.remove_reaction(p_actor uuid, p_message uuid, p_emoji text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target jsonb;
  v_rows integer;
begin
  v_target := private.reaction_target(p_actor, p_message);
  if not (v_target ->> 'ok')::boolean then
    return v_target;
  end if;
  delete from public.reaction
   where message_id = p_message and user_id = p_actor and emoji = p_emoji;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('ok', true, 'changed', v_rows > 0);
end;
$$;

revoke all on function public.add_reaction(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.remove_reaction(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.add_reaction(uuid, uuid, text, text) to service_role;
grant execute on function public.remove_reaction(uuid, uuid, text) to service_role;

-- data-model §7.2: reaction.changed on channel:{channel_id}, ids only (Q-S8-5). Clients reread that
-- message's reactions under RLS.
create function private.reaction_changed_broadcast()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_message uuid;
  v_channel uuid;
begin
  if tg_op = 'DELETE' then
    v_message := old.message_id;
    v_channel := old.channel_id;
  else
    v_message := new.message_id;
    v_channel := new.channel_id;
  end if;
  perform realtime.send(
    jsonb_build_object('type', 'reaction.changed', 'messageId', v_message, 'v', 1),
    'reaction.changed',
    'channel:' || v_channel::text,
    true
  );
  return null;
end;
$$;

revoke all on function private.reaction_changed_broadcast() from public, anon, authenticated;

create trigger reaction_changed_broadcast
  after insert or delete on public.reaction
  for each row execute function private.reaction_changed_broadcast();
