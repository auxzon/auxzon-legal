-- Chronology, points to check, parties, disputes and a summary for each case, with the quotes they rest on.

-- Encrypts what is written about a case. Made the first time it is needed, and itself encrypted with the master key.
alter table matters add column notes_key text;
create function matter_notes_key(m uuid, fresh text) returns text language sql security definer set search_path = public, pg_temp as
  $$ update matters set notes_key = coalesce(notes_key, fresh) where id = m and can_see_matter(m) returning notes_key $$;

create function ai_on_matter(m uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from matters x where x.id = m and can_see_matter(x.id) and x.ai_allowed and ctx_role() in ('partner', 'senior', 'junior'))
$$;

create table findings (
  id uuid primary key,
  firm_id uuid not null references firms,
  matter_id uuid not null,
  kind text not null check (kind in ('event', 'point', 'party', 'dispute', 'summary')),
  body bytea not null,              -- encrypted with the case's notes_key
  first_body bytea,                 -- what the AI wrote, once a person has changed it
  origin text not null check (origin in ('ai', 'person')),
  state text not null default 'new' check (state in ('new', 'accepted', 'rejected')),
  made_by uuid not null,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default clock_timestamp(), -- keeps the order within one run: most important first
  foreign key (matter_id, firm_id) references matters (id, firm_id),
  foreign key (made_by, firm_id) references users (id, firm_id),
  foreign key (reviewed_by, firm_id) references users (id, firm_id)
);
create index on findings (matter_id);

-- Whether a quote is really on its page is not stored. It is worked out each time from the page as it is now.
create table finding_sources (
  id uuid primary key,
  finding_id uuid not null references findings on delete cascade,
  document_id uuid not null references documents on delete cascade,
  firm_id uuid not null references firms,
  ord int not null,
  n int not null check (n > 0),
  quote bytea not null              -- encrypted with the document's own key, so it dies with the document
);
create index on finding_sources (finding_id);
create index on finding_sources (document_id);

alter table findings enable row level security;
alter table finding_sources enable row level security;
grant execute on function matter_notes_key(uuid, text), ai_on_matter(uuid) to auxzon_app;

grant select, insert, delete, update (body, first_body, state, reviewed_by, reviewed_at) on findings to auxzon_app;
create policy see on findings for select to auxzon_app using (can_see_matter(matter_id));
create policy add on findings for insert to auxzon_app
  with check (firm_id = ctx_firm() and made_by = ctx_user() and can_see_matter(matter_id) and ctx_role() in ('partner', 'senior', 'junior')
    and ((origin = 'person' and state = 'accepted') or (origin = 'ai' and state = 'new' and ai_on_matter(matter_id))));
create policy review on findings for update to auxzon_app
  using (can_see_matter(matter_id) and ctx_role() in ('partner', 'senior', 'junior'))
  with check (firm_id = ctx_firm() and reviewed_by = ctx_user());
-- A new run may clear only what no person has touched.
create policy clear on findings for delete to auxzon_app
  using (can_see_matter(matter_id) and ctx_role() in ('partner', 'senior', 'junior') and origin = 'ai' and state = 'new' and first_body is null);

grant select, insert on finding_sources to auxzon_app;
create policy see on finding_sources for select to auxzon_app using (can_see_document(document_id));
create policy add on finding_sources for insert to auxzon_app
  with check (firm_id = ctx_firm() and ctx_role() in ('partner', 'senior', 'junior') and can_see_document(document_id)
    and exists (select 1 from findings f join documents d on d.matter_id = f.matter_id where f.id = finding_id and d.id = document_id));

-- A chronology is a job for a whole case, not one document.
alter table jobs alter column document_id drop not null;
alter table jobs drop constraint jobs_kind_check;
alter table jobs add constraint jobs_kind_check check (kind in ('extract', 'transcribe', 'chronology') and (kind = 'chronology') = (document_id is null));
create unique index one_active_chronology on jobs (matter_id) where kind = 'chronology' and status in ('queued', 'running');
create index on jobs (matter_id, created_at desc) where kind = 'chronology';
drop policy add on jobs;
create policy add on jobs for insert to auxzon_app
  with check (firm_id = ctx_firm() and requested_by = ctx_user() and can_see_matter(matter_id)
    and case when kind = 'chronology' then ai_on_matter(matter_id)
      else exists (select 1 from documents d where d.id = document_id and d.matter_id = jobs.matter_id) and (kind = 'extract' or ai_may_read(document_id)) end);
