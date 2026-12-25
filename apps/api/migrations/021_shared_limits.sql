-- How often each route with a limit of its own was used from each address. Kept here so that a restart does not reset it and several API processes share it.
-- The key is a hash of the route and the address. The table is not logged: after a crash of the database it starts empty, which is harmless.
create unlogged table request_counts (key text primary key, n int not null, ends_at timestamptz not null);
create index on request_counts (ends_at);
-- Nobody reads or writes it directly. The function below is the only way.
alter table request_counts enable row level security;

create function count_request(k text, ms int) returns table (n int, seconds int) language sql security definer set search_path = public, pg_temp as $$
  insert into request_counts as c (key, n, ends_at) values (k, 1, clock_timestamp() + ms * interval '1 millisecond')
  on conflict (key) do update set n = case when c.ends_at <= clock_timestamp() then 1 else c.n + 1 end, ends_at = case when c.ends_at <= clock_timestamp() then excluded.ends_at else c.ends_at end
  returning c.n, greatest(ceil(extract(epoch from c.ends_at - clock_timestamp())), 1)::int
$$;
revoke execute on function count_request(text, int) from public;
grant execute on function count_request(text, int) to auxzon_app;

create or replace function sweep() returns void language sql security definer set search_path = public, pg_temp as $$
  delete from sessions where expires_at < now() or last_seen_at < now() - interval '1 day';
  delete from email_tokens where expires_at < now() - case when purpose = 'invite' then interval '30 days' else interval '1 hour' end;
  delete from known_devices where last_used_at < now() - interval '180 days';
  delete from request_counts where ends_at < now();
$$;
