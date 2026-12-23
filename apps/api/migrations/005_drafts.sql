-- The firm's own formats, and drafts made from a case's accepted entries. Every saved version of a draft is kept as it was.
create table formats (
  id uuid primary key,
  firm_id uuid not null references firms,
  kind text not null check (kind in ('written_statement', 'plaint', 'legal_notice', 'reply_notice', 'affidavit', 'application')),
  name text not null,
  body bytea not null,              -- encrypted with the master key
  rev int not null default 1,       -- goes up with each change, so that a partner approves exactly the text they read
  made_by uuid not null,
  approved_by uuid,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (made_by, firm_id) references users (id, firm_id),
  foreign key (approved_by, firm_id) references users (id, firm_id)
);
create index on formats (firm_id);

create table drafts (
  id uuid primary key,
  firm_id uuid not null references firms,
  matter_id uuid not null,
  kind text not null check (kind in ('written_statement', 'plaint', 'legal_notice', 'reply_notice', 'affidavit', 'application')),
  format_id uuid references formats on delete set null,
  standard boolean not null,        -- made from the outline that comes with the product
  format_name text not null,
  answers_id uuid references documents on delete set null, -- the plaint or notice being answered
  note bytea not null,              -- the advocate's instructions, encrypted with the case's notes_key
  made_by uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  foreign key (matter_id, firm_id) references matters (id, firm_id),
  foreign key (made_by, firm_id) references users (id, firm_id)
);
create index on drafts (matter_id, created_at desc);

create table draft_versions (
  id uuid primary key,
  draft_id uuid not null references drafts on delete cascade,
  firm_id uuid not null references firms,
  n int not null check (n > 0),
  origin text not null check (origin in ('ai', 'person') and (origin = 'person' or n = 1)), -- the AI never writes over a person's work
  body bytea not null,              -- encrypted with the case's notes_key
  made_by uuid not null,
  as_role role not null,            -- the role they had at the time
  created_at timestamptz not null default now(),
  approved_by uuid,
  approved_at timestamptz,
  unique (draft_id, n),
  foreign key (made_by, firm_id) references users (id, firm_id),
  foreign key (approved_by, firm_id) references users (id, firm_id)
);

create table draft_sources (
  id uuid primary key,              -- named by the paragraphs that rest on it, in any version
  draft_id uuid not null references drafts on delete cascade,
  document_id uuid not null references documents on delete cascade,
  firm_id uuid not null references firms,
  n int not null check (n > 0),
  quote bytea not null              -- encrypted with the document's own key
);
create index on draft_sources (draft_id);
create index on draft_sources (document_id);

alter table formats enable row level security;
alter table drafts enable row level security;
alter table draft_versions enable row level security;
alter table draft_sources enable row level security;

grant select, insert, delete, update (name, body, rev, approved_by, approved_at) on formats to auxzon_app;
create policy see on formats for select to auxzon_app using (firm_id = ctx_firm() and ctx_role() is not null);
create policy add on formats for insert to auxzon_app
  with check (firm_id = ctx_firm() and made_by = ctx_user() and approved_by is null and ctx_role() in ('partner', 'senior', 'junior'));
-- Whatever anyone else changes loses its approval.
create policy edit on formats for update to auxzon_app
  using (firm_id = ctx_firm() and ctx_role() in ('partner', 'senior', 'junior'))
  with check (firm_id = ctx_firm() and (approved_by is null or (approved_by = ctx_user() and ctx_role() = 'partner')));
create policy remove on formats for delete to auxzon_app
  using (firm_id = ctx_firm() and (ctx_role() = 'partner' or (made_by = ctx_user() and approved_by is null)));

grant select, insert, delete on drafts to auxzon_app;
create policy see on drafts for select to auxzon_app using (can_see_matter(matter_id));
create policy add on drafts for insert to auxzon_app
  with check (firm_id = ctx_firm() and made_by = ctx_user() and ai_on_matter(matter_id)
    and (standard or exists (select 1 from formats f where f.id = format_id and f.approved_by is not null and f.kind = drafts.kind))
    and (answers_id is null or exists (select 1 from documents d where d.id = answers_id and d.matter_id = drafts.matter_id and not d.do_not_quote)));
create policy remove on drafts for delete to auxzon_app
  using (can_see_matter(matter_id) and (ctx_role() in ('partner', 'senior') or (made_by = ctx_user()
    and not exists (select 1 from draft_versions v where v.draft_id = drafts.id and v.approved_by is not null))));

-- A version's text can never be changed. It can only be approved, once.
grant select, insert, update (approved_by, approved_at) on draft_versions to auxzon_app;
create policy see on draft_versions for select to auxzon_app using (exists (select 1 from drafts d where d.id = draft_id));
create policy add on draft_versions for insert to auxzon_app
  with check (firm_id = ctx_firm() and made_by = ctx_user() and as_role = ctx_role() and approved_by is null and ctx_role() in ('partner', 'senior', 'junior')
    and exists (select 1 from drafts d where d.id = draft_id and (origin = 'person' or ai_on_matter(d.matter_id))));
create policy approve on draft_versions for update to auxzon_app
  using (approved_by is null and ctx_role() in ('partner', 'senior') and exists (select 1 from drafts d where d.id = draft_id))
  with check (approved_by = ctx_user());

grant select, insert on draft_sources to auxzon_app;
create policy see on draft_sources for select to auxzon_app using (can_see_document(document_id));
create policy add on draft_sources for insert to auxzon_app
  with check (firm_id = ctx_firm() and ai_may_read(document_id)
    and exists (select 1 from drafts x join documents d on d.matter_id = x.matter_id where x.id = draft_id and d.id = document_id and not d.do_not_quote));

alter table jobs add column draft_id uuid references drafts on delete cascade;
alter table jobs drop constraint jobs_kind_check;
alter table jobs add constraint jobs_kind_check check (kind in ('extract', 'transcribe', 'chronology', 'answer', 'draft')
  and (kind in ('chronology', 'answer', 'draft')) = (document_id is null) and (kind = 'answer') = (question_id is not null) and (kind = 'draft') = (draft_id is not null));
create unique index one_active_draft on jobs (draft_id) where status in ('queued', 'running');
create index on jobs (draft_id, created_at desc);
grant insert (draft_id) on jobs to auxzon_app;
drop policy add on jobs;
create policy add on jobs for insert to auxzon_app
  with check (firm_id = ctx_firm() and requested_by = ctx_user() and can_see_matter(matter_id)
    and case when kind = 'chronology' then ai_on_matter(matter_id)
      when kind = 'answer' then ai_on_matter(matter_id) and exists (select 1 from questions x where x.id = question_id and x.matter_id = jobs.matter_id)
      when kind = 'draft' then ai_on_matter(matter_id) and exists (select 1 from drafts x where x.id = draft_id and x.matter_id = jobs.matter_id)
      else exists (select 1 from documents d where d.id = document_id and d.matter_id = jobs.matter_id) and (kind = 'extract' or ai_may_read(document_id)) end);
