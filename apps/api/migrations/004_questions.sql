-- Questions about a case, answered from its papers, and kept for the people on the case.
create table questions (
  id uuid primary key,
  firm_id uuid not null references firms,
  matter_id uuid not null,
  body bytea not null,              -- the question, encrypted with the case's notes_key
  answer bytea,                     -- encrypted the same way
  unsourced boolean not null default false, -- some of the answer names no paper
  pages_read int not null default 0,
  pages_total int not null default 0,
  withdrawn boolean not null default false, -- the answer rested on a paper that has been deleted
  asked_by uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  answered_at timestamptz,
  foreign key (matter_id, firm_id) references matters (id, firm_id),
  foreign key (asked_by, firm_id) references users (id, firm_id)
);
create index on questions (matter_id, created_at desc);

-- As with findings, whether a quote is on its page is worked out each time and never stored.
create table answer_sources (
  id uuid primary key,
  question_id uuid not null references questions on delete cascade,
  document_id uuid not null references documents on delete cascade,
  firm_id uuid not null references firms,
  line int not null,                -- which sentence of the answer it belongs to
  ord int not null,
  n int not null check (n > 0),
  quote bytea not null              -- encrypted with the document's own key
);
create index on answer_sources (question_id);
create index on answer_sources (document_id);

alter table questions enable row level security;
alter table answer_sources enable row level security;

grant select, insert, delete, update (answer, unsourced, pages_read, pages_total, withdrawn, answered_at) on questions to auxzon_app;
create policy see on questions for select to auxzon_app using (can_see_matter(matter_id));
create policy add on questions for insert to auxzon_app
  with check (firm_id = ctx_firm() and asked_by = ctx_user() and answer is null and ai_on_matter(matter_id));
-- An answer can be written only while AI is allowed. Taking one away is always possible.
create policy answer on questions for update to auxzon_app
  using (can_see_matter(matter_id) and ctx_role() in ('partner', 'senior', 'junior'))
  with check (firm_id = ctx_firm() and (answer is null or ai_on_matter(matter_id)));
create policy remove on questions for delete to auxzon_app
  using (can_see_matter(matter_id) and (asked_by = ctx_user() or ctx_role() in ('partner', 'senior')));

grant select, insert, delete on answer_sources to auxzon_app;
create policy see on answer_sources for select to auxzon_app using (can_see_document(document_id));
create policy add on answer_sources for insert to auxzon_app
  with check (firm_id = ctx_firm() and ai_may_read(document_id)
    and exists (select 1 from questions x join documents d on d.matter_id = x.matter_id where x.id = question_id and d.id = document_id));
create policy remove on answer_sources for delete to auxzon_app
  using (can_see_document(document_id) and ctx_role() in ('partner', 'senior', 'junior'));

alter table jobs add column question_id uuid references questions on delete cascade;
alter table jobs drop constraint jobs_kind_check;
alter table jobs add constraint jobs_kind_check check (kind in ('extract', 'transcribe', 'chronology', 'answer')
  and (kind in ('chronology', 'answer')) = (document_id is null) and (kind = 'answer') = (question_id is not null));
create unique index one_active_answer on jobs (question_id) where status in ('queued', 'running');
create index on jobs (question_id, created_at desc);
grant insert (question_id) on jobs to auxzon_app;
drop policy add on jobs;
create policy add on jobs for insert to auxzon_app
  with check (firm_id = ctx_firm() and requested_by = ctx_user() and can_see_matter(matter_id)
    and case when kind = 'chronology' then ai_on_matter(matter_id)
      when kind = 'answer' then ai_on_matter(matter_id) and exists (select 1 from questions x where x.id = question_id and x.matter_id = jobs.matter_id)
      else exists (select 1 from documents d where d.id = document_id and d.matter_id = jobs.matter_id) and (kind = 'extract' or ai_may_read(document_id)) end);

-- The same as before, except that someone waiting for an answer goes ahead of work that takes minutes anyway.
create or replace function claim_job() returns table (id uuid, firm_id uuid, matter_id uuid, document_id uuid, kind text, only_pages int[], requested_by uuid, created_at timestamptz)
language plpgsql security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
  update jobs set status = 'failed', finished_at = now(), message = 'This stopped unexpectedly. Please try again.'
    where status = 'running' and beat_at < now() - interval '3 minutes' and attempts >= 3;
  return query update jobs j set status = 'running', beat_at = now(), attempts = j.attempts + 1
    where j.id = (select x.id from jobs x where x.status = 'queued' or (x.status = 'running' and x.beat_at < now() - interval '3 minutes')
                  order by x.kind <> 'answer', x.created_at for update skip locked limit 1)
    returning j.id, j.firm_id, j.matter_id, j.document_id, j.kind, j.only_pages, j.requested_by, j.created_at;
end $$;
