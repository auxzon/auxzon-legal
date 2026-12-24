-- Wrong passwords from a stranger used to lock out the owner of the account as well. A browser where someone has fully signed in is now
-- remembered, and has a count of its own. Only the hash of its token is kept. Wrong two-step codes are counted apart from wrong passwords.
create table known_devices (
  token_hash text not null, user_id uuid not null references users on delete cascade, failed_count int not null default 0, locked_until timestamptz,
  created_at timestamptz not null default now(), last_used_at timestamptz not null default now(), primary key (token_hash, user_id));
create index on known_devices (user_id, last_used_at);
alter table known_devices enable row level security;
grant select, insert, update, delete on known_devices to auxzon_auth;
create policy auth_all on known_devices to auxzon_auth using (true) with check (true);

alter table users add column code_failed int not null default 0, add column code_locked_until timestamptz;

create or replace function sweep() returns void language sql security definer set search_path = public, pg_temp as $$
  delete from sessions where expires_at < now() or last_seen_at < now() - interval '1 day';
  delete from email_tokens where expires_at < now() - case when purpose = 'invite' then interval '30 days' else interval '1 hour' end;
  delete from known_devices where last_used_at < now() - interval '180 days';
$$;

-- For the health page of our own team. Numbers only: no firm, case or person.
create function work_health(staff uuid) returns table (waiting int, oldest_minutes int, running int, failed int, last_backup timestamptz) language sql stable security definer set search_path = public, pg_temp as $$
  select count(*) filter (where j.status = 'queued')::int, coalesce(floor(extract(epoch from now() - min(j.created_at) filter (where j.status = 'queued')) / 60), 0)::int,
    count(*) filter (where j.status = 'running')::int, count(*) filter (where j.status = 'failed' and j.created_at > now() - interval '1 day')::int, (select at from last_done where what = 'backup')
  from jobs j where is_staff(staff) and (j.status in ('queued', 'running') or j.created_at > now() - interval '1 day')
  having is_staff(staff)
$$;
grant execute on function work_health(uuid) to auxzon_auth;
