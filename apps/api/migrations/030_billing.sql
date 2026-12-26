-- Paying for a year, extra places, changing a plan that is running, and giving money back with a credit note.
-- No amount is given back by itself. The app works out what may be due, and a person in our own team decides.

alter table subscriptions add column months int not null default 1 check (months in (1, 12)), add column extra int not null default 0 check (extra between 0 and 200);
alter table invoices add column months int not null default 1, add column extra int not null default 0, add column subscription uuid; -- which payment it belongs to. The subscription goes with the firm, the invoice stays

create table refunds (
  id uuid primary key default gen_random_uuid(),   -- also given to the payment company, so that asking twice pays once
  firm_id uuid not null, invoice_id uuid not null references invoices, amount int not null check (amount > 0), why text not null check (length(why) between 3 and 300),
  status text not null default 'due' check (status in ('due', 'sent', 'done', 'failed', 'dropped')),  -- due: waits for our team. sent: asked of the payment company
  ref text, asked_by uuid, created_at timestamptz not null default now(), sent_at timestamptz, ended_at timestamptz);
create index on refunds (invoice_id); create index on refunds (firm_id, created_at); create index on refunds (status) where status in ('due', 'sent');

-- Kept as long as invoices are, for the same reason.
create table credit_notes (
  id uuid primary key default gen_random_uuid(), firm_id uuid not null, refund_id uuid not null unique references refunds, invoice_id uuid not null references invoices, number text not null unique, on_date date not null, why text not null,
  base int not null, cgst int not null, sgst int not null, igst int not null, total int not null check (total = base + cgst + sgst + igst), seller jsonb not null, buyer jsonb not null, payment text not null);
create index on credit_notes (firm_id, on_date);

alter table refunds enable row level security; alter table credit_notes enable row level security;
grant select (id, firm_id, invoice_id, amount, why, status, created_at, sent_at, ended_at) on refunds to auxzon_app; grant select on credit_notes to auxzon_app;
create policy partners_see on refunds for select to auxzon_app using (firm_id = ctx_firm() and ctx_role() = 'partner' and not ctx_support());
create policy partners_see on credit_notes for select to auxzon_app using (firm_id = ctx_firm() and ctx_role() = 'partner' and not ctx_support());

/* What can still be given back on an invoice. */
create function refund_left(i uuid) returns int language sql stable security definer set search_path = public, pg_temp as
  $$ select x.total - coalesce((select sum(r.amount) from refunds r where r.invoice_id = i and r.status in ('due', 'sent', 'done')), 0)::int from invoices x where x.id = i $$;
revoke all on function refund_left(uuid) from public;

-- The unused days of what an older payment has paid for. The day the new plan starts belongs to the new plan.
create function refund_unused(s uuid, day date) returns void language sql security definer set search_path = public, pg_temp as $$
  insert into refunds (firm_id, invoice_id, amount, why)
    select x.firm_id, x.id, x.amount, 'Unused days of the plan before' from (select i.firm_id, i.id, least(refund_left(i.id), (i.total::bigint * (i.period_to - greatest(day, i.period_from) + 1) / (i.period_to - i.period_from + 1))::int) as amount from invoices i where i.subscription = s and i.period_to >= day) x where x.amount > 0
$$;
revoke all on function refund_unused(uuid, date) from public;

-- The same as before, for one month or twelve. An older plan that is replaced leaves an amount for our team to look at.
create or replace function bill_event(event text, ref_ text, kind text, amount int, payment_ text, seller_ jsonb)
returns table (said text, firm uuid, emails text[], invoice text, until date, others text[]) language plpgsql security definer set search_path = public, pg_temp as $$
declare s subscriptions; o subscriptions; f firms; today date := today_india(); from_ date; to_ date; year_ text; n_ int; tax int; near boolean; stale boolean; aside boolean; b jsonb; mail text[]; rest text[]; made uuid;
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
    from_ := (s.started_on + make_interval(months => s.periods * s.months))::date;
    -- The first period, or the first after a long gap, starts today.
    if from_ is null or (from_ + make_interval(months => s.months))::date <= today then s.started_on := today; from_ := today; s.periods := case when s.periods = 0 then 0 else -1 end; end if;
    to_ := case when s.periods < 0 then (from_ + make_interval(months => s.months))::date - 1 else (s.started_on + make_interval(months => (s.periods + 1) * s.months))::date - 1 end;
    stale := s.status in ('cancelled', 'ended'); -- paid although it was stopped
    aside := stale and exists (select 1 from subscriptions x where x.firm_id = f.id and x.id <> s.id and x.status in ('active', 'failing'));
    if not stale then
      for o in select * from subscriptions x where x.firm_id = f.id and x.id <> s.id and (x.status in ('active', 'failing') or (x.status = 'cancelled' and x.paid_to >= today)) for update loop
        update subscriptions x set status = 'ended' where x.id = o.id; perform refund_unused(o.id, today);
        if o.status in ('active', 'failing') then rest := array_append(rest, o.ref); end if;
      end loop;
    end if;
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
    insert into invoices (firm_id, number, on_date, period_from, period_to, plan, base, cgst, sgst, igst, total, seller, buyer, payment, months, extra, subscription)
      values (f.id, 'AX/' || year_ || '/' || lpad(n_::text, 5, '0'), today, from_, to_, s.plan, s.base, case when near then tax / 2 else 0 end, case when near then tax - tax / 2 else 0 end, case when near then 0 else tax end, s.total, seller_, b, payment_, s.months, s.extra, s.id)
      returning number, id into invoice, made;
    if stale then insert into refunds (firm_id, invoice_id, amount, why) values (f.id, made, s.total, 'Paid after the plan was stopped'); end if;
    return query select case when stale then 'late' else 'paid' end, f.id, mail, invoice, to_, rest; return;
  end if;

  -- An older report that comes late does not undo a period that has been paid since. A payment can be tried a few days early.
  if s.status not in ('active', 'failing') or (kind = 'failed' and s.paid_to > today + 5) then return query select 'seen', f.id, null::text[], null::text, null::date, null::text[]; return; end if;
  update firms set renews = false, plan_until = case when s.paid_to >= today and kind = 'stopped' then s.paid_to else s.paid_to + 7 end where id = f.id returning plan_until into to_;
  update subscriptions x set status = case kind when 'stopped' then 'ended' else 'failing' end where x.id = s.id;
  return query select case when kind = 'stopped' then 'stopped' when s.status = 'failing' then 'again' else 'failing' end, f.id, mail, null::text, to_, null::text[];
end $$;

-- For our own team. Invoices of a firm with what was given back, and everything that waits.
create function staff_invoices(staff uuid, f uuid) returns table (id uuid, number text, on_date date, period_from date, period_to date, plan text, total int, left_ int, payment text) language sql stable security definer set search_path = public, pg_temp as
  $$ select i.id, i.number, i.on_date, i.period_from, i.period_to, i.plan, i.total, refund_left(i.id), i.payment from invoices i where is_staff(staff) and i.firm_id = f order by i.on_date desc, i.number desc limit 60 $$;
create function staff_refunds(staff uuid) returns table (id uuid, firm_id uuid, firm text, number text, amount int, why text, status text, created_at timestamptz, sent_at timestamptz) language sql stable security definer set search_path = public, pg_temp as
  $$ select r.id, r.firm_id, coalesce(f.name, i.buyer->>'name'), i.number, r.amount, r.why, r.status, r.created_at, r.sent_at from refunds r join invoices i on i.id = r.invoice_id left join firms f on f.id = r.firm_id
     where is_staff(staff) and (r.status in ('due', 'sent', 'failed') or r.ended_at > now() - interval '30 days') order by r.status in ('due', 'failed') desc, r.created_at desc limit 200 $$;
create function ask_refund(staff uuid, i uuid, amount_ int, why_ text) returns table (id uuid, firm_id uuid) language plpgsql security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
  if not is_staff(staff) then raise exception 'not allowed' using errcode = '42501'; end if;
  perform 1 from invoices x where x.id = i for update; if not found then return; end if;
  if amount_ > refund_left(i) then raise exception 'more than is left' using errcode = 'AX003'; end if;
  return query insert into refunds (firm_id, invoice_id, amount, why, asked_by) select x.firm_id, x.id, amount_, why_, staff from invoices x where x.id = i returning id, firm_id;
end $$;
/* Marks it as sent before the payment company is asked. Null if somebody else has dealt with it. Asked again with the same id, the company pays only once. */
create function send_refund(staff uuid, r uuid) returns table (firm_id uuid, payment text, amount int) language plpgsql security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
  if not is_staff(staff) then raise exception 'not allowed' using errcode = '42501'; end if;
  update refunds x set status = 'sent', sent_at = now(), asked_by = staff where x.id = r and x.status = 'due'; if not found then return; end if;
  return query select x.firm_id, i.payment, x.amount from refunds x join invoices i on i.id = x.invoice_id where x.id = r;
end $$;
/* `sent` with the company's own number, or back to waiting if it did not answer. */
create function refund_sent(staff uuid, r uuid, ref_ text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not is_staff(staff) then raise exception 'not allowed' using errcode = '42501'; end if;
  if ref_ is null then update refunds set status = 'due', sent_at = null where id = r and status = 'sent'; else update refunds set ref = ref_ where id = r; end if;
end $$;
create function drop_refund(staff uuid, r uuid) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare f uuid;
begin
  if not is_staff(staff) then raise exception 'not allowed' using errcode = '42501'; end if;
  update refunds set status = 'dropped', ended_at = now(), asked_by = staff where id = r and status = 'due' returning firm_id into f; return f;
end $$;
-- What the payment company says about a refund. Money given back makes a credit note. One that failed waits for our team again, under a new id.
create function refund_event(event text, r uuid, done boolean, amount_ int) returns table (said text, firm uuid, emails text[], note text, amount int) language plpgsql security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare x refunds; i invoices; today date := today_india(); year_ text; n_ int; t record; b_ int; c_ int; s_ int; g_ int; tax int; made text; mail text[];
begin
  insert into bill_events values (event) on conflict do nothing; if not found then return query select 'seen', null::uuid, null::text[], null::text, null::int; return; end if;
  select y.* into x from refunds y where y.id = r; if not found then return query select 'unknown', null::uuid, null::text[], null::text, null::int; return; end if;
  select y.* into i from invoices y where y.id = x.invoice_id for update; -- one at a time for each invoice, so the last one takes exactly what is left of the tax
  select y.* into x from refunds y where y.id = r for update;
  if x.status = 'dropped' and done then return query select 'unknown', x.firm_id, null::text[], null::text, x.amount; return; end if;
  if x.status not in ('sent', 'due') then return query select 'seen', x.firm_id, null::text[], null::text, null::int; return; end if; -- "due" when the company answered us late
  if not done then
    update refunds y set status = 'failed', ended_at = now() where y.id = r; insert into refunds (firm_id, invoice_id, amount, why, asked_by) values (x.firm_id, x.invoice_id, x.amount, x.why, x.asked_by);
    return query select 'failed', x.firm_id, null::text[], null::text, x.amount; return;
  end if;
  if amount_ is distinct from x.amount then return query select 'amount', x.firm_id, null::text[], null::text, x.amount; return; end if;
  select coalesce(sum(n.base), 0)::int as base, coalesce(sum(n.cgst), 0)::int as cgst, coalesce(sum(n.sgst), 0)::int as sgst, coalesce(sum(n.igst), 0)::int as igst, coalesce(sum(n.total), 0)::int as total into t from credit_notes n where n.invoice_id = i.id;
  if t.total + x.amount = i.total then b_ := i.base - t.base; c_ := i.cgst - t.cgst; s_ := i.sgst - t.sgst; g_ := i.igst - t.igst;
  else b_ := round(x.amount::numeric * i.base / i.total); tax := x.amount - b_; g_ := case when i.igst > 0 then tax else 0 end; c_ := case when i.igst > 0 then 0 else tax / 2 end; s_ := tax - g_ - c_; end if;
  update refunds y set status = 'done', ended_at = now() where y.id = r;
  year_ := to_char(today - interval '3 months', 'YY') || '-' || to_char(today + interval '9 months', 'YY');
  insert into invoice_counter as c values ('C' || year_, 1) on conflict (year) do update set n = c.n + 1 returning c.n into n_;
  insert into credit_notes (firm_id, refund_id, invoice_id, number, on_date, why, base, cgst, sgst, igst, total, seller, buyer, payment)
    values (x.firm_id, r, i.id, 'AXC/' || year_ || '/' || lpad(n_::text, 5, '0'), today, x.why, b_, c_, s_, g_, x.amount, i.seller, i.buyer, i.payment) returning number into made;
  mail := array(select u.email from users u where u.firm_id = x.firm_id and u.active and u.role = 'partner');
  return query select 'refunded', case when exists (select 1 from firms f where f.id = x.firm_id) then x.firm_id end, mail, made, x.amount;
end $$;
revoke all on function staff_invoices(uuid, uuid), staff_refunds(uuid), ask_refund(uuid, uuid, int, text), send_refund(uuid, uuid), refund_sent(uuid, uuid, text), drop_refund(uuid, uuid), refund_event(text, uuid, boolean, int) from public;
grant execute on function staff_invoices(uuid, uuid), staff_refunds(uuid), ask_refund(uuid, uuid, int, text), send_refund(uuid, uuid), refund_sent(uuid, uuid, text), drop_refund(uuid, uuid), refund_event(text, uuid, boolean, int) to auxzon_auth;

-- A payment for a whole year is announced two weeks before it is taken.
alter table plan_notices drop constraint plan_notices_kind_check;
alter table plan_notices add constraint plan_notices_kind_check check (kind in (14, 7, 1, 0));
create function renewals_due() returns table (firm_id uuid, until date, total int, emails text[]) language sql security definer set search_path = public, pg_temp as $$
  with due as (select s.firm_id, s.paid_to, s.total from subscriptions s where s.status = 'active' and s.months = 12 and s.paid_to between today_india() + 1 and today_india() + 14),
    fresh as (insert into plan_notices select d.firm_id, d.paid_to, 14 from due d on conflict do nothing returning plan_notices.*)
  select n.firm_id, n.until, d.total, array(select u.email from users u where u.firm_id = n.firm_id and u.active and u.role = 'partner') from fresh n join due d on d.firm_id = n.firm_id
$$;
revoke all on function renewals_due() from public; grant execute on function renewals_due() to auxzon_app;
