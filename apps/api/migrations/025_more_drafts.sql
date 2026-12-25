-- More kinds of document, and a check of a draft that was written elsewhere.
alter table formats drop constraint formats_kind_check;
alter table formats add constraint formats_kind_check check (kind in ('written_statement', 'plaint', 'affidavit', 'application', 'objection', 'bail', 'maintenance', 'divorce', 'submissions', 'legal_notice', 'reply_notice', 'agreement', 'opinion'));
alter table drafts drop constraint drafts_kind_check;
alter table drafts add constraint drafts_kind_check check (kind in ('written_statement', 'plaint', 'affidavit', 'application', 'objection', 'bail', 'maintenance', 'divorce', 'submissions', 'legal_notice', 'reply_notice', 'agreement', 'opinion'));

-- Our own draft is not evidence. It stays out of the chronology, the strategy and the answers.
alter table documents add column own_draft boolean not null default false;
grant update (own_draft) on documents to auxzon_app;

alter table paper_reviews drop constraint paper_reviews_kind_check;
alter table paper_reviews add constraint paper_reviews_kind_check check (kind in ('summary', 'clauses', 'check'));
-- Other papers that a check was given, directly or behind an accepted entry. When one of them is deleted, so is the check.
alter table paper_reviews add column used uuid[] not null default '{}';
-- A check compares the draft with other papers of the same case, so it may name them too.
drop policy add on review_sources;
create policy add on review_sources for insert to auxzon_app
  with check (firm_id = ctx_firm() and ai_may_read(document_id) and exists (select 1 from paper_reviews r where r.id = review_id and (r.document_id = review_sources.document_id
    or (r.kind = 'check' and exists (select 1 from documents d where d.id = review_sources.document_id and d.matter_id = r.matter_id)))));

-- What the draft is meant to be, and the paper it answers.
alter table jobs add column check_as text, add column check_answers uuid references documents on delete set null;
grant insert (check_as, check_answers) on jobs to auxzon_app;
alter table jobs drop constraint jobs_kind_check;
alter table jobs add constraint jobs_kind_check check (kind in ('extract', 'transcribe', 'chronology', 'answer', 'draft', 'order', 'update', 'summary', 'clauses', 'check', 'strategy', 'research')
  and (matter_id is null) = (authority_id is not null or research_id is not null) and (authority_id is null or kind in ('extract', 'transcribe')) and (kind = 'research') = (research_id is not null)
  and (kind in ('chronology', 'answer', 'draft', 'update', 'strategy', 'research') or authority_id is not null) = (document_id is null)
  and (kind = 'answer') = (question_id is not null) and (kind = 'draft') = (draft_id is not null) and (kind = 'update') = (update_id is not null)
  and (kind = 'check') = (check_as is not null) and (kind = 'check' or check_answers is null));
create policy check_answers on jobs as restrictive for insert to auxzon_app
  with check (check_answers is null or (check_answers <> document_id and ai_may_read(check_answers) and exists (select 1 from documents d where d.id = check_answers and d.matter_id = jobs.matter_id)));
