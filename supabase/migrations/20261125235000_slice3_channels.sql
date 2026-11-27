-- Slice 3: channels (docs/plans/slice-3.md PR 2; docs/data-model.md §4.4, §5; ADR-0004, ADR-0005).
-- create_channel and update_channel_topic. Write functions return { ok: false, code } instead of
-- raising (ADR-0004); a created channel is audited in the same transaction.

-- AC-05, AC-35: a member or admin creates a channel and becomes its only member.
create function public.create_channel(
  p_actor uuid,
  p_workspace uuid,
  p_name text,
  p_visibility text,
  p_topic text default null,
  p_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.workspace_role;
  v_name text := lower(btrim(coalesce(p_name, '')));
  v_topic text := nullif(btrim(coalesce(p_topic, '')), '');
  v_id uuid;
begin
  select role into v_role
    from public.workspace_member
   where workspace_id = p_workspace and user_id = p_actor;
  -- PRD §2.2 and Q1: guests can't create channels; outsiders can't either.
  if v_role is null or v_role = 'guest' then
    return jsonb_build_object('ok', false, 'code', 'forbidden_role');
  end if;

  -- AC-35: names are stored lowercase, so uniqueness ignores case (Q-S3-1).
  if v_name !~ '^[a-z0-9_-]{1,80}$'
     or p_visibility is null or p_visibility not in ('public', 'private')
     or char_length(coalesce(v_topic, '')) > 250 then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;

  -- Serialise creates per workspace so the cap and the name check can't race.
  perform 1 from public.workspace where id = p_workspace for update;

  -- The unique constraint covers deleted channels too (Q-S3-4).
  if exists (select 1 from public.channel where workspace_id = p_workspace and name = v_name) then
    return jsonb_build_object('ok', false, 'code', 'channel_name_taken');
  end if;
  -- BRD §8: at most 200 live channels per workspace.
  if (select count(*) from public.channel where workspace_id = p_workspace and deleted_at is null) >= 200 then
    return jsonb_build_object('ok', false, 'code', 'limit_reached');
  end if;

  insert into public.channel (workspace_id, name, visibility, topic, created_by)
  values (p_workspace, v_name, p_visibility::public.channel_visibility, v_topic, p_actor)
  returning id into v_id;

  -- added_by is null: the creator joined themselves (data-model §4.5).
  insert into public.channel_member (channel_id, user_id, workspace_id)
  values (v_id, p_actor, p_workspace);

  insert into public.audit_event (workspace_id, actor_id, action, outcome, target_type, target_id, channel_id, request_id)
  values (p_workspace, p_actor, 'channel.created', 'allowed', 'channel', v_id, v_id, p_request_id);

  return jsonb_build_object('ok', true, 'channel', private.channel_view(p_actor, v_id));
end;
$$;

-- AC-11: a channel member sets or clears the topic. Guests are refused until Q-S3-2 is answered.
create function public.update_channel_topic(p_actor uuid, p_channel uuid, p_topic text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_channel public.channel%rowtype;
  v_role public.workspace_role;
  v_topic text := nullif(btrim(coalesce(p_topic, '')), '');
begin
  select * into v_channel from public.channel where id = p_channel and deleted_at is null for update;
  -- A guest or outsider who can't see the channel learns nothing (AC-37, ADR-0004 A12).
  if not found or private.channel_view(p_actor, p_channel) is null then
    return jsonb_build_object('ok', false, 'code', 'channel_not_found');
  end if;

  if not exists (select 1 from public.channel_member where channel_id = p_channel and user_id = p_actor) then
    return jsonb_build_object('ok', false, 'code', 'not_a_member');
  end if;

  select role into v_role
    from public.workspace_member
   where workspace_id = v_channel.workspace_id and user_id = p_actor;
  if v_role = 'guest' then
    return jsonb_build_object('ok', false, 'code', 'forbidden_role');
  end if;

  if char_length(coalesce(v_topic, '')) > 250 then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;

  update public.channel set topic = v_topic where id = p_channel;

  return jsonb_build_object('ok', true, 'channel', private.channel_view(p_actor, p_channel));
end;
$$;

revoke all on function public.create_channel(uuid, uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function public.update_channel_topic(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.create_channel(uuid, uuid, text, text, text, text) to service_role;
grant execute on function public.update_channel_topic(uuid, uuid, text) to service_role;
