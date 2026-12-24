-- Each firm is on a trial or a plan, with a last day and a number of people. Taking payment comes later.
alter table firms add column plan text not null default 'trial' check (plan in ('trial', 'solo', 'professional', 'firm')),
  add column plan_until date default today_india() + 30,   -- the last day it works. Null means no end
  add column seats int not null default 5 check (seats between 1 and 1000),
  add constraint trial_ends check (plan <> 'trial' or plan_until is not null);
update firms f set seats = greatest(5, (select count(*) from users u where u.firm_id = f.id and u.active));
grant execute on function today_india() to auxzon_auth;

-- When it is over, a firm can still see, download and delete everything. Only new work stops.
create function plan_open() returns boolean language sql stable security definer set search_path = public, pg_temp as
  $$ select coalesce((select support or plan_until is null or plan_until >= today_india() from firms where id = ctx_firm()), false) $$;
grant execute on function plan_open() to auxzon_app;
-- Hearings are left out on purpose: nobody should miss a court date because a plan ran out.
do $$ declare t text; begin
  foreach t in array array['matters', 'documents', 'jobs', 'questions', 'drafts', 'formats', 'clients', 'parties', 'tasks', 'client_updates', 'knowledge'] loop
    execute format('create policy plan_no_add on %I as restrictive for insert to auxzon_app with check ((select plan_open()))', t);
  end loop;
end $$;

-- No more active people than seats, also when two accept an invitation at the same moment.
create function seat_free() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare most int;
begin
  if not new.active or (tg_op = 'UPDATE' and old.active) then return new; end if;
  select seats into most from firms where id = new.firm_id for update;
  if (select count(*) from users where firm_id = new.firm_id and active and id <> new.id) >= most then raise exception 'no free seat' using errcode = 'AX001'; end if;
  return new;
end $$;
create trigger seat_free before insert or update of active on users for each row execute function seat_free();

-- Reminders a week before the end, the day before, and once it is over.
create table plan_notices (firm_id uuid not null references firms on delete cascade, until date not null, kind int not null check (kind in (7, 1, 0)), primary key (firm_id, until, kind));
alter table plan_notices enable row level security;
create function plan_notices_due() returns table (firm_id uuid, plan text, until date, kind int, emails text[]) language sql security definer set search_path = public, pg_temp as $$
  with due as (select f.id, f.plan, f.plan_until, case when f.plan_until < today_india() then 0 when f.plan_until <= today_india() + 1 then 1 else 7 end as kind
      from firms f where not f.support and f.delete_after is null and f.plan_until between today_india() - 3 and today_india() + 7),
    fresh as (insert into plan_notices select d.id, d.plan_until, d.kind from due d on conflict do nothing returning plan_notices.*)
  select n.firm_id, d.plan, n.until, n.kind, array(select u.email from users u where u.firm_id = n.firm_id and u.active and u.role = 'partner') from fresh n join due d on d.id = n.firm_id
$$;
create function plan_notice_failed(f uuid, d date, k int) returns void language sql security definer set search_path = public, pg_temp as
  $$ delete from plan_notices where firm_id = f and until = d and kind = k $$;
grant execute on function plan_notices_due(), plan_notice_failed(uuid, date, int) to auxzon_app;

-- For our support team: the plan too.
drop function firms_usage(uuid);
create function firms_usage(staff uuid) returns table (id uuid, name text, created_at timestamptz, delete_after timestamptz, support boolean, plan text, plan_until date, seats int, people int, allowance bigint, spent bigint, before bigint, pages int, jobs int, last_at timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  with e as (select india_month(now())::timestamp at time zone 'Asia/Kolkata' as this, (india_month(now()) - interval '1 month')::timestamp at time zone 'Asia/Kolkata' as prev),
    a as (select u.firm_id, sum(u.cost) filter (where u.at >= e.this) as spent, sum(u.cost) filter (where u.at < e.this and u.at >= e.prev) as before,
      count(*) filter (where u.kind = 'transcribe' and u.at >= e.this) as pages, count(distinct u.job) filter (where u.kind <> 'transcribe' and u.at >= e.this) as jobs, max(u.at) as last_at from ai_usage u, e group by u.firm_id)
  select f.id, f.name, f.created_at, f.delete_after, f.support, f.plan, f.plan_until, f.seats, (select count(*)::int from users u where u.firm_id = f.id and u.active), f.ai_allowance,
    coalesce(a.spent, 0)::bigint, coalesce(a.before, 0)::bigint, coalesce(a.pages, 0)::int, coalesce(a.jobs, 0)::int, a.last_at
  from firms f left join a on a.firm_id = f.id where is_staff(staff) order by 11 desc, f.name, f.id
$$;
drop function set_allowance(uuid, uuid, bigint);
-- What is null stays as it is, except the last day, which has a switch of its own because null means no end.
create function set_plan(staff uuid, f uuid, p text, change_until boolean, d date, s int, amount bigint) returns table (plan text, plan_until date, seats int, allowance bigint) language plpgsql security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare old firms;
begin
  if not is_staff(staff) then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into old from firms where id = f for update; if not found then return; end if;
  update firms set plan = coalesce(p, old.plan), plan_until = case when change_until then d else old.plan_until end, seats = coalesce(s, old.seats), ai_allowance = coalesce(amount, old.ai_allowance) where id = f;
  if amount > old.ai_allowance then delete from ai_notices where firm_id = f and month = india_month(now()) and level > 100.0 * ai_spent(f) / amount; end if;
  return query select old.plan, old.plan_until, old.seats, old.ai_allowance;
end $$;
revoke execute on function firms_usage(uuid), set_plan(uuid, uuid, text, boolean, date, int, bigint) from public;
grant execute on function firms_usage(uuid), set_plan(uuid, uuid, text, boolean, date, int, bigint) to auxzon_auth;
