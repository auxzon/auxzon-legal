-- Reading documents: page text, background jobs, and permission to use AI on a case.

-- AI stays off for a case until a partner or senior turns it on. Any single paper can be kept from it.
alter table matters add column ai_allowed boolean not null default false;
alter table documents add column no_ai boolean not null default false;
grant update (ai_allowed) on matters to auxzon_app;
grant update (no_ai) on documents to auxzon_app;

create type page_source as enum (
  'file',     -- the file's own text
  'scan',     -- a picture, not read yet
  'font',     -- text in an old font that comes out as wrong letters, not read yet
  'ai',       -- read by AI from the picture
  'person');  -- checked or corrected by a person

-- Text is encrypted with the document's own key, so deleting the document makes it unreadable everywhere.
create table pages (
  document_id uuid not null references documents on delete cascade,
  firm_id uuid not null references firms,
  n int not null check (n > 0),
  body bytea not null,
  how page_source not null,
  before_edit bytea,                -- what the page said before a person first corrected it
  edited_by uuid,
  updated_at timestamptz not null default now(),
  primary key (document_id, n),
  foreign key (edited_by, firm_id) references users (id, firm_id)
);

create table jobs (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  matter_id uuid not null,
  document_id uuid not null references documents on delete cascade,
  kind text not null check (kind in ('extract', 'transcribe')),
  only_pages int[],                 -- null means every unread page
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  done int not null default 0,
  total int not null default 0,
  message text not null default '',
  model text,
  tokens_in bigint not null default 0,
  tokens_out bigint not null default 0,
  attempts int not null default 0,
  requested_by uuid not null,
  created_at timestamptz not null default now(),
  beat_at timestamptz,
  finished_at timestamptz,
  foreign key (matter_id, firm_id) references matters (id, firm_id),
  foreign key (requested_by, firm_id) references users (id, firm_id)
);
create unique index one_active_job on jobs (document_id) where status in ('queued', 'running');
create index on jobs (document_id, created_at desc);

create function can_see_document(d uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as
  $$ select exists (select 1 from documents x where x.id = d and can_see_matter(x.matter_id)) $$;

create function ai_may_read(d uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from documents x join matters m on m.id = x.matter_id
    where x.id = d and can_see_matter(m.id) and m.ai_allowed and not x.no_ai and ctx_role() in ('partner', 'senior', 'junior'))
$$;

-- The next job, for whichever firm it belongs to. It gives out ids only: the work itself then runs with the
-- rights of the person who asked, so it stops working the moment they lose access.
create function claim_job() returns table (id uuid, firm_id uuid, matter_id uuid, document_id uuid, kind text, only_pages int[], requested_by uuid, created_at timestamptz)
language plpgsql security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
  update jobs set status = 'failed', finished_at = now(), message = 'This stopped unexpectedly. Please try again.'
    where status = 'running' and beat_at < now() - interval '3 minutes' and attempts >= 3;
  return query update jobs j set status = 'running', beat_at = now(), attempts = j.attempts + 1
    where j.id = (select x.id from jobs x where x.status = 'queued' or (x.status = 'running' and x.beat_at < now() - interval '3 minutes')
                  order by x.created_at for update skip locked limit 1)
    returning j.id, j.firm_id, j.matter_id, j.document_id, j.kind, j.only_pages, j.requested_by, j.created_at;
end $$;

-- Progress and results. Works even after the person who asked has lost access, so a job can always be closed.
create function mark_job(j uuid, st text, d int, t int, msg text, mdl text, tin bigint, tout bigint) returns void
language sql security definer set search_path = public, pg_temp as $$
  update jobs set status = st, beat_at = now(), done = coalesce(d, done), total = coalesce(t, total), message = coalesce(msg, message), model = coalesce(mdl, model),
    tokens_in = tokens_in + tin, tokens_out = tokens_out + tout, finished_at = case when st in ('done', 'failed') then now() end,
    attempts = case when st = 'queued' then greatest(attempts - 1, 0) else attempts end
  where id = j and firm_id = ctx_firm() and status = 'running'
$$;

grant execute on function can_see_document(uuid), ai_may_read(uuid), claim_job(), mark_job(uuid, text, int, int, text, text, bigint, bigint) to auxzon_app;

alter table pages enable row level security;
alter table jobs enable row level security;

grant select, insert, update (body, how, before_edit, edited_by, updated_at) on pages to auxzon_app;
create policy see on pages for select to auxzon_app using (can_see_document(document_id));
create policy add on pages for insert to auxzon_app with check (firm_id = ctx_firm() and can_see_document(document_id) and how in ('file', 'scan', 'font'));
create policy edit on pages for update to auxzon_app
  using (can_see_document(document_id) and ctx_role() in ('partner', 'senior', 'junior'))
  with check (firm_id = ctx_firm() and ((how = 'person' and edited_by = ctx_user()) or (how = 'ai' and ai_may_read(document_id))));

grant select, insert (firm_id, matter_id, document_id, kind, only_pages, requested_by) on jobs to auxzon_app;
create policy see on jobs for select to auxzon_app using (can_see_matter(matter_id));
create policy add on jobs for insert to auxzon_app
  with check (firm_id = ctx_firm() and requested_by = ctx_user() and can_see_matter(matter_id)
    and exists (select 1 from documents d where d.id = document_id and d.matter_id = jobs.matter_id)
    and (kind = 'extract' or ai_may_read(document_id)));

-- Documents added before this version.
insert into jobs (firm_id, matter_id, document_id, kind, requested_by)
  select firm_id, matter_id, id, 'extract', uploaded_by from documents;
