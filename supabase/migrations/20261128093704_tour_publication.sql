create function public.can_manage_tours()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(
    auth.uid() is not null
    and auth.jwt()->>'aal' = 'aal2'
    and auth.jwt()->'app_metadata'->>'siam_role' = 'staff',
    false
  );
$$;

revoke all on function public.can_manage_tours() from public;
grant execute on function public.can_manage_tours() to authenticated;

create function public.valid_tour_publication(content jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  locale text;
  field text;
  photo jsonb;
  image_url_pattern constant text := '^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?([/?#][^[:space:],]*)?$';
begin
  foreach locale in array array['th', 'en'] loop
    foreach field in array array[
      'title', 'destination', 'description', 'itinerary', 'pickup',
      'inclusions', 'cancellation', 'seoTitle', 'seoDescription'
    ] loop
      if jsonb_typeof(content->locale->field) is distinct from 'string'
        or length(btrim(content->locale->>field, E' \t\n\r')) = 0 then
        return false;
      end if;
    end loop;
  end loop;
  if jsonb_typeof(content->'photos') is distinct from 'array' then
    return false;
  end if;
  if jsonb_array_length(content->'photos') not between 1 and 6 then
    return false;
  end if;
  for photo in select value from jsonb_array_elements(content->'photos') loop
    if jsonb_typeof(photo->'url') is distinct from 'string'
      or photo->>'url' !~* image_url_pattern then
      return false;
    end if;
    if photo ? 'smallUrl' and (
      jsonb_typeof(photo->'smallUrl') is distinct from 'string'
      or photo->>'smallUrl' !~* image_url_pattern
    ) then
      return false;
    end if;
    foreach locale in array array['th', 'en'] loop
      if jsonb_typeof(photo->'alt'->locale) is distinct from 'string'
        or length(btrim(photo->'alt'->>locale, E' \t\n\r')) = 0 then
        return false;
      end if;
    end loop;
  end loop;
  return true;
end;
$$;

create table public.tours (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null check (length(slug) <= 80 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  draft jsonb not null default '{}' check (jsonb_typeof(draft) = 'object'),
  published jsonb check (published is null or public.valid_tour_publication(published)),
  revision integer not null default 1,
  updated_at timestamptz not null default now()
);

create function public.advance_tour_revision()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.revision := old.revision + 1;
  new.updated_at := now();
  return new;
end;
$$;

create trigger advance_tour_revision
before update on public.tours
for each row execute function public.advance_tour_revision();

alter table public.tours enable row level security;
revoke all on public.tours from public, anon, authenticated;
grant select, insert(slug, draft, published), update(draft, published) on public.tours to authenticated;
grant select(id, slug, published) on public.tours to service_role;

create policy staff_read_tours on public.tours
for select to authenticated using ((select public.can_manage_tours()));
create policy staff_create_tours on public.tours
for insert to authenticated with check ((select public.can_manage_tours()));
create policy staff_update_tours on public.tours
for update to authenticated using ((select public.can_manage_tours()))
with check ((select public.can_manage_tours()));


create function public.tour_publication_snapshot()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'slug', slug, 'published', published
  ) order by slug), '[]'::jsonb)
  from public.tours
  where published is not null;
$$;

revoke all on function public.tour_publication_snapshot() from public, anon, authenticated;
grant execute on function public.tour_publication_snapshot() to service_role;
