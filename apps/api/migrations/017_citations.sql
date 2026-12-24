-- An advocate opened a judgment cited in a draft and compared it with what the paragraph says. Without a row here it is not verified.
create table draft_citations (
  id uuid primary key,
  draft_id uuid not null references drafts on delete cascade,
  firm_id uuid not null references firms,
  body bytea not null,              -- the citation, the paragraph's fingerprint and where it was read, encrypted with the case's notes_key
  checked_by uuid not null,
  checked_at timestamptz not null default clock_timestamp(),
  foreign key (checked_by, firm_id) references users (id, firm_id)
);
create index on draft_citations (draft_id, checked_at);
alter table draft_citations enable row level security;
-- No update: a check is made or taken back, never changed.
grant select, insert, delete on draft_citations to auxzon_app;
create policy see on draft_citations for select to auxzon_app using (exists (select 1 from drafts d where d.id = draft_id));
create policy add on draft_citations for insert to auxzon_app
  with check (firm_id = ctx_firm() and checked_by = ctx_user() and ctx_role() in ('partner', 'senior', 'junior') and exists (select 1 from drafts d where d.id = draft_id));
create policy remove on draft_citations for delete to auxzon_app
  using (firm_id = ctx_firm() and ctx_role() in ('partner', 'senior', 'junior') and exists (select 1 from drafts d where d.id = draft_id));
create policy support_no_add on draft_citations as restrictive for insert to auxzon_app with check ((select not ctx_support()));
create policy support_no_remove on draft_citations as restrictive for delete to auxzon_app using ((select not ctx_support()));
create policy plan_no_add on draft_citations as restrictive for insert to auxzon_app with check ((select plan_open()));
