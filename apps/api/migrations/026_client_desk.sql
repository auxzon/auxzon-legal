-- Calls, meetings and consultations with a client, and what a case costs: time, expenses, fee notes and payments.

create table contacts (
  id uuid primary key,
  firm_id uuid not null,
  matter_id uuid not null,
  client_id uuid,                     -- null: someone else, named in the body
  kind text not null check (kind in ('meeting', 'call', 'message', 'email', 'letter')),
  on_date date not null,
  lawyers_only boolean not null default false,
  body bytea not null,                -- subject, who else, and the notes. Encrypted with the case's notes_key, as is the next one
  summary bytea,                      -- what AI made of the notes. Goes when the notes change
  checked_by uuid,
  checked_at timestamptz,
  rev int not null default 0,         -- goes up with every change of the notes
  made_by uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  unique (id, matter_id),
  foreign key (matter_id, firm_id) references matters (id, firm_id) on delete cascade,
  foreign key (client_id, firm_id) references clients (id, firm_id) on delete set null (client_id),
  foreign key (made_by, firm_id) references users (id, firm_id),
  foreign key (checked_by, firm_id) references users (id, firm_id)
);
create index on contacts (matter_id, on_date desc);
create index on contacts (client_id);
create index on contacts (firm_id);

create function is_lead() returns boolean language sql stable as $$ select coalesce(ctx_role() in ('partner', 'senior'), false) $$;
grant execute on function is_lead() to auxzon_app;

create function contact_changed() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if new.body is distinct from old.body then new.rev := old.rev + 1; new.summary := null; end if;
  if new.summary is distinct from old.summary then new.checked_by := null; new.checked_at := null;
  elsif new.checked_by is distinct from old.checked_by and new.checked_by is not null and (new.summary is null or new.checked_by <> ctx_user() or not is_lawyer()) then raise exception 'not allowed' using errcode = '42501'; end if;
  return new;
end $$;
create trigger contact_changed before update of body, summary, checked_by, checked_at on contacts for each row execute function contact_changed();

alter table contacts enable row level security;
grant select, insert (id, firm_id, matter_id, client_id, kind, on_date, lawyers_only, body, made_by), update (client_id, kind, on_date, lawyers_only, body, summary, checked_by, checked_at), delete on contacts to auxzon_app;
create policy see on contacts for select to auxzon_app using (can_see_matter(matter_id) and (not lawyers_only or is_lawyer()));
create policy add on contacts for insert to auxzon_app with check (firm_id = ctx_firm() and made_by = ctx_user() and can_see_matter(matter_id) and (not lawyers_only or is_lawyer())
  and (client_id is null or exists (select 1 from parties p where p.matter_id = contacts.matter_id and p.client_id = contacts.client_id)));
create policy edit on contacts for update to auxzon_app using (can_see_matter(matter_id) and (not lawyers_only or is_lawyer()) and (made_by = ctx_user() or is_lead())) with check (firm_id = ctx_firm() and (not lawyers_only or is_lawyer()));
create policy remove on contacts for delete to auxzon_app using (can_see_matter(matter_id) and (not lawyers_only or is_lawyer()) and (made_by = ctx_user() or is_lead()));

-- Fees ------------------------------------------------------------------------------------------------------------
-- Amounts are in paise. Partners and seniors on a case see its fees. Everyone sees the time and expenses they entered themselves.

create table fee_notes (
  id uuid primary key,
  firm_id uuid not null,
  matter_id uuid not null,
  client_id uuid,
  status text not null default 'draft' check (status in ('draft', 'issued', 'cancelled')),
  number text,
  on_date date,
  due date,
  total bigint not null check (total between 1 and 100000000000),
  body bytea not null,                -- to whom, the lines, and from the day it is issued the firm's own details. Encrypted with the case's notes_key
  rev int not null default 0,
  made_by uuid not null,
  issued_by uuid,
  issued_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  unique (firm_id, number),
  unique (id, matter_id),
  check ((status = 'draft') = (number is null) and (number is null) = (on_date is null)),
  foreign key (matter_id, firm_id) references matters (id, firm_id) on delete cascade,
  foreign key (client_id, firm_id) references clients (id, firm_id) on delete set null (client_id),
  foreign key (made_by, firm_id) references users (id, firm_id),
  foreign key (issued_by, firm_id) references users (id, firm_id)
);
create index on fee_notes (matter_id);
create index on fee_notes (client_id);
create index on fee_notes (firm_id, status);

create table work (
  id uuid primary key,
  firm_id uuid not null,
  matter_id uuid not null,
  kind text not null check (kind in ('time', 'expense')),
  on_date date not null,
  minutes int check (minutes between 1 and 1440),
  amount bigint check (amount between 1 and 100000000000),
  body bytea not null,                -- what was done or paid for, encrypted with the case's notes_key
  user_id uuid not null,
  fee_note_id uuid,
  created_at timestamptz not null default clock_timestamp(),
  check ((kind = 'time') = (minutes is not null) and (kind = 'expense') = (amount is not null)),
  foreign key (matter_id, firm_id) references matters (id, firm_id) on delete cascade,
  foreign key (user_id, firm_id) references users (id, firm_id),
  foreign key (fee_note_id, matter_id) references fee_notes (id, matter_id) on delete set null (fee_note_id)
);
create index on work (matter_id, on_date desc);
create index on work (firm_id, on_date);
create index on work (user_id, on_date);
create index on work (fee_note_id);

create table fee_payments (
  id uuid primary key,
  firm_id uuid not null,
  matter_id uuid not null,
  fee_note_id uuid,                   -- null: money held in advance
  on_date date not null,
  amount bigint not null check (amount between 1 and 100000000000),
  how text not null check (how in ('bank', 'upi', 'cheque', 'cash', 'tds')),
  body bytea not null,                -- reference, encrypted with the case's notes_key
  made_by uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  foreign key (matter_id, firm_id) references matters (id, firm_id) on delete cascade,
  foreign key (made_by, firm_id) references users (id, firm_id),
  foreign key (fee_note_id, matter_id) references fee_notes (id, matter_id)
);
create index on fee_payments (matter_id);
create index on fee_payments (fee_note_id);
create index on fee_payments (firm_id, on_date);

-- What a firm prints on its fee notes. The id is the firm's own.
create table fee_settings (id uuid primary key references firms on delete cascade, body bytea not null);
create table fee_counters (firm_id uuid not null references firms on delete cascade, year text not null, n int not null, primary key (firm_id, year));

alter table fee_notes enable row level security;
alter table work enable row level security;
alter table fee_payments enable row level security;
alter table fee_settings enable row level security;
alter table fee_counters enable row level security; -- only issue_fee_note reads it

grant select, insert (id, firm_id, matter_id, client_id, due, total, body, made_by), update (client_id, due, total, body), delete on fee_notes to auxzon_app;
create policy see on fee_notes for select to auxzon_app using (can_see_matter(matter_id) and is_lead());
create policy add on fee_notes for insert to auxzon_app with check (firm_id = ctx_firm() and made_by = ctx_user() and can_see_matter(matter_id) and is_lead()
  and exists (select 1 from parties p where p.matter_id = fee_notes.matter_id and p.client_id = fee_notes.client_id));
-- What was issued stays as it was.
create policy edit on fee_notes for update to auxzon_app using (can_see_matter(matter_id) and is_lead() and status = 'draft')
  with check (firm_id = ctx_firm() and (client_id is null or exists (select 1 from parties p where p.matter_id = fee_notes.matter_id and p.client_id = fee_notes.client_id)));
create policy remove on fee_notes for delete to auxzon_app using (can_see_matter(matter_id) and is_lead() and status = 'draft');
create function fee_note_changed() returns trigger language plpgsql as $$ begin new.rev := old.rev + 1; return new; end $$;
create trigger fee_note_changed before update of client_id, due, total, body on fee_notes for each row when (old.status = 'draft') execute function fee_note_changed();

grant select, insert (id, firm_id, matter_id, kind, on_date, minutes, amount, body, user_id), update (on_date, minutes, amount, body, fee_note_id), delete on work to auxzon_app;
create policy see on work for select to auxzon_app using (can_see_matter(matter_id) and (user_id = ctx_user() or is_lead()));
create policy add on work for insert to auxzon_app with check (firm_id = ctx_firm() and user_id = ctx_user() and can_see_matter(matter_id));
-- An entry that is on a fee note stays as it is until the note is deleted or cancelled.
create policy edit on work for update to auxzon_app using (can_see_matter(matter_id) and (user_id = ctx_user() or is_lead()) and fee_note_id is null)
  with check (firm_id = ctx_firm() and (fee_note_id is null or (is_lead() and exists (select 1 from fee_notes n where n.id = fee_note_id and n.status = 'draft'))));
create policy remove on work for delete to auxzon_app using (can_see_matter(matter_id) and (user_id = ctx_user() or is_lead()) and fee_note_id is null);

grant select, insert, update (fee_note_id), delete on fee_payments to auxzon_app;
create policy see on fee_payments for select to auxzon_app using (can_see_matter(matter_id) and is_lead());
create policy add on fee_payments for insert to auxzon_app with check (firm_id = ctx_firm() and made_by = ctx_user() and can_see_matter(matter_id) and is_lead());
create policy edit on fee_payments for update to auxzon_app using (can_see_matter(matter_id) and is_lead()) with check (firm_id = ctx_firm());
create policy remove on fee_payments for delete to auxzon_app using (can_see_matter(matter_id) and is_lead());
-- Never more on a fee note than it asks for, also when two people enter a payment at the same moment.
create function payment_fits() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare n fee_notes;
begin
  if new.fee_note_id is null then return new; end if;
  select * into n from fee_notes where id = new.fee_note_id and matter_id = new.matter_id for update;
  if not found or n.status <> 'issued' then raise exception 'not issued' using errcode = 'AX003'; end if;
  if new.amount + (select coalesce(sum(amount), 0) from fee_payments where fee_note_id = n.id and id <> new.id) > n.total then raise exception 'too much' using errcode = 'AX004'; end if;
  return new;
end $$;
create trigger payment_fits before insert or update of fee_note_id, amount on fee_payments for each row execute function payment_fits();

grant select, insert, update (body) on fee_settings to auxzon_app;
create policy see on fee_settings for select to auxzon_app using (id = ctx_firm() and is_lead());
create policy add on fee_settings for insert to auxzon_app with check (id = ctx_firm() and coalesce(ctx_role() = 'partner', false));
create policy edit on fee_settings for update to auxzon_app using (id = ctx_firm() and coalesce(ctx_role() = 'partner', false)) with check (id = ctx_firm());

-- The only way to issue. The number follows the Indian financial year, with none left out. Says why not, or the number.
create function issue_fee_note(x uuid, seen int, final bytea) returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare f fee_notes; d date := today_india(); y text; k int;
begin
  select * into f from fee_notes where id = x for update;
  if not found or ctx_support() or not can_see_matter(f.matter_id) or not is_lead() then raise exception 'not allowed' using errcode = '42501'; end if;
  if f.status <> 'draft' then return 'done'; end if;
  if f.rev <> seen then return 'changed'; end if;
  if (select sample from matters where id = f.matter_id) then return 'sample'; end if;
  if not exists (select 1 from parties p where p.matter_id = f.matter_id and p.client_id = f.client_id) then return 'client'; end if;
  if f.due < d then return 'due'; end if;
  y := case when extract(month from d) >= 4 then extract(year from d)::int || '-' || lpad(((extract(year from d)::int + 1) % 100)::text, 2, '0') else (extract(year from d)::int - 1) || '-' || lpad((extract(year from d)::int % 100)::text, 2, '0') end;
  insert into fee_counters as c values (f.firm_id, y, 1) on conflict (firm_id, year) do update set n = c.n + 1 returning c.n into k;
  update fee_notes set status = 'issued', number = 'FN/' || y || '/' || lpad(k::text, 4, '0'), on_date = d, body = final, issued_by = ctx_user(), issued_at = now() where id = x;
  return 'FN/' || y || '/' || lpad(k::text, 4, '0');
end $$;
-- A cancelled note keeps its number, and its time and expenses can be billed again.
create function cancel_fee_note(x uuid) returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare n fee_notes;
begin
  select * into n from fee_notes where id = x for update;
  if not found or ctx_support() or not can_see_matter(n.matter_id) or not is_lead() then raise exception 'not allowed' using errcode = '42501'; end if;
  if n.status <> 'issued' then return 'done'; end if;
  if exists (select 1 from fee_payments where fee_note_id = x) then return 'paid'; end if;
  update fee_notes set status = 'cancelled' where id = x; update work set fee_note_id = null where fee_note_id = x;
  return 'ok';
end $$;
revoke execute on function issue_fee_note(uuid, int, bytea), cancel_fee_note(uuid) from public;
grant execute on function issue_fee_note(uuid, int, bytea), cancel_fee_note(uuid) to auxzon_app;

-- Not for our support team. When a plan has ended, money that comes in can still be written down.
do $$ declare t text; begin
  foreach t in array array['contacts', 'work', 'fee_notes', 'fee_payments', 'fee_settings'] loop
    execute format('create policy support_no_see on %I as restrictive for select to auxzon_app using ((select not ctx_support()))', t);
    execute format('create policy support_no_add on %I as restrictive for insert to auxzon_app with check ((select not ctx_support()))', t);
    execute format('create policy support_no_edit on %I as restrictive for update to auxzon_app using ((select not ctx_support()))', t);
    if t <> 'fee_settings' then execute format('create policy support_no_remove on %I as restrictive for delete to auxzon_app using ((select not ctx_support()))', t); end if;
  end loop;
  foreach t in array array['contacts', 'work', 'fee_notes'] loop
    execute format('create policy plan_no_add on %I as restrictive for insert to auxzon_app with check ((select plan_open()))', t);
  end loop;
end $$;

-- A summary of consultation notes by AI. Only the notes and the case's own details are sent.
alter table jobs add column contact_id uuid references contacts on delete cascade;
grant insert (contact_id) on jobs to auxzon_app;
create unique index one_active_notes on jobs (contact_id) where status in ('queued', 'running');
create index on jobs (contact_id, created_at desc) where contact_id is not null;
alter table jobs drop constraint jobs_kind_check;
alter table jobs add constraint jobs_kind_check check (kind in ('extract', 'transcribe', 'chronology', 'answer', 'draft', 'order', 'update', 'summary', 'clauses', 'check', 'strategy', 'research', 'notes')
  and (matter_id is null) = (authority_id is not null or research_id is not null) and (authority_id is null or kind in ('extract', 'transcribe')) and (kind = 'research') = (research_id is not null)
  and (kind in ('chronology', 'answer', 'draft', 'update', 'strategy', 'research', 'notes') or authority_id is not null) = (document_id is null)
  and (kind = 'answer') = (question_id is not null) and (kind = 'draft') = (draft_id is not null) and (kind = 'update') = (update_id is not null) and (kind = 'notes') = (contact_id is not null)
  and (kind = 'check') = (check_as is not null) and (kind = 'check' or check_answers is null));
drop policy add on jobs;
create policy add on jobs for insert to auxzon_app
  with check (firm_id = ctx_firm() and requested_by = ctx_user() and case
    when authority_id is not null then may_edit_authority(authority_id)
    when research_id is not null then is_lawyer() and exists (select 1 from research x where x.id = research_id and x.asked_by = ctx_user())
    else can_see_matter(matter_id) and case when kind in ('chronology', 'strategy') then ai_on_matter(matter_id)
      when kind = 'answer' then ai_on_matter(matter_id) and exists (select 1 from questions x where x.id = question_id and x.matter_id = jobs.matter_id)
      when kind = 'draft' then ai_on_matter(matter_id) and exists (select 1 from drafts x where x.id = draft_id and x.matter_id = jobs.matter_id)
      when kind = 'update' then ai_on_matter(matter_id) and exists (select 1 from client_updates x where x.id = update_id and x.matter_id = jobs.matter_id)
      when kind = 'notes' then ai_on_matter(matter_id) and is_lawyer() and exists (select 1 from contacts x where x.id = contact_id and x.matter_id = jobs.matter_id and (x.made_by = ctx_user() or is_lead()))
      else exists (select 1 from documents d where d.id = document_id and d.matter_id = jobs.matter_id) and (kind = 'extract' or ai_may_read(document_id)) end end);

-- The same as before. Someone waits for a summary of notes too.
create or replace function claim_job() returns table (id uuid, firm_id uuid, matter_id uuid, document_id uuid, authority_id uuid, research_id uuid, kind text, only_pages int[], requested_by uuid, created_at timestamptz)
language plpgsql security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
  update jobs set status = 'failed', finished_at = now(), message = 'This stopped unexpectedly. Please try again.'
    where status = 'running' and beat_at < now() - interval '3 minutes' and attempts >= 3;
  return query update jobs j set status = 'running', beat_at = now(), attempts = j.attempts + 1
    where j.id = (select x.id from jobs x left join (select r.firm_id, count(*) as n from jobs r where r.status = 'running' and r.beat_at >= now() - interval '3 minutes' group by r.firm_id) b on b.firm_id = x.firm_id
                  where x.status = 'queued' or (x.status = 'running' and x.beat_at < now() - interval '3 minutes')
                  order by coalesce(b.n, 0), x.kind not in ('answer', 'order', 'update', 'research', 'notes'), x.created_at for update of x skip locked limit 1)
    returning j.id, j.firm_id, j.matter_id, j.document_id, j.authority_id, j.research_id, j.kind, j.only_pages, j.requested_by, j.created_at;
end $$;
