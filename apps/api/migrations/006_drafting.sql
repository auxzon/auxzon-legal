-- Comments on drafts, sources added by hand, and the firm's own page layout.
create table draft_comments (
  id uuid primary key,
  draft_id uuid not null references drafts on delete cascade,
  firm_id uuid not null references firms,
  line text not null,               -- the paragraph's id, which it keeps from version to version
  body bytea not null,              -- encrypted with the case's notes_key
  made_by uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  resolved_by uuid,
  resolved_at timestamptz,
  foreign key (made_by, firm_id) references users (id, firm_id),
  foreign key (resolved_by, firm_id) references users (id, firm_id)
);
create index on draft_comments (draft_id, created_at);
alter table draft_comments enable row level security;
grant select, insert, delete, update (resolved_by, resolved_at) on draft_comments to auxzon_app;
create policy see on draft_comments for select to auxzon_app using (exists (select 1 from drafts d where d.id = draft_id));
create policy add on draft_comments for insert to auxzon_app
  with check (firm_id = ctx_firm() and made_by = ctx_user() and resolved_by is null and exists (select 1 from drafts d where d.id = draft_id));
create policy resolve on draft_comments for update to auxzon_app
  using (resolved_by is null and ctx_role() in ('partner', 'senior', 'junior') and exists (select 1 from drafts d where d.id = draft_id))
  with check (resolved_by = ctx_user());
create policy remove on draft_comments for delete to auxzon_app
  using (made_by = ctx_user() and exists (select 1 from drafts d where d.id = draft_id));

-- A person may cite a paper that is kept from AI, since nothing is sent anywhere. "Do not quote" still holds for everyone.
alter table draft_sources add column by_person boolean not null default false;
drop policy add on draft_sources;
create policy add on draft_sources for insert to auxzon_app
  with check (firm_id = ctx_firm() and ctx_role() in ('partner', 'senior', 'junior') and (by_person or ai_may_read(document_id))
    and exists (select 1 from drafts x join documents d on d.matter_id = x.matter_id where x.id = draft_id and d.id = document_id and not d.do_not_quote));

-- Font, margins, letterhead and footer taken from a firm's Word file. There is no way to change it later, so it is part of what a partner approves.
alter table formats add column look bytea;  -- encrypted with the master key
alter table drafts add column look bytea;   -- a copy from the day the draft was made, encrypted with the case's notes_key
