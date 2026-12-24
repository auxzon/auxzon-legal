-- What each firm's AI work costs, and a monthly allowance. Amounts are millionths of a US dollar, which is what the AI service charges in.
alter table firms add column ai_allowance bigint not null default 10000000 check (ai_allowance between 0 and 10000000000);  -- 10 dollars a month. Only our support team changes it

-- One row for each request to the AI service. It names no case, paper or person, so it stays when a case is deleted.
create table ai_usage (
  firm_id uuid not null references firms on delete cascade,
  at timestamptz not null default now(),
  job uuid not null,                -- only to count a job of several requests once
  kind text not null,
  model text not null,
  tokens_in bigint not null check (tokens_in >= 0),
  tokens_out bigint not null check (tokens_out >= 0),
  cost bigint not null check (cost >= 0)  -- at the prices set on the server that day
);
create index on ai_usage (firm_id, at);
-- Warnings already sent, so that each goes out once a month.
create table ai_notices (firm_id uuid not null references firms on delete cascade, month date not null, level int not null check (level in (80, 100)), primary key (firm_id, month, level));
-- Nobody reads or writes these directly. The functions below are the only way.
alter table ai_usage enable row level security;
alter table ai_notices enable row level security;

create function india_month(d timestamptz) returns date language sql stable as $$ select date_trunc('month', d at time zone 'Asia/Kolkata')::date $$;
create function ai_spent(f uuid) returns bigint language sql stable security definer set search_path = public, pg_temp as
  $$ select coalesce(sum(cost), 0)::bigint from ai_usage where firm_id = f and at >= india_month(now())::timestamp at time zone 'Asia/Kolkata' $$;
revoke execute on function ai_spent(uuid) from public;

-- May this firm start AI work, or send the next part of it?
create function ai_open() returns boolean language sql stable security definer set search_path = public, pg_temp as
  $$ select coalesce((select ai_spent(id) < ai_allowance from firms where id = ctx_firm()), false) $$;
-- How much of the month's allowance is gone, in whole percent. Null for our support team.
create function ai_percent() returns int language sql stable security definer set search_path = public, pg_temp as $$
  select case when ai_allowance = 0 then 100 else least(floor(100.0 * ai_spent(id) / ai_allowance), 100)::int end
  from firms where id = ctx_firm() and ctx_role() is not null and not ctx_support()
$$;
-- Written even when the case was deleted, or the person left, while the AI was working. It was paid for all the same.
create function ai_used(j uuid, k text, mdl text, tin bigint, tout bigint, c bigint) returns void language sql security definer set search_path = public, pg_temp as
  $$ insert into ai_usage (firm_id, job, kind, model, tokens_in, tokens_out, cost) select id, j, k, mdl, tin, tout, c from firms where id = ctx_firm() $$;
-- The firm's own months, newest first, for its partners. No amounts of money.
create function my_ai_months() returns table (month date, kind text, n int) language sql stable security definer set search_path = public, pg_temp as $$
  select india_month(u.at), u.kind, case when u.kind = 'transcribe' then count(*) else count(distinct u.job) end::int from ai_usage u
  where u.firm_id = ctx_firm() and ctx_role() = 'partner' and u.at > now() - interval '1 year' group by 1, 2 order by 1 desc, 2
$$;
-- The warning that is due now, if any, and who gets it.
create function ai_notice() returns table (level int, email text) language plpgsql security definer set search_path = public, pg_temp as $$
declare p int; m date := india_month(now()); now_due int;
begin
  select case when f.ai_allowance = 0 then 0 else least(floor(100.0 * ai_spent(f.id) / f.ai_allowance), 100) end into p from firms f where f.id = ctx_firm();
  with added as (insert into ai_notices (firm_id, month, level) select ctx_firm(), m, l from unnest(array[80, 100]) l where l <= p on conflict do nothing returning ai_notices.level)
    select max(a.level) into now_due from added a;
  if now_due is not null then return query select now_due, u.email from users u where u.firm_id = ctx_firm() and u.active and u.role = 'partner'; end if;
end $$;
grant execute on function india_month(timestamptz), ai_open(), ai_percent(), ai_used(uuid, text, text, bigint, bigint, bigint), my_ai_months(), ai_notice() to auxzon_app;

-- The limit itself. The program asks first, to give a plain answer, but a job cannot be added past it either way.
create policy within_allowance on jobs as restrictive for insert to auxzon_app with check (kind = 'extract' or (select ai_open()));

-- For our support team: every firm's use. No case, paper or person is named.
create function is_staff(u uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as
  $$ select exists (select 1 from users x join firms f on f.id = x.firm_id and f.support where x.id = u and x.active) $$;
create function firms_usage(staff uuid) returns table (id uuid, name text, created_at timestamptz, delete_after timestamptz, people int, allowance bigint, spent bigint, before bigint, pages int, jobs int, last_at timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  with e as (select india_month(now())::timestamp at time zone 'Asia/Kolkata' as this, (india_month(now()) - interval '1 month')::timestamp at time zone 'Asia/Kolkata' as prev)
  select f.id, f.name, f.created_at, f.delete_after, (select count(*)::int from users u where u.firm_id = f.id and u.active), f.ai_allowance,
    coalesce(sum(a.cost) filter (where a.at >= e.this), 0)::bigint, coalesce(sum(a.cost) filter (where a.at < e.this and a.at >= e.prev), 0)::bigint,
    count(a.job) filter (where a.kind = 'transcribe' and a.at >= e.this)::int, count(distinct a.job) filter (where a.kind <> 'transcribe' and a.at >= e.this)::int, max(a.at)
  from firms f cross join e left join ai_usage a on a.firm_id = f.id where is_staff(staff) group by f.id, e.this, e.prev order by 7 desc, f.name, f.id
$$;
create function set_allowance(staff uuid, f uuid, amount bigint) returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare old bigint;
begin
  if not is_staff(staff) then raise exception 'not allowed' using errcode = '42501'; end if;
  select ai_allowance into old from firms where id = f for update; if not found then return null; end if;
  update firms set ai_allowance = amount where id = f;
  if amount > old then delete from ai_notices where firm_id = f and month = india_month(now()) and level > 100.0 * ai_spent(f) / amount; end if;  -- they may be warned again
  return old;
end $$;
revoke execute on function is_staff(uuid), firms_usage(uuid), set_allowance(uuid, uuid, bigint) from public;
grant execute on function firms_usage(uuid), set_allowance(uuid, uuid, bigint) to auxzon_auth;
