-- Messages to a client about their case. Written by a person or drafted by AI, and sent only after a partner or senior
-- has approved exactly that text for exactly that address.

create table client_updates (
  id uuid primary key,
  firm_id uuid not null,
  matter_id uuid not null,
  client_id uuid,
  hearing_id uuid references hearings on delete set null,
  lang text not null check (lang in ('en', 'ml')),
  origin text not null check (origin in ('ai', 'person')),
  note bytea not null,              -- what else to tell the client, encrypted with the case's notes_key, as are the next two
  body bytea,                       -- subject and text. Empty until AI has written it
  sent_to bytea,                    -- the name and address it went to
  rev int not null default 0,       -- goes up with every change, so that nobody approves a text they have not seen
  status text not null default 'draft' check (status in ('draft', 'sending', 'failed', 'sent')),
  how text check (how in ('email', 'other')),
  approved_by uuid,
  approved_at timestamptz,
  sent_at timestamptz,
  made_by uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  foreign key (matter_id, firm_id) references matters (id, firm_id) on delete cascade,
  foreign key (client_id, firm_id) references clients (id, firm_id) on delete set null (client_id),
  foreign key (made_by, firm_id) references users (id, firm_id),
  foreign key (approved_by, firm_id) references users (id, firm_id)
);
create index on client_updates (matter_id, created_at desc);
create index on client_updates (client_id);
create index on client_updates (hearing_id);
create index on client_updates (firm_id, approved_at) where how = 'email';

alter table client_updates enable row level security;
grant select, insert (id, firm_id, matter_id, client_id, hearing_id, lang, origin, note, body, made_by), update (body), delete on client_updates to auxzon_app;
create policy see on client_updates for select to auxzon_app using (can_see_matter(matter_id));
create policy add on client_updates for insert to auxzon_app
  with check (firm_id = ctx_firm() and made_by = ctx_user() and can_see_matter(matter_id) and ctx_role() in ('partner', 'senior', 'junior') and (origin = 'person' or ai_on_matter(matter_id))
    and exists (select 1 from parties p where p.matter_id = client_updates.matter_id and p.client_id = client_updates.client_id)
    and (hearing_id is null or exists (select 1 from hearings h where h.id = hearing_id and h.matter_id = client_updates.matter_id)));
-- What went out stays as it was.
create policy edit on client_updates for update to auxzon_app
  using (can_see_matter(matter_id) and ctx_role() in ('partner', 'senior', 'junior') and status in ('draft', 'failed')) with check (firm_id = ctx_firm());
create policy remove on client_updates for delete to auxzon_app using (can_see_matter(matter_id) and ctx_role() in ('partner', 'senior', 'junior') and status in ('draft', 'failed'));
create policy support_no_see on client_updates as restrictive for select to auxzon_app using ((select not ctx_support()));
create policy support_no_add on client_updates as restrictive for insert to auxzon_app with check ((select not ctx_support()));
create policy support_no_edit on client_updates as restrictive for update to auxzon_app using ((select not ctx_support()));
create policy support_no_remove on client_updates as restrictive for delete to auxzon_app using ((select not ctx_support()));

create function update_changed() returns trigger language plpgsql as $$
begin if new.body is distinct from old.body then new.rev := old.rev + 1; end if; return new; end $$;
create trigger update_changed before update on client_updates for each row execute function update_changed();

-- The only way to approve. Says why not, or 'ok'. By email it is then 'sending' until the mail server has answered.
create function approve_update(u uuid, seen int, how_ text, email_ text, to_ bytea) returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare x client_updates;
begin
  select * into x from client_updates where id = u for update;
  if not found or ctx_support() or not can_see_matter(x.matter_id) or coalesce(ctx_role() not in ('partner', 'senior'), true) then raise exception 'not allowed' using errcode = '42501'; end if;
  if x.status = 'sent' then return 'sent'; end if;
  -- One that stopped half way may be tried again after a while, by a person who is told that it may have gone out.
  if x.status = 'sending' and x.approved_at > now() - interval '3 minutes' then return 'sending'; end if;
  if x.body is null or x.rev <> seen then return 'changed'; end if;
  if not exists (select 1 from parties p where p.matter_id = x.matter_id and p.client_id = x.client_id) then return 'client'; end if;
  if how_ = 'email' then
    if not exists (select 1 from clients c where c.id = x.client_id and c.email <> '' and c.email = email_) then return 'address'; end if;
    perform pg_advisory_xact_lock(hashtext('updates ' || x.firm_id));
    if (select count(*) from client_updates c where c.firm_id = x.firm_id and c.how = 'email' and c.approved_at > now() - interval '1 day') >= 200 then return 'limit'; end if;
  end if;
  update client_updates set status = case how_ when 'email' then 'sending' else 'sent' end, how = how_, approved_by = ctx_user(), approved_at = now(), sent_at = case how_ when 'email' then null else now() end, sent_to = to_ where id = u;
  return 'ok';
end $$;
create function update_sent(u uuid, ok boolean) returns void language sql security definer set search_path = public, pg_temp as $$
  update client_updates set status = case when ok then 'sent' else 'failed' end, sent_at = case when ok then now() end where id = u and status = 'sending' and approved_by = ctx_user() and firm_id = ctx_firm()
$$;
grant execute on function approve_update(uuid, int, text, text, bytea), update_sent(uuid, boolean) to auxzon_app;

alter table jobs add column update_id uuid references client_updates on delete cascade;
alter table jobs drop constraint jobs_kind_check;
alter table jobs add constraint jobs_kind_check check (kind in ('extract', 'transcribe', 'chronology', 'answer', 'draft', 'order', 'update')
  and (kind in ('chronology', 'answer', 'draft', 'update')) = (document_id is null) and (kind = 'answer') = (question_id is not null) and (kind = 'draft') = (draft_id is not null) and (kind = 'update') = (update_id is not null));
create unique index one_active_update on jobs (update_id) where status in ('queued', 'running');
create index on jobs (update_id, created_at desc);
grant insert (update_id) on jobs to auxzon_app;
drop policy add on jobs;
create policy add on jobs for insert to auxzon_app
  with check (firm_id = ctx_firm() and requested_by = ctx_user() and can_see_matter(matter_id)
    and case when kind = 'chronology' then ai_on_matter(matter_id)
      when kind = 'answer' then ai_on_matter(matter_id) and exists (select 1 from questions x where x.id = question_id and x.matter_id = jobs.matter_id)
      when kind = 'draft' then ai_on_matter(matter_id) and exists (select 1 from drafts x where x.id = draft_id and x.matter_id = jobs.matter_id)
      when kind = 'update' then ai_on_matter(matter_id) and exists (select 1 from client_updates x where x.id = update_id and x.matter_id = jobs.matter_id)
      else exists (select 1 from documents d where d.id = document_id and d.matter_id = jobs.matter_id) and (kind = 'extract' or ai_may_read(document_id)) end);
create or replace function claim_job() returns table (id uuid, firm_id uuid, matter_id uuid, document_id uuid, kind text, only_pages int[], requested_by uuid, created_at timestamptz)
language plpgsql security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
  update jobs set status = 'failed', finished_at = now(), message = 'This stopped unexpectedly. Please try again.'
    where status = 'running' and beat_at < now() - interval '3 minutes' and attempts >= 3;
  return query update jobs j set status = 'running', beat_at = now(), attempts = j.attempts + 1
    where j.id = (select x.id from jobs x where x.status = 'queued' or (x.status = 'running' and x.beat_at < now() - interval '3 minutes')
                  order by x.kind not in ('answer', 'order', 'update'), x.created_at for update skip locked limit 1)
    returning j.id, j.firm_id, j.matter_id, j.document_id, j.kind, j.only_pages, j.requested_by, j.created_at;
end $$;
