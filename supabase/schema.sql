create table if not exists public.station_state (
  id text primary key check (id = 'main'),
  track_id text,
  audio_url text,
  artist text,
  schedule_key text,
  started_at timestamptz,
  is_on_air boolean not null default true,
  updated_at timestamptz not null default now()
);

insert into public.station_state (id)
values ('main')
on conflict (id) do nothing;

create table if not exists public.track_history (
  id bigint generated always as identity primary key,
  track_id text not null,
  artist text not null,
  artist_key text generated always as (lower(trim(artist))) stored,
  played_at timestamptz not null default now()
);

create index if not exists track_history_track_played_idx
  on public.track_history (track_id, played_at desc);
create index if not exists track_history_artist_played_idx
  on public.track_history (artist_key, played_at desc);

create table if not exists public.station_advance_lock (
  id text primary key check (id = 'main'),
  claim_token uuid,
  claimed_until timestamptz
);

insert into public.station_advance_lock (id)
values ('main')
on conflict (id) do nothing;

alter table public.station_state enable row level security;
alter table public.track_history enable row level security;
alter table public.station_advance_lock enable row level security;

grant select on public.station_state to anon, authenticated, service_role;
revoke all on public.track_history from anon, authenticated;
revoke all on public.station_advance_lock from public, anon, authenticated;

drop policy if exists "Public can read station state" on public.station_state;
create policy "Public can read station state"
  on public.station_state for select
  to anon, authenticated
  using (true);

create or replace function public.claim_station_advance(
  p_expected_track_id text,
  p_expected_started_at timestamptz,
  p_claim_token uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  station public.station_state%rowtype;
  claim public.station_advance_lock%rowtype;
begin
  select * into station
  from public.station_state
  where id = 'main'
  for update;

  if not found then
    raise exception 'Station state has not been initialized';
  end if;

  select * into claim
  from public.station_advance_lock
  where id = 'main'
  for update;

  if not found then
    raise exception 'Station advance lock has not been initialized';
  end if;

  if station.track_id is distinct from p_expected_track_id
     or station.started_at is distinct from p_expected_started_at
     or claim.claimed_until > clock_timestamp() then
    return jsonb_build_object('claimed', false, 'state', to_jsonb(station));
  end if;

  update public.station_advance_lock
  set claim_token = p_claim_token,
      claimed_until = clock_timestamp() + interval '60 seconds'
  where id = 'main';

  return jsonb_build_object('claimed', true, 'state', to_jsonb(station));
end;
$$;

create or replace function public.release_station_advance(p_claim_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  station public.station_state%rowtype;
begin
  update public.station_advance_lock
  set claim_token = null,
      claimed_until = null
  where id = 'main'
    and claim_token = p_claim_token;

  select * into station from public.station_state where id = 'main';
  return to_jsonb(station);
end;
$$;

create or replace function public.advance_station(
  p_candidates jsonb,
  p_expected_track_id text,
  p_expected_started_at timestamptz,
  p_claim_token uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  station public.station_state%rowtype;
  claim public.station_advance_lock%rowtype;
  candidate jsonb;
  candidate_id text;
  candidate_artist text;
  candidate_artist_key text;
begin
  select * into station
  from public.station_state
  where id = 'main'
  for update;

  if not found then
    raise exception 'Station state has not been initialized';
  end if;

  select * into claim
  from public.station_advance_lock
  where id = 'main'
  for update;

  if station.track_id is distinct from p_expected_track_id
     or station.started_at is distinct from p_expected_started_at then
    return to_jsonb(station);
  end if;
  if claim.claim_token is distinct from p_claim_token
     or claim.claimed_until < clock_timestamp() then
    return to_jsonb(station);
  end if;

  for candidate in
    select value
    from jsonb_array_elements(coalesce(p_candidates, '[]'::jsonb))
    order by random()
  loop
    candidate_id := candidate->>'id';
    candidate_artist := candidate->>'artist';
    candidate_artist_key := lower(trim(candidate_artist));

    if candidate_id is null
       or coalesce(candidate_artist_key, '') = ''
       or coalesce(candidate->>'url', '') not like 'https://%' then
      continue;
    end if;

    if exists (
      select 1 from public.track_history
      where track_id = candidate_id and played_at > now() - interval '7 days'
    ) then
      continue;
    end if;

    if candidate_artist_key = (
      select artist_key
      from public.track_history
      order by played_at desc
      limit 1
    ) then
      continue;
    end if;

    if (
      select count(*) from public.track_history
      where artist_key = candidate_artist_key and played_at > now() - interval '1 hour'
    ) >= 2 then
      continue;
    end if;

    insert into public.track_history (track_id, artist)
    values (candidate_id, candidate_artist);

    update public.station_state
    set track_id = candidate_id,
        audio_url = candidate->>'url',
        artist = candidate_artist,
        schedule_key = candidate->>'schedule_key',
        started_at = clock_timestamp(),
        is_on_air = true,
        updated_at = clock_timestamp()
    where id = 'main'
    returning * into station;

    update public.station_advance_lock
    set claim_token = null,
        claimed_until = null
    where id = 'main';
    return to_jsonb(station);
  end loop;

  update public.station_advance_lock
  set claim_token = null,
      claimed_until = null
  where id = 'main';
  return to_jsonb(station);
end;
$$;

revoke all on function public.claim_station_advance(text, timestamptz, uuid) from public, anon, authenticated;
revoke all on function public.release_station_advance(uuid) from public, anon, authenticated;
revoke all on function public.advance_station(jsonb, text, timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.claim_station_advance(text, timestamptz, uuid) to service_role;
grant execute on function public.release_station_advance(uuid) to service_role;
grant execute on function public.advance_station(jsonb, text, timestamptz, uuid) to service_role;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'station_state'
  ) then
    alter publication supabase_realtime add table public.station_state;
  end if;
end;
$$;
