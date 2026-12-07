-- When a tour's public content last changed, so the sitemap can give search engines a real lastmod.
alter table public.tours add column published_at timestamptz;
update public.tours set published_at = updated_at where published is not null;
grant select(published_at) on public.tours to service_role;

create function public.stamp_tour_publication()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.published is null then
    new.published_at := null;
  elsif tg_op = 'INSERT' or new.published is distinct from old.published then
    new.published_at := now();
  end if;
  return new;
end;
$$;

create trigger stamp_tour_publication
before insert or update on public.tours
for each row execute function public.stamp_tour_publication();

create or replace function public.tour_publication_snapshot()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'slug', slug, 'published', published, 'publishedAt', published_at
  ) order by slug), '[]'::jsonb)
  from public.tours
  where published is not null and slug !~ '^itravels-[a-z0-9-]+$';
$$;
