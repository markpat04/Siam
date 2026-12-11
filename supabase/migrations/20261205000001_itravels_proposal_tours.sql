-- iTravels offers are prepared by staff after confirming seats by phone.
-- These internal proposal records must not create duplicate public tour pages.
create or replace function public.tour_publication_snapshot()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'slug', slug, 'published', published
  ) order by slug), '[]'::jsonb)
  from public.tours
  where published is not null and slug !~ '^itravels-[a-z0-9-]+$';
$$;
