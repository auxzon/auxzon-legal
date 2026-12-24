-- What AI found in a court's order: the next date, what happened and what was directed. Nothing here is on the calendar
-- until a person confirms it, and what goes there is what that person confirmed.

create table order_readings (
  id uuid primary key,
  firm_id uuid not null,
  matter_id uuid not null,
  document_id uuid not null unique references documents on delete cascade,  -- reading a paper again replaces the last reading
  body bytea not null,              -- encrypted with the case's notes_key
  state text not null default 'new' check (state in ('new', 'confirmed', 'dismissed')),
  asked_by uuid not null,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  foreign key (matter_id, firm_id) references matters (id, firm_id) on delete cascade,
  foreign key (asked_by, firm_id) references users (id, firm_id),
  foreign key (reviewed_by, firm_id) references users (id, firm_id)
);
create index on order_readings (matter_id);
-- As with answers, whether a quote is on its page is worked out each time and never stored.
create table order_sources (
  id uuid primary key,
  reading_id uuid not null references order_readings on delete cascade,
  document_id uuid not null references documents on delete cascade,
  firm_id uuid not null references firms,
  line int not null,
  ord int not null,
  n int not null check (n > 0),
  quote bytea not null              -- encrypted with the document's own key
);
create index on order_sources (reading_id);
create index on order_sources (document_id);

alter table order_readings enable row level security;
alter table order_sources enable row level security;
grant select, insert, delete, update (state, reviewed_by, reviewed_at) on order_readings to auxzon_app;
create policy see on order_readings for select to auxzon_app using (can_see_matter(matter_id));
create policy add on order_readings for insert to auxzon_app
  with check (firm_id = ctx_firm() and asked_by = ctx_user() and state = 'new' and reviewed_by is null and ai_may_read(document_id)
    and exists (select 1 from documents d where d.id = document_id and d.matter_id = order_readings.matter_id));
-- Everyone on the case keeps its dates, so everyone on it may confirm. It is done once, and in one's own name.
create policy review on order_readings for update to auxzon_app using (can_see_matter(matter_id) and state = 'new') with check (reviewed_by = ctx_user() and state <> 'new');
create policy remove on order_readings for delete to auxzon_app using (can_see_matter(matter_id) and ctx_role() in ('partner', 'senior', 'junior'));
grant select, insert, delete on order_sources to auxzon_app;
create policy see on order_sources for select to auxzon_app using (can_see_document(document_id));
create policy add on order_sources for insert to auxzon_app
  with check (firm_id = ctx_firm() and ai_may_read(document_id) and exists (select 1 from order_readings r where r.id = reading_id and r.document_id = order_sources.document_id));
create policy remove on order_sources for delete to auxzon_app using (can_see_document(document_id) and ctx_role() in ('partner', 'senior', 'junior'));
do $$ declare t text; begin
  foreach t in array array['order_readings','order_sources'] loop
    execute format('create policy support_no_add on %I as restrictive for insert to auxzon_app with check ((select not ctx_support()))', t);
    execute format('create policy support_no_edit on %I as restrictive for update to auxzon_app using ((select not ctx_support()))', t);
    execute format('create policy support_no_remove on %I as restrictive for delete to auxzon_app using ((select not ctx_support()))', t);
  end loop;
end $$;

-- The rule for adding jobs already covers this kind: the paper must be in the case, and AI must be allowed to read it.
alter table jobs drop constraint jobs_kind_check;
alter table jobs add constraint jobs_kind_check check (kind in ('extract', 'transcribe', 'chronology', 'answer', 'draft', 'order')
  and (kind in ('chronology', 'answer', 'draft')) = (document_id is null) and (kind = 'answer') = (question_id is not null) and (kind = 'draft') = (draft_id is not null));

-- The same as before, except that an order goes ahead of long work, as a question does.
create or replace function claim_job() returns table (id uuid, firm_id uuid, matter_id uuid, document_id uuid, kind text, only_pages int[], requested_by uuid, created_at timestamptz)
language plpgsql security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
  update jobs set status = 'failed', finished_at = now(), message = 'This stopped unexpectedly. Please try again.'
    where status = 'running' and beat_at < now() - interval '3 minutes' and attempts >= 3;
  return query update jobs j set status = 'running', beat_at = now(), attempts = j.attempts + 1
    where j.id = (select x.id from jobs x where x.status = 'queued' or (x.status = 'running' and x.beat_at < now() - interval '3 minutes')
                  order by x.kind not in ('answer', 'order'), x.created_at for update skip locked limit 1)
    returning j.id, j.firm_id, j.matter_id, j.document_id, j.kind, j.only_pages, j.requested_by, j.created_at;
end $$;
