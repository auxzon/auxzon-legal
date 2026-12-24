-- Paying for a plan. The payment company takes the money each month and tells us. Card and bank details never come here.
alter table firms add column renews boolean not null default false; -- the next month is paid by itself, so nobody is warned about the last day

create table billing_details (firm_id uuid primary key references firms on delete cascade, name text not null, address text not null, state char(2) not null, gstin text not null default '', updated_at timestamptz not null default now());

-- Amounts are in paise and fixed when a person chooses the plan. A later change of our prices does not touch them.
create table subscriptions (
  id uuid primary key, firm_id uuid not null references firms on delete cascade, ref text not null unique, plan text not null check (plan in ('solo', 'professional', 'firm')),
  seats int not null check (seats between 1 and 1000), allowance bigint not null check (allowance >= 0), base int not null check (base > 0), total int not null check (total >= base),
  status text not null default 'pending' check (status in ('pending', 'active', 'failing', 'cancelled', 'ended')),
  started_on date, periods int not null default 0, paid_to date, created_by uuid references users on delete set null, created_at timestamptz not null default now(), cancelled_at timestamptz);
create unique index on subscriptions (firm_id) where status in ('active', 'failing');
create index on subscriptions (firm_id, created_at);

-- Tax law asks us to keep these for years, so they stay when a firm is deleted. That is why nothing points at the firm.
create table invoices (
  id uuid primary key default gen_random_uuid(), firm_id uuid not null, number text not null unique, on_date date not null, period_from date not null, period_to date not null, plan text not null,
  base int not null, cgst int not null, sgst int not null, igst int not null, total int not null check (total = base + cgst + sgst + igst), seller jsonb not null, buyer jsonb not null, payment text not null unique);
create index on invoices (firm_id, on_date);
create table invoice_counter (year text primary key, n int not null);
create table bill_events (id text primary key, at timestamptz not null default now());

alter table billing_details enable row level security; alter table subscriptions enable row level security; alter table invoices enable row level security; alter table invoice_counter enable row level security; alter table bill_events enable row level security;
grant select, insert, update on billing_details to auxzon_app; grant select, insert on subscriptions to auxzon_app; grant select on invoices to auxzon_app;
create policy partners on billing_details to auxzon_app using (firm_id = ctx_firm() and ctx_role() = 'partner' and not ctx_support()) with check (firm_id = ctx_firm() and ctx_role() = 'partner' and not ctx_support());
create policy partners_see on subscriptions for select to auxzon_app using (firm_id = ctx_firm() and ctx_role() = 'partner' and not ctx_support());
create policy partners_add on subscriptions for insert to auxzon_app with check (firm_id = ctx_firm() and ctx_role() = 'partner' and not ctx_support() and created_by = ctx_user() and status = 'pending' and periods = 0 and started_on is null and paid_to is null);
do $$ declare t text; begin
  foreach t in array array['billing_details', 'subscriptions'] loop
    execute format('create policy support_no_add on %I as restrictive for insert to auxzon_app with check (not ctx_support())', t);
    execute format('create policy support_no_edit on %I as restrictive for update to auxzon_app using (not ctx_support())', t);
    execute format('create policy support_no_remove on %I as restrictive for delete to auxzon_app using (not ctx_support())', t);
  end loop;
end $$;
create policy partners_see on invoices for select to auxzon_app using (firm_id = ctx_firm() and ctx_role() = 'partner' and not ctx_support());

-- Not charged again. What is paid for goes on until its last day.
create function cancel_subscription(s uuid) returns date language plpgsql security definer set search_path = public, pg_temp as $$
declare x subscriptions; until_ date;
begin
  select * into x from subscriptions where id = s and firm_id = ctx_firm() for update;
  if not found or ctx_support() or coalesce(ctx_role() <> 'partner', true) then raise exception 'not allowed' using errcode = '42501'; end if;
  if x.status = 'pending' then update subscriptions set status = 'ended' where id = s; return null; end if;
  if x.status not in ('active', 'failing') then return x.paid_to; end if;
  update subscriptions set status = 'cancelled', cancelled_at = now() where id = s;
  update firms set renews = false, plan_until = case x.status when 'active' then x.paid_to else plan_until end where id = x.firm_id returning plan_until into until_;
  return until_;
end $$;
grant execute on function cancel_subscription(uuid) to auxzon_app;

-- One report from the payment company. The caller has checked its signature. Each report, and each payment, counts once.
create function bill_event(event text, ref_ text, kind text, amount int, payment_ text, seller_ jsonb)
returns table (said text, firm uuid, emails text[], invoice text, until date, others text[]) language plpgsql security definer set search_path = public, pg_temp as $$
declare s subscriptions; f firms; today date := today_india(); from_ date; to_ date; year_ text; n_ int; tax int; near boolean; stale boolean; aside boolean; b jsonb; mail text[]; rest text[];
begin
  insert into bill_events values (event) on conflict do nothing; if not found then return query select 'seen', null::uuid, null::text[], null::text, null::date, null::text[]; return; end if;
  delete from bill_events where at < now() - interval '1 year';
  select x.* into s from subscriptions x where x.ref = ref_ for update;
  if not found then return query select 'unknown', null::uuid, null::text[], null::text, null::date, null::text[]; return; end if;
  select * into f from firms where id = s.firm_id for update;
  mail := array(select u.email from users u where u.firm_id = f.id and u.active and u.role = 'partner');

  if kind = 'charged' then
    if exists (select 1 from invoices i where i.payment = payment_) then return query select 'seen', f.id, null::text[], null::text, null::date, null::text[]; return; end if;
    if amount is distinct from s.total or coalesce(payment_, '') = '' then return query select 'amount', f.id, null::text[], null::text, null::date, null::text[]; return; end if;
    from_ := (s.started_on + make_interval(months => s.periods))::date;
    -- The first month, or the first after a long gap, starts today.
    if from_ is null or (from_ + interval '1 month')::date <= today then s.started_on := today; from_ := today; s.periods := case when s.periods = 0 then 0 else -1 end; end if;
    to_ := case when s.periods < 0 then (from_ + interval '1 month')::date - 1 else (s.started_on + make_interval(months => s.periods + 1))::date - 1 end;
    stale := s.status in ('cancelled', 'ended'); -- paid although it was stopped. Our team decides whether to give the money back
    aside := stale and exists (select 1 from subscriptions x where x.firm_id = f.id and x.id <> s.id and x.status in ('active', 'failing'));
    if not stale then with o as (update subscriptions x set status = 'ended' where x.firm_id = f.id and x.id <> s.id and x.status in ('active', 'failing') returning x.ref) select array_agg(o.ref) into rest from o; end if;
    if s.paid_to is null and not aside then
      if s.allowance > f.ai_allowance then delete from ai_notices a where a.firm_id = f.id and a.month = india_month(now()) and a.level > 100.0 * ai_spent(f.id) / s.allowance; end if;
      update firms set plan = s.plan, seats = s.seats, ai_allowance = s.allowance where id = f.id;
    end if;
    -- A few days to spare, because the next payment can arrive late.
    if not aside then update firms set renews = not stale, plan_until = case when stale then to_ else to_ + 3 end where id = f.id; end if;
    update subscriptions x set status = case when stale then 'cancelled' else 'active' end, started_on = s.started_on, periods = case when s.periods < 0 then 1 else s.periods + 1 end, paid_to = to_ where x.id = s.id;

    select jsonb_build_object('name', d.name, 'address', d.address, 'state', d.state, 'gstin', d.gstin) into b from billing_details d where d.firm_id = f.id;
    b := coalesce(b, jsonb_build_object('name', f.name, 'address', '', 'state', seller_->>'state', 'gstin', ''));
    tax := s.total - s.base; near := b->>'state' = seller_->>'state';
    -- Numbers run without gaps through each financial year, April to March.
    year_ := to_char(today - interval '3 months', 'YY') || '-' || to_char(today + interval '9 months', 'YY');
    insert into invoice_counter as c values (year_, 1) on conflict (year) do update set n = c.n + 1 returning c.n into n_;
    insert into invoices (firm_id, number, on_date, period_from, period_to, plan, base, cgst, sgst, igst, total, seller, buyer, payment)
      values (f.id, 'AX/' || year_ || '/' || lpad(n_::text, 5, '0'), today, from_, to_, s.plan, s.base, case when near then tax / 2 else 0 end, case when near then tax - tax / 2 else 0 end, case when near then 0 else tax end, s.total, seller_, b, payment_)
      returning number into invoice;
    return query select case when stale then 'late' else 'paid' end, f.id, mail, invoice, to_, rest; return;
  end if;

  -- An older report that comes late does not undo a month that has been paid since. A payment can be tried a few days early.
  if s.status not in ('active', 'failing') or (kind = 'failed' and s.paid_to > today + 5) then return query select 'seen', f.id, null::text[], null::text, null::date, null::text[]; return; end if;
  update firms set renews = false, plan_until = case when s.paid_to >= today and kind = 'stopped' then s.paid_to else s.paid_to + 7 end where id = f.id returning plan_until into to_;
  update subscriptions x set status = case kind when 'stopped' then 'ended' else 'failing' end where x.id = s.id;
  return query select case when kind = 'stopped' then 'stopped' when s.status = 'failing' then 'again' else 'failing' end, f.id, mail, null::text, to_, null::text[];
end $$;
grant execute on function bill_event(text, text, text, int, text, jsonb) to auxzon_auth;

-- For our support team: which firms pay by themselves.
create function firms_paying(staff uuid) returns table (firm_id uuid, status text) language sql stable security definer set search_path = public, pg_temp as
  $$ select s.firm_id, s.status from subscriptions s where is_staff(staff) and s.status in ('active', 'failing') $$;
grant execute on function firms_paying(uuid) to auxzon_auth;

create or replace function plan_notices_due() returns table (firm_id uuid, plan text, until date, kind int, emails text[]) language sql security definer set search_path = public, pg_temp as $$
  with due as (select f.id, f.plan, f.plan_until, case when f.plan_until < today_india() then 0 when f.plan_until <= today_india() + 1 then 1 else 7 end as kind
      from firms f where not f.support and f.delete_after is null and not (f.renews and f.plan_until >= today_india()) and f.plan_until between today_india() - 3 and today_india() + 7),
    fresh as (insert into plan_notices select d.id, d.plan_until, d.kind from due d on conflict do nothing returning plan_notices.*)
  select n.firm_id, d.plan, n.until, n.kind, array(select u.email from users u where u.firm_id = n.firm_id and u.active and u.role = 'partner') from fresh n join due d on d.id = n.firm_id
$$;
