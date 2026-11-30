-- Slice 12 · the cap on waiting uploads reclaims the person's own stale ones first (Q-S12-6).
-- Thirty unattached uploads is the cap (ADR-0020), but a person who dropped files into a composer
-- and walked away would otherwise be locked out for a day. When the cap is reached, this person's
-- unattached uploads older than an hour are discarded (their objects queued for removal, as the
-- sweep does) and the count is taken again; only 30 uploads from the last hour refuse a new one.
-- create_attachment is replaced as a whole; nothing else changes. Expand only.

create or replace function public.create_attachment(
  p_actor uuid, p_channel uuid, p_name text, p_size bigint, p_declared_type text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_channel public.channel%rowtype;
  v_role public.workspace_role;
  v_row public.attachment%rowtype;
  v_id uuid := gen_random_uuid();
begin
  select * into v_channel from public.channel where id = p_channel and deleted_at is null;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'channel_not_found');
  end if;
  if not exists (select 1 from public.channel_member where channel_id = p_channel and user_id = p_actor) then
    select role into v_role from public.workspace_member
     where workspace_id = v_channel.workspace_id and user_id = p_actor;
    if v_role is null or v_role = 'guest' or v_channel.kind <> 'channel' then
      return jsonb_build_object('ok', false, 'code', 'channel_not_found');
    end if;
    return jsonb_build_object('ok', false, 'code', 'not_a_member');
  end if;

  if p_name is null or char_length(p_name) not between 1 and 255 or p_name ~ '[\x00-\x1f/\\]'
     or p_size is null or p_size < 1 then
    return jsonb_build_object('ok', false, 'code', 'validation_failed');
  end if;
  if p_size > 26214400 then
    return jsonb_build_object('ok', false, 'code', 'file_too_large');
  end if;

  if (select count(*) from public.attachment where uploader_id = p_actor and status <> 'attached') >= 30 then
    with stale as (
      delete from public.attachment
       where uploader_id = p_actor and status <> 'attached' and created_at <= now() - interval '1 hour'
      returning storage_path
    )
    insert into public.attachment_cleanup (storage_path) select storage_path from stale on conflict do nothing;
    if (select count(*) from public.attachment where uploader_id = p_actor and status <> 'attached') >= 30 then
      return jsonb_build_object('ok', false, 'code', 'limit_reached');
    end if;
  end if;

  insert into public.attachment (id, workspace_id, channel_id, uploader_id, name, size_bytes, declared_type, storage_path)
  values (v_id, v_channel.workspace_id, p_channel, p_actor, p_name, p_size,
          left(coalesce(p_declared_type, ''), 255),
          v_channel.workspace_id || '/' || p_channel || '/' || v_id)
  returning * into v_row;
  return jsonb_build_object('ok', true, 'attachment', private.attachment_json(v_row));
end;
$$;
-- create or replace keeps the existing grants (service_role only).
