-- Seed previously saved forms with the existing menu before publishing can change it.
update public.wedding_rsvp_form as forms
set draft = case when draft is not null and not draft ? 'mealOptions'
      then jsonb_set(draft, '{mealOptions}', to_jsonb(config.meals)) else draft end,
    published = case when published is not null and not published ? 'mealOptions'
      then jsonb_set(published, '{mealOptions}', to_jsonb(config.meals)) else published end
from public.wedding_settings as config
where forms.id and config.id;

update public.wedding_rsvp_form_versions as versions
set form = jsonb_set(form, '{mealOptions}', to_jsonb(config.meals))
from public.wedding_settings as config
where config.id and versions.form is not null and not versions.form ? 'mealOptions';

create or replace function public.wedding_save_rsvp_form(p_revision integer, p_draft jsonb, p_publish boolean)
returns jsonb language plpgsql set search_path = '' as $$
declare saved public.wedding_rsvp_form%rowtype;
begin
  update public.wedding_rsvp_form
    set draft = p_draft,
        revision = revision + 1,
        published = case when p_publish then p_draft else published end,
        published_revision = case when p_publish then revision + 1 else published_revision end
  where id and revision = p_revision
  returning * into saved;
  if not found then
    raise sqlstate 'PT409' using message = 'Another admin saved this form. Reload the builder to see their version.';
  end if;
  if p_publish then
    if jsonb_typeof(saved.published->'mealOptions') = 'array' then
      update public.wedding_settings
        set meals = array(select jsonb_array_elements_text(saved.published->'mealOptions'))
        where id;
    end if;
    insert into public.wedding_rsvp_form_versions (version, form) values (saved.published_revision, saved.published);
  end if;
  return jsonb_build_object('draft', saved.draft, 'published', saved.published,
    'revision', saved.revision, 'published_revision', saved.published_revision);
end;
$$;
