-- Case strategy: strengths, weaknesses, gaps in the evidence, the other side's arguments, questions for witnesses and points of law to check.
-- Kept with the other findings, under the same rules: AI suggests, an advocate accepts, edits or rejects. Never used in a draft or a message.

alter table findings drop constraint findings_kind_check;
alter table findings add constraint findings_kind_check check (kind in ('event', 'point', 'party', 'dispute', 'summary', 'strategy'));

alter table jobs drop constraint jobs_kind_check;
alter table jobs add constraint jobs_kind_check check (kind in ('extract', 'transcribe', 'chronology', 'answer', 'draft', 'order', 'update', 'summary', 'clauses', 'strategy')
  and (kind in ('chronology', 'answer', 'draft', 'update', 'strategy')) = (document_id is null) and (kind = 'answer') = (question_id is not null) and (kind = 'draft') = (draft_id is not null) and (kind = 'update') = (update_id is not null));
create unique index one_active_strategy on jobs (matter_id) where kind = 'strategy' and status in ('queued', 'running');
create index on jobs (matter_id, created_at desc) where kind = 'strategy';
drop policy add on jobs;
create policy add on jobs for insert to auxzon_app
  with check (firm_id = ctx_firm() and requested_by = ctx_user() and can_see_matter(matter_id)
    and case when kind in ('chronology', 'strategy') then ai_on_matter(matter_id)
      when kind = 'answer' then ai_on_matter(matter_id) and exists (select 1 from questions x where x.id = question_id and x.matter_id = jobs.matter_id)
      when kind = 'draft' then ai_on_matter(matter_id) and exists (select 1 from drafts x where x.id = draft_id and x.matter_id = jobs.matter_id)
      when kind = 'update' then ai_on_matter(matter_id) and exists (select 1 from client_updates x where x.id = update_id and x.matter_id = jobs.matter_id)
      else exists (select 1 from documents d where d.id = document_id and d.matter_id = jobs.matter_id) and (kind = 'extract' or ai_may_read(document_id)) end);
