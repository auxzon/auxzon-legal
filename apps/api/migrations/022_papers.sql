-- What kind of paper each document is, a short summary of it, and a review of the clauses of an agreement.
-- AI suggests, and an advocate says that they have checked it. Nothing here is used in a draft.

alter table documents add column type text not null default '' check (length(type) <= 40);
alter table documents add column type_ai boolean not null default false;   -- chosen by AI, and not yet by a person
grant update (type, type_ai) on documents to auxzon_app;

create table paper_reviews (
  id uuid primary key,
  firm_id uuid not null,
  matter_id uuid not null,
  document_id uuid not null references documents on delete cascade,
  kind text not null check (kind in ('summary', 'clauses')),
  body bytea not null,              -- encrypted with the case's notes_key
  state text not null default 'new' check (state in ('new', 'checked')),
  asked_by uuid not null,
  checked_by uuid,
  checked_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  unique (document_id, kind),       -- a new one replaces the last
  check ((state = 'checked') = (checked_by is not null)),
  foreign key (matter_id, firm_id) references matters (id, firm_id) on delete cascade,
  foreign key (asked_by, firm_id) references users (id, firm_id),
  foreign key (checked_by, firm_id) references users (id, firm_id)
);
create index on paper_reviews (matter_id);
-- As with answers, whether a quote is on its page is worked out each time and never stored.
create table review_sources (
  id uuid primary key,
  review_id uuid not null references paper_reviews on delete cascade,
  document_id uuid not null references documents on delete cascade,
  firm_id uuid not null references firms,
  line int not null,
  ord int not null,
  n int not null check (n > 0),
  quote bytea not null              -- encrypted with the document's own key
);
create index on review_sources (review_id);
create index on review_sources (document_id);

alter table paper_reviews enable row level security;
alter table review_sources enable row level security;
grant select, insert, delete, update (state, checked_by, checked_at) on paper_reviews to auxzon_app;
create policy see on paper_reviews for select to auxzon_app using (can_see_matter(matter_id));
create policy add on paper_reviews for insert to auxzon_app
  with check (firm_id = ctx_firm() and asked_by = ctx_user() and state = 'new' and ai_may_read(document_id)
    and exists (select 1 from documents d where d.id = document_id and d.matter_id = paper_reviews.matter_id));
-- Only an advocate can say that it was checked, once, and in their own name.
create policy review on paper_reviews for update to auxzon_app using (can_see_matter(matter_id) and state = 'new' and ctx_role() in ('partner', 'senior', 'junior'))
  with check (checked_by = ctx_user() and state = 'checked');
create policy remove on paper_reviews for delete to auxzon_app using (can_see_matter(matter_id) and ctx_role() in ('partner', 'senior', 'junior'));
grant select, insert, delete on review_sources to auxzon_app;
create policy see on review_sources for select to auxzon_app using (can_see_document(document_id));
create policy add on review_sources for insert to auxzon_app
  with check (firm_id = ctx_firm() and ai_may_read(document_id) and exists (select 1 from paper_reviews r where r.id = review_id and r.document_id = review_sources.document_id));
create policy remove on review_sources for delete to auxzon_app using (can_see_document(document_id) and ctx_role() in ('partner', 'senior', 'junior'));
do $$ declare t text; begin
  foreach t in array array['paper_reviews','review_sources'] loop
    execute format('create policy support_no_add on %I as restrictive for insert to auxzon_app with check ((select not ctx_support()))', t);
    execute format('create policy support_no_edit on %I as restrictive for update to auxzon_app using ((select not ctx_support()))', t);
    execute format('create policy support_no_remove on %I as restrictive for delete to auxzon_app using ((select not ctx_support()))', t);
  end loop;
end $$;

-- The rule for adding jobs already covers both kinds: the paper must be in the case, and AI must be allowed to read it.
alter table jobs drop constraint jobs_kind_check;
alter table jobs add constraint jobs_kind_check check (kind in ('extract', 'transcribe', 'chronology', 'answer', 'draft', 'order', 'update', 'summary', 'clauses')
  and (kind in ('chronology', 'answer', 'draft', 'update')) = (document_id is null) and (kind = 'answer') = (question_id is not null) and (kind = 'draft') = (draft_id is not null) and (kind = 'update') = (update_id is not null));
