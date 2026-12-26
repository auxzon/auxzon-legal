-- Type of case, filing deadlines that an advocate confirms, case briefs, and summaries of judgments in the library.

alter table matters add column kind text not null default '' check (length(kind) <= 40);
grant insert (kind), update (kind) on matters to auxzon_app;

create table deadlines (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null,
  matter_id uuid not null,
  what text not null check (length(what) between 1 and 200),
  due date not null,
  basis text not null default '' check (length(basis) <= 500),   -- the provision or order it rests on
  start_on date,                                                 -- how it was counted, if it was
  span int check (span between 1 and 1000),
  unit text check (unit in ('days', 'months')),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  confirmed_by uuid,
  confirmed_at timestamptz,
  done_on date,
  done_by uuid,
  check ((start_on is null) = (span is null) and (span is null) = (unit is null)),
  check ((confirmed_by is null) = (confirmed_at is null)),
  check ((done_on is null) = (done_by is null)),
  foreign key (matter_id, firm_id) references matters (id, firm_id) on delete cascade,
  foreign key (created_by, firm_id) references users (id, firm_id) on delete cascade,
  foreign key (confirmed_by, firm_id) references users (id, firm_id) on delete cascade,
  foreign key (done_by, firm_id) references users (id, firm_id) on delete cascade
);
create index on deadlines (matter_id, due);
create index on deadlines (firm_id, due) where done_on is null;
alter table deadlines enable row level security;
grant select, insert (id, firm_id, matter_id, what, due, basis, start_on, span, unit, created_by), update (what, due, basis, start_on, span, unit, done_on), delete on deadlines to auxzon_app;
create policy see on deadlines for select to auxzon_app using (can_see_matter(matter_id));
create policy add on deadlines for insert to auxzon_app with check (firm_id = ctx_firm() and created_by = ctx_user() and can_see_matter(matter_id));
create policy edit on deadlines for update to auxzon_app using (can_see_matter(matter_id)) with check (firm_id = ctx_firm());
create policy remove on deadlines for delete to auxzon_app using (can_see_matter(matter_id) and is_lawyer());

-- A changed date, or a changed reason for it, is no longer the one that was confirmed.
create function deadline_changed() returns trigger language plpgsql as $$
begin
  if current_user <> 'auxzon_app' then return new; end if;
  if (new.due, new.what, new.basis, new.start_on, new.span, new.unit) is distinct from (old.due, old.what, old.basis, old.start_on, old.span, old.unit) then new.confirmed_by := null; new.confirmed_at := null; end if;
  if new.done_on is distinct from old.done_on then new.done_by := case when new.done_on is null then null else ctx_user() end; end if;
  return new;
end $$;
create trigger deadline_changed before update on deadlines for each row execute function deadline_changed();
-- The only way to confirm one: an advocate on the case, for the date they saw.
create function confirm_deadline(d uuid, seen_due date, seen_what text) returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if ctx_support() or not is_lawyer() then raise exception 'advocates only' using errcode = '42501'; end if;
  update deadlines set confirmed_by = ctx_user(), confirmed_at = now() where id = d and firm_id = ctx_firm() and can_see_matter(matter_id) and due = seen_due and what = seen_what and done_on is null;
  return found;
end $$;
revoke all on function confirm_deadline(uuid, date, text) from public;
grant execute on function confirm_deadline(uuid, date, text) to auxzon_app;

-- One email in the evening about hearings and filing dates. Dates that no advocate has confirmed are only counted, as something to look at.
drop function claim_reminder(date);
create function claim_reminder(d date) returns table (user_id uuid, email text, hearings int, first_at time, week int, missed int, due int, due3 int, due7 int, loose int) language plpgsql security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare r record;
begin
  if d not between today_india() and today_india() + 1 then return; end if;
  for r in
    with x as (select h.matter_id, h.on_date, h.at, 'h' as k from hearings h where h.on_date in (d, d + 6) and h.result = ''
      union all select t.matter_id, t.due, null, case when t.confirmed_by is null then 'l' else 'd' end from deadlines t where t.due in (d - 1, d, d + 2, d + 6) and t.done_on is null)
    select u.id, u.email, count(*) filter (where k = 'h' and x.on_date = d)::int as n, min(x.at) filter (where k = 'h' and x.on_date = d) as first_at, count(*) filter (where k = 'h' and x.on_date = d + 6)::int as week,
        count(*) filter (where k = 'd' and x.on_date = d - 1)::int as missed, count(*) filter (where k = 'd' and x.on_date = d)::int as due, count(*) filter (where k = 'd' and x.on_date = d + 2)::int as due3, count(*) filter (where k = 'd' and x.on_date = d + 6)::int as due7,
        count(*) filter (where k = 'l')::int as loose
      from x join matters m on m.id = x.matter_id and m.status = 'open' and not m.sample join matter_members mm on mm.matter_id = m.id join users u on u.id = mm.user_id and u.active and u.reminders
      group by u.id loop
    insert into reminders (user_id, day) values (r.id, d) on conflict (user_id, day) do update set claimed_at = now() where reminders.sent_at is null and reminders.claimed_at < now() - interval '10 minutes';
    if found then return query select r.id, r.email, r.n, r.first_at, r.week, r.missed, r.due, r.due3, r.due7, r.loose; return; end if;
  end loop;
end $$;
revoke all on function claim_reminder(date) from public;
grant execute on function claim_reminder(date) to auxzon_app;

-- A brief of the case, for the office. It goes through the same versions and approval as any draft.
alter table formats drop constraint formats_kind_check;
alter table formats add constraint formats_kind_check check (kind in ('written_statement', 'plaint', 'affidavit', 'application', 'objection', 'bail', 'maintenance', 'divorce', 'submissions', 'legal_notice', 'reply_notice', 'agreement', 'opinion', 'case_brief'));
alter table drafts drop constraint drafts_kind_check;
alter table drafts add constraint drafts_kind_check check (kind in ('written_statement', 'plaint', 'affidavit', 'application', 'objection', 'bail', 'maintenance', 'divorce', 'submissions', 'legal_notice', 'reply_notice', 'agreement', 'opinion', 'case_brief'));

-- AI's summary of one judgment. A new one replaces the last. Whether a quote is on its page is worked out each time it is shown.
create table digests (
  id uuid primary key,              -- the judgment
  firm_id uuid not null,
  body bytea not null,              -- the lines and their passages, encrypted
  unread int not null default 0,    -- pages that had no text yet
  made_by uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  checked_by uuid,
  checked_at timestamptz,
  check ((checked_by is null) = (checked_at is null)),
  foreign key (id, firm_id) references authorities (id, firm_id) on delete cascade,
  foreign key (made_by, firm_id) references users (id, firm_id) on delete cascade,
  foreign key (checked_by, firm_id) references users (id, firm_id) on delete cascade
);
alter table digests enable row level security;
grant select, insert (id, firm_id, body, unread, made_by), update (checked_by, checked_at), delete on digests to auxzon_app;
create policy see on digests for select to auxzon_app using (can_see_authority(id));
create policy add on digests for insert to auxzon_app with check (firm_id = ctx_firm() and made_by = ctx_user() and is_lawyer() and can_see_authority(id));
create policy review on digests for update to auxzon_app using (can_see_authority(id) and is_lawyer() and checked_by is null) with check (firm_id = ctx_firm() and checked_by = ctx_user());
create policy remove on digests for delete to auxzon_app using (can_see_authority(id) and is_lawyer());

do $$ declare t text; begin
  foreach t in array array['deadlines', 'digests'] loop
    execute format('create policy support_no_add on %I as restrictive for insert to auxzon_app with check ((select not ctx_support()))', t);
    execute format('create policy support_no_edit on %I as restrictive for update to auxzon_app using ((select not ctx_support()))', t);
    execute format('create policy support_no_remove on %I as restrictive for delete to auxzon_app using ((select not ctx_support()))', t);
  end loop;
end $$;
create policy plan_no_add on digests as restrictive for insert to auxzon_app with check ((select plan_open()));

alter table jobs drop constraint jobs_kind_check;
alter table jobs add constraint jobs_kind_check check (kind in ('extract', 'transcribe', 'chronology', 'answer', 'draft', 'order', 'update', 'summary', 'clauses', 'check', 'strategy', 'research', 'notes', 'translate', 'digest')
  and (matter_id is null) = (authority_id is not null or research_id is not null) and (authority_id is null or kind in ('extract', 'transcribe', 'digest')) and (kind <> 'digest' or authority_id is not null) and (kind = 'research') = (research_id is not null)
  and (kind in ('chronology', 'answer', 'draft', 'update', 'strategy', 'research', 'notes') or authority_id is not null) = (document_id is null)
  and (kind = 'answer') = (question_id is not null) and (kind = 'draft') = (draft_id is not null) and (kind = 'update') = (update_id is not null) and (kind = 'notes') = (contact_id is not null) and (kind = 'translate') = (translation_id is not null)
  and (kind = 'check') = (check_as is not null) and (kind = 'check' or check_answers is null));
drop policy add on jobs;
create policy add on jobs for insert to auxzon_app
  with check (firm_id = ctx_firm() and requested_by = ctx_user() and case
    when kind = 'digest' then is_lawyer() and can_see_authority(authority_id)
    when authority_id is not null then may_edit_authority(authority_id)
    when research_id is not null then is_lawyer() and exists (select 1 from research x where x.id = research_id and x.asked_by = ctx_user())
    else can_see_matter(matter_id) and case when kind in ('chronology', 'strategy') then ai_on_matter(matter_id)
      when kind = 'answer' then ai_on_matter(matter_id) and exists (select 1 from questions x where x.id = question_id and x.matter_id = jobs.matter_id)
      when kind = 'draft' then ai_on_matter(matter_id) and exists (select 1 from drafts x where x.id = draft_id and x.matter_id = jobs.matter_id)
      when kind = 'update' then ai_on_matter(matter_id) and exists (select 1 from client_updates x where x.id = update_id and x.matter_id = jobs.matter_id)
      when kind = 'notes' then ai_on_matter(matter_id) and is_lawyer() and exists (select 1 from contacts x where x.id = contact_id and x.matter_id = jobs.matter_id and (x.made_by = ctx_user() or is_lead()))
      else exists (select 1 from documents d where d.id = document_id and d.matter_id = jobs.matter_id) and (kind = 'extract' or ai_may_read(document_id)) end end);
