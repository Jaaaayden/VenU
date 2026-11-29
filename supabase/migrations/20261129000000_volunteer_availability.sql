-- Busy and Off on the server, not only in the app. Review before applying:
--   supabase db push   (or paste into the SQL editor)
--
-- 20261118020000_volunteer_settings_verified.sql added profiles.availability (Free / Busy / Off) and
-- said matching should only offer requests to volunteers on Free, but neither function checked it:
-- a volunteer on Busy still got open requests from open_help_requests() and could accept one by
-- calling accept_help_request() directly (the app only hid the list).
--
-- 1. open_help_requests() lists nothing unless the caller's own profile is on 'free'. Security
--    invoker as before: the caller reads only their own profiles row (the "read own profile" policy).
-- 2. accept_help_request() raises 'not_available' for a volunteer on Busy or Off (the app says
--    "Switch to Free to accept requests"), after the existing not_a_volunteer / not_verified checks.
--
-- Both bodies are otherwise unchanged from 20261117010000 (open) and 20261118020000 (accept); the
-- live definitions matched those files on 2026-11-29. Matches scripts/mock-supabase.mjs.

-- 1. The open list, for volunteers on Free only.
create or replace function public.open_help_requests()
  returns table (
    id uuid, visitor_id uuid, visitor_name text, venue_id text, spot text, help_types text[], note text,
    "language" text, status text, volunteer_id uuid, volunteer_name text, volunteer_languages text[],
    volunteer_trainings text[], closed_by uuid, created_at timestamptz, opened_at timestamptz,
    matched_at timestamptz, closed_at timestamptz, age_seconds integer
  )
  language sql stable security invoker set search_path = '' as $$
  select r.id, r.visitor_id, r.visitor_name, r.venue_id, r.spot, r.help_types, r.note, r.language, r.status,
         r.volunteer_id, r.volunteer_name, r.volunteer_languages, r.volunteer_trainings, r.closed_by,
         r.created_at, r.opened_at, r.matched_at, r.closed_at,
         floor(extract(epoch from now() - r.opened_at))::integer
    from public.help_requests r
   where r.status = 'open' and r.opened_at between now() - interval '5 minutes' and now()
     and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.availability = 'free')
   order by r.opened_at desc
   limit 20;
$$;

-- create or replace keeps the existing grants; restated so this file says who may call it.
revoke all on function public.open_help_requests() from public, anon;
grant execute on function public.open_help_requests() to authenticated;

-- 2. Accept: as in 20261118020000, plus the availability check. Raises
--   'not_available'    this volunteer is on Busy or Off
-- and the earlier 'not_a_volunteer', 'not_verified', 'already_helping', 'already_taken', 'request_closed'.
create or replace function public.accept_help_request(p_request_id uuid) returns public.help_requests
  language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  vol public.profiles;
  accepted public.help_requests;
begin
  select * into vol from public.profiles p where p.id = me and p.role = 'volunteer';
  if not found then
    raise exception 'not_a_volunteer' using errcode = '42501';
  end if;

  if not vol.verified then
    raise exception 'not_verified' using errcode = '42501';
  end if;

  if vol.availability <> 'free' then
    raise exception 'not_available' using errcode = '42501';
  end if;

  if exists (select 1 from public.help_requests r where r.volunteer_id = me and r.status = 'matched') then
    raise exception 'already_helping' using errcode = 'P0001';
  end if;

  begin
    update public.help_requests r
       set status = 'matched',
           volunteer_id = me,
           volunteer_name = vol.first_name,
           volunteer_languages = array[vol.main_language] || array_remove(vol.languages, vol.main_language),
           volunteer_trainings = vol.trainings,
           matched_at = now()
     where r.id = p_request_id and r.status = 'open' and r.visitor_id <> me
     returning * into accepted;
  exception when unique_violation then
    -- help_requests_one_per_volunteer: this volunteer's other Accept landed first.
    raise exception 'already_helping' using errcode = 'P0001';
  end;

  if accepted.id is null then
    if exists (select 1 from public.help_requests r where r.id = p_request_id and r.status in ('open', 'matched')) then
      raise exception 'already_taken' using errcode = 'P0001';
    end if;
    raise exception 'request_closed' using errcode = 'P0001';
  end if;
  return accepted;
end;
$$;

revoke all on function public.accept_help_request(uuid) from public, anon;
grant execute on function public.accept_help_request(uuid) to authenticated;
