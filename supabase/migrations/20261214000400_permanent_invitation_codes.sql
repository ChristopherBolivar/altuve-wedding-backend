drop function public.wedding_update_invitation(integer, text, boolean, text);

create function public.wedding_update_invitation(p_id integer, p_name text, p_archived boolean)
returns jsonb language plpgsql set search_path = '' as $$
begin
  update public.invitations set name = coalesce(p_name, name), archived = coalesce(p_archived, archived)
    where id = p_id;
  if p_name is not null and (select count(*) from public.guests where invitation_id = p_id and not plus_one) = 1 then
    update public.guests set name = p_name where invitation_id = p_id and not plus_one;
  end if;
  return public.wedding_invitation_snapshot(p_id);
end;
$$;

revoke execute on function public.wedding_update_invitation(integer,text,boolean) from public, anon, authenticated;
grant execute on function public.wedding_update_invitation(integer,text,boolean) to service_role;
