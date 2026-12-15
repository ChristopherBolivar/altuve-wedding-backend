-- Move dates entered on the original Hero editor to Save the Date.
insert into public.wedding_content as target (section, content)
select 'saveTheDate', jsonb_build_object('calendarEndsAt', content->>'endsAt')
from public.wedding_content where section = 'hero' and coalesce(content->>'endsAt', '') <> ''
on conflict (section) do update
  set content = excluded.content || target.content;

update public.wedding_content
set content = content - 'endsAt' - 'location' - 'imageUrl'
where section = 'hero';
