-- The firm's legal library: judgments and Acts as files, and questions of law answered from them alone.
-- A file belongs to no case. Until a partner or senior advocate has compared it with its source, only they and the person who added it see it.
create table authorities (
  id uuid primary key,
  firm_id uuid not null references firms,
  kind text not null check (kind in ('judgment', 'act')),
  about bytea not null,             -- title, court, date, citations, subject, source: encrypted with the file's own key
  file_key text not null,
  mime text not null,
  size bigint not null,
  sha256 text not null,
  rev int not null default 1,       -- goes up when the details change, so that a person checks exactly what they read
  made_by uuid not null,
  created_at timestamptz not null default now(),
  checked_by uuid,
  checked_at timestamptz,
  unique (id, firm_id),
  foreign key (made_by, firm_id) references users (id, firm_id),
  foreign key (checked_by, firm_id) references users (id, firm_id)
);
create index on authorities (firm_id);
create table authority_pages (
  authority_id uuid not null,
  firm_id uuid not null,
  n int not null check (n > 0),
  body bytea not null,
  how page_source not null,
  updated_at timestamptz not null default now(),
  primary key (authority_id, n),
  foreign key (authority_id, firm_id) references authorities (id, firm_id) on delete cascade
);
-- Seen only by the person who asked, since a question can give away what a case is about.
create table research (
  id uuid primary key,
  firm_id uuid not null references firms,
  asked_by uuid not null,
  body bytea not null,              -- the question, encrypted
  answer bytea,                     -- the lines and their passages, encrypted
  pages_read int not null default 0,
  pages_total int not null default 0,
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  foreign key (asked_by, firm_id) references users (id, firm_id)
);
create index on research (asked_by, created_at desc);

create function can_see_authority(a uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from authorities x where x.id = a and x.firm_id = ctx_firm() and ctx_role() is not null and not ctx_support()
    and (x.checked_by is not null or x.made_by = ctx_user() or ctx_role() in ('partner', 'senior')))
$$;
create function is_lawyer() returns boolean language sql stable as $$ select coalesce(ctx_role() in ('partner', 'senior', 'junior'), false) $$;
-- Who may change a file's details, or have it read again. Reading takes the check away, so the person must still see the file afterwards.
create function may_edit_authority(a uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from authorities x where x.id = a and x.firm_id = ctx_firm() and not ctx_support() and (ctx_role() in ('partner', 'senior') or (x.made_by = ctx_user() and ctx_role() = 'junior')))
$$;
grant execute on function can_see_authority(uuid), may_edit_authority(uuid), is_lawyer() to auxzon_app;

alter table authorities enable row level security;
alter table authority_pages enable row level security;
alter table research enable row level security;
grant select, insert (id, firm_id, kind, about, file_key, mime, size, sha256, made_by), update (kind, about), delete on authorities to auxzon_app;
grant select, insert, update (body, how, updated_at) on authority_pages to auxzon_app;
grant select, insert (id, firm_id, asked_by, body), update (answer, pages_read, pages_total, answered_at), delete on research to auxzon_app;
create policy see on authorities for select to auxzon_app using (firm_id = ctx_firm() and ctx_role() is not null and (checked_by is not null or made_by = ctx_user() or ctx_role() in ('partner', 'senior')));
create policy add on authorities for insert to auxzon_app with check (firm_id = ctx_firm() and made_by = ctx_user() and is_lawyer());
create policy edit on authorities for update to auxzon_app
  using (firm_id = ctx_firm() and (ctx_role() in ('partner', 'senior') or (made_by = ctx_user() and is_lawyer()))) with check (firm_id = ctx_firm());
create policy remove on authorities for delete to auxzon_app
  using (firm_id = ctx_firm() and (ctx_role() in ('partner', 'senior') or (made_by = ctx_user() and checked_by is null and is_lawyer())));
create policy see on authority_pages for select to auxzon_app using (can_see_authority(authority_id));
create policy add on authority_pages for insert to auxzon_app with check (firm_id = ctx_firm() and can_see_authority(authority_id) and how in ('file', 'scan', 'font'));
create policy edit on authority_pages for update to auxzon_app using (may_edit_authority(authority_id)) with check (firm_id = ctx_firm() and how = 'ai');
create policy see on research for select to auxzon_app using (firm_id = ctx_firm() and asked_by = ctx_user() and ctx_role() is not null);
create policy add on research for insert to auxzon_app with check (firm_id = ctx_firm() and asked_by = ctx_user() and is_lawyer());
create policy edit on research for update to auxzon_app using (firm_id = ctx_firm() and asked_by = ctx_user() and is_lawyer()) with check (firm_id = ctx_firm() and asked_by = ctx_user());
create policy remove on research for delete to auxzon_app using (firm_id = ctx_firm() and asked_by = ctx_user());
do $$ declare t text; begin
  foreach t in array array['authorities', 'authority_pages', 'research'] loop
    execute format('create policy support_no_see on %I as restrictive for select to auxzon_app using ((select not ctx_support()))', t);
    execute format('create policy support_no_add on %I as restrictive for insert to auxzon_app with check ((select not ctx_support()))', t);
    execute format('create policy support_no_edit on %I as restrictive for update to auxzon_app using ((select not ctx_support()))', t);
    execute format('create policy support_no_remove on %I as restrictive for delete to auxzon_app using ((select not ctx_support()))', t);
  end loop;
  foreach t in array array['authorities', 'research'] loop
    execute format('create policy plan_no_add on %I as restrictive for insert to auxzon_app with check ((select plan_open()))', t);
  end loop;
end $$;

-- Any change to the details takes the check away.
create function authority_changed() returns trigger language plpgsql as $$
begin
  if current_user = 'auxzon_app' and (new.about is distinct from old.about or new.kind <> old.kind) then new.rev := old.rev + 1; new.checked_by := null; new.checked_at := null; end if;
  return new;
end $$;
create trigger authority_changed before update on authorities for each row execute function authority_changed();
-- So does a new AI reading of a page, since the passages are taken from the page's text.
create function authority_reread() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.body is distinct from old.body then update authorities set rev = rev + 1, checked_by = null, checked_at = null where id = new.authority_id; end if;
  return null;
end $$;
create trigger authority_reread after update on authority_pages for each row execute function authority_reread();

-- Questions of law asked by others in the firm, for a partner who takes a copy of everything. A number only.
create function hidden_research() returns int language sql stable security definer set search_path = public, pg_temp as
  $$ select count(*)::int from research where firm_id = ctx_firm() and ctx_role() = 'partner' and not ctx_support() and asked_by <> ctx_user() $$;
grant execute on function hidden_research() to auxzon_app;

-- The only way to mark a file as checked. Says 'ok', or 'changed' if the details are not those that were read.
create function pass_authority(a uuid, seen int) returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare x authorities;
begin
  select * into x from authorities where id = a and firm_id = ctx_firm() for update;
  if not found or ctx_support() or coalesce(ctx_role() not in ('partner', 'senior'), true) then raise exception 'not allowed' using errcode = '42501'; end if;
  if x.rev <> seen then return 'changed'; end if;
  update authorities set checked_by = ctx_user(), checked_at = now() where id = a;
  return 'ok';
end $$;
grant execute on function pass_authority(uuid, int) to auxzon_app;

-- Files of the library count towards the firm's storage, and are taken out of storage when their row goes.
create or replace function storage_free() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('storage:' || new.firm_id, 0));
  if new.size + (select coalesce(sum(size), 0) from documents where firm_id = new.firm_id) + (select coalesce(sum(size), 0) from authorities where firm_id = new.firm_id)
      > (select storage_most(plan) from firms where id = new.firm_id and not support)
    then raise exception 'storage is full' using errcode = 'AX002'; end if;
  return new;
end $$;
create trigger storage_free before insert on authorities for each row execute function storage_free();
create or replace function my_storage() returns table (used bigint, most bigint) language sql stable security definer set search_path = public, pg_temp as $$
  select ((select coalesce(sum(size), 0) from documents where firm_id = f.id) + (select coalesce(sum(size), 0) from authorities where firm_id = f.id))::bigint, storage_most(f.plan)
  from firms f where f.id = ctx_firm() and ctx_role() = 'partner' and not ctx_support()
$$;
create function note_library_file() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into files_to_remove (place) values (old.firm_id || '/library/' || old.id) on conflict do nothing;
  return null;
end $$;
create trigger note_library_file after delete on authorities for each row execute function note_library_file();

-- Background work that belongs to no case: reading a library file, and answering a question of law.
alter table jobs alter column matter_id drop not null;
alter table jobs add column authority_id uuid references authorities on delete cascade, add column research_id uuid references research on delete cascade;
alter table jobs drop constraint jobs_kind_check;
alter table jobs add constraint jobs_kind_check check (kind in ('extract', 'transcribe', 'chronology', 'answer', 'draft', 'order', 'update', 'summary', 'clauses', 'strategy', 'research')
  and (matter_id is null) = (authority_id is not null or research_id is not null) and (authority_id is null or kind in ('extract', 'transcribe')) and (kind = 'research') = (research_id is not null)
  and (kind in ('chronology', 'answer', 'draft', 'update', 'strategy', 'research') or authority_id is not null) = (document_id is null)
  and (kind = 'answer') = (question_id is not null) and (kind = 'draft') = (draft_id is not null) and (kind = 'update') = (update_id is not null));
create unique index one_active_library_read on jobs (authority_id) where status in ('queued', 'running');
create unique index one_active_research on jobs (research_id) where status in ('queued', 'running');
create index on jobs (authority_id, created_at desc) where authority_id is not null;
create index on jobs (research_id, created_at desc) where research_id is not null;
grant insert (authority_id, research_id) on jobs to auxzon_app;
drop policy see on jobs;
create policy see on jobs for select to auxzon_app using (case when authority_id is not null then can_see_authority(authority_id)
  when research_id is not null then firm_id = ctx_firm() and requested_by = ctx_user() and not ctx_support() else can_see_matter(matter_id) end);
drop policy add on jobs;
create policy add on jobs for insert to auxzon_app
  with check (firm_id = ctx_firm() and requested_by = ctx_user() and case
    when authority_id is not null then may_edit_authority(authority_id)
    when research_id is not null then is_lawyer() and exists (select 1 from research x where x.id = research_id and x.asked_by = ctx_user())
    else can_see_matter(matter_id) and case when kind in ('chronology', 'strategy') then ai_on_matter(matter_id)
      when kind = 'answer' then ai_on_matter(matter_id) and exists (select 1 from questions x where x.id = question_id and x.matter_id = jobs.matter_id)
      when kind = 'draft' then ai_on_matter(matter_id) and exists (select 1 from drafts x where x.id = draft_id and x.matter_id = jobs.matter_id)
      when kind = 'update' then ai_on_matter(matter_id) and exists (select 1 from client_updates x where x.id = update_id and x.matter_id = jobs.matter_id)
      else exists (select 1 from documents d where d.id = document_id and d.matter_id = jobs.matter_id) and (kind = 'extract' or ai_may_read(document_id)) end end);

-- The same as before, with the library's own work.
drop function claim_job();
create function claim_job() returns table (id uuid, firm_id uuid, matter_id uuid, document_id uuid, authority_id uuid, research_id uuid, kind text, only_pages int[], requested_by uuid, created_at timestamptz)
language plpgsql security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
  update jobs set status = 'failed', finished_at = now(), message = 'This stopped unexpectedly. Please try again.'
    where status = 'running' and beat_at < now() - interval '3 minutes' and attempts >= 3;
  return query update jobs j set status = 'running', beat_at = now(), attempts = j.attempts + 1
    where j.id = (select x.id from jobs x left join (select r.firm_id, count(*) as n from jobs r where r.status = 'running' and r.beat_at >= now() - interval '3 minutes' group by r.firm_id) b on b.firm_id = x.firm_id
                  where x.status = 'queued' or (x.status = 'running' and x.beat_at < now() - interval '3 minutes')
                  order by coalesce(b.n, 0), x.kind not in ('answer', 'order', 'update', 'research'), x.created_at for update of x skip locked limit 1)
    returning j.id, j.firm_id, j.matter_id, j.document_id, j.authority_id, j.research_id, j.kind, j.only_pages, j.requested_by, j.created_at;
end $$;
grant execute on function claim_job() to auxzon_app;

create or replace function erase_firm(f uuid) returns table (firm text, email text) language plpgsql security definer set search_path = public, pg_temp as $$
declare x firms; m uuid; who text[];
begin
  select * into x from firms where id = f and delete_after <= now() and not support for update;
  if not found then return; end if;
  who := array(select u.email from users u where u.firm_id = f and u.active and u.role = 'partner');
  for m in select y.id from matters y where y.firm_id = f for update loop perform erase_rows(m); end loop;
  delete from research where firm_id = f; delete from authorities where firm_id = f;
  delete from formats where firm_id = f;
  delete from email_tokens t where t.firm_id = f or t.email in (select u.email from users u where u.firm_id = f);
  delete from users where firm_id = f;
  delete from audit_log where firm_id = f;
  delete from firms where id = f;
  return query select x.name, w from unnest(who) w;
end $$;
