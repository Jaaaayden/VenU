-- Guest demo matching against the seeded fake volunteers. Guest requests and chats remain local.
-- Only the privacy-safe volunteer fields and an approximate distance are returned.

create table if not exists public.demo_volunteer_locations (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  location_label text not null,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180)
);

alter table public.demo_volunteer_locations enable row level security;
revoke all on public.demo_volunteer_locations from anon, authenticated;

create or replace function public.find_demo_volunteers(
  p_latitude double precision,
  p_longitude double precision,
  p_help_types text[],
  p_language text,
  p_gender_preference text,
  p_age_preference text
)
returns table (
  volunteer_id uuid,
  first_name text,
  languages text[],
  trainings text[],
  distance_meters integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_latitude is null or p_latitude not between -90 and 90
     or p_longitude is null or p_longitude not between -180 and 180
     or coalesce(cardinality(p_help_types), 0) not between 1 and 6
     or not (p_help_types <@ array['physical','directions','language','quiet','lost','other']::text[])
     or p_language is null or char_length(p_language) not between 2 and 12
     or p_gender_preference is null or p_gender_preference not in ('none','woman','man')
     or p_age_preference is null or p_age_preference not in ('any','under_40','40_plus')
  then
    raise exception 'invalid_demo_volunteer_search' using errcode = '22023';
  end if;

  return query
  select
    p.id,
    p.first_name,
    p.languages,
    p.trainings,
    round(distance_calc.meters)::integer
  from public.profiles as p
  join public.demo_volunteer_locations as loc on loc.user_id = p.id
  cross join lateral (
    select 6371000.0 * 2 * asin(sqrt(least(1.0,
      power(sin(radians(loc.latitude - p_latitude) / 2), 2)
      + cos(radians(p_latitude)) * cos(radians(loc.latitude))
      * power(sin(radians(loc.longitude - p_longitude) / 2), 2)
    ))) as meters
  ) as distance_calc
  where p.role = 'volunteer'
    and distance_calc.meters <= 8046.72
    and (p_gender_preference = 'none' or p.gender = p_gender_preference)
    and (p_age_preference = 'any' or p.age_band = p_age_preference)
    and not exists (
      select 1
      from unnest(p_help_types) as requested(help_type)
      where (requested.help_type = 'physical' and not (p.trainings && array['wheelchair','first_aid']::text[]))
         or (requested.help_type = 'directions' and not ('sighted_guide' = any(p.trainings)))
         or (requested.help_type = 'quiet' and not ('mental_health' = any(p.trainings)))
    )
  order by (p_language = any(p.languages)) desc, distance_calc.meters, p.id
  limit 10;
end;
$$;

revoke all on function public.find_demo_volunteers(double precision, double precision, text[], text, text, text) from public;
grant execute on function public.find_demo_volunteers(double precision, double precision, text[], text, text, text) to anon, authenticated;
