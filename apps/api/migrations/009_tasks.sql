-- Tasks: work given to someone on a case, handed in, and approved or returned by a person who is not the one who did it.

create table tasks (
  id uuid primary key,
  firm_id uuid not null,
  matter_id uuid not null,
  title text not null check (length(title) between 1 and 200),
  body bytea not null,              -- what to do, encrypted with the case's notes_key
  assignee uuid not null,
  given_by uuid not null,
  due date,
  status text not null default 'open' check (status in ('open', 'submitted', 'returned', 'approved')),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  foreign key (matter_id, firm_id) references matters (id, firm_id) on delete cascade,
  foreign key (assignee, firm_id) references users (id, firm_id),
  foreign key (given_by, firm_id) references users (id, firm_id)
);
create index on tasks (matter_id);
create index on tasks (assignee) where status <> 'approved';
create index on tasks (given_by) where status <> 'approved';

-- What was said and done, in order. Written only by step_task, never changed.
create table task_notes (
  id uuid primary key,
  task_id uuid not null references tasks on delete cascade,
  firm_id uuid not null references firms,
  kind text not null check (kind in ('submitted', 'returned', 'approved', 'comment')),
  body bytea,                       -- encrypted with the case's notes_key
  document_id uuid references documents on delete set null,  -- the work handed in
  draft_id uuid references drafts on delete set null,
  made_by uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  foreign key (made_by, firm_id) references users (id, firm_id)
);
create index on task_notes (task_id, created_at);
create index on task_notes (document_id);
create index on task_notes (draft_id);

-- Someone else's review is not for everyone on the case: only the two of them, partners and seniors.
alter table tasks enable row level security;
grant select, insert (id, firm_id, matter_id, title, body, assignee, given_by, due), update (title, body, assignee, due), delete on tasks to auxzon_app;
create policy see on tasks for select to auxzon_app using (can_see_matter(matter_id) and (assignee = ctx_user() or given_by = ctx_user() or ctx_role() in ('partner', 'senior')));
create policy add on tasks for insert to auxzon_app with check (firm_id = ctx_firm() and given_by = ctx_user() and can_see_matter(matter_id) and ctx_role() in ('partner', 'senior', 'junior')
  and exists (select 1 from matter_members mm join users u on u.id = mm.user_id and u.active where mm.matter_id = tasks.matter_id and mm.user_id = assignee));
create policy edit on tasks for update to auxzon_app
  using (can_see_matter(matter_id) and status <> 'approved' and (ctx_role() in ('partner', 'senior') or (given_by = ctx_user() and ctx_role() = 'junior')))
  with check (firm_id = ctx_firm() and exists (select 1 from matter_members mm join users u on u.id = mm.user_id and u.active where mm.matter_id = tasks.matter_id and mm.user_id = assignee));
create policy remove on tasks for delete to auxzon_app using (can_see_matter(matter_id) and (ctx_role() in ('partner', 'senior') or (given_by = ctx_user() and ctx_role() = 'junior')));
alter table task_notes enable row level security;
grant select on task_notes to auxzon_app;
create policy see on task_notes for select to auxzon_app using (exists (select 1 from tasks t where t.id = task_id));
-- What the firm's people tell each other about work is not needed to solve a technical problem.
create policy support_no_see on tasks as restrictive for select to auxzon_app using ((select not ctx_support()));
create policy support_no_add on tasks as restrictive for insert to auxzon_app with check ((select not ctx_support()));
create policy support_no_edit on tasks as restrictive for update to auxzon_app using ((select not ctx_support()));
create policy support_no_remove on tasks as restrictive for delete to auxzon_app using ((select not ctx_support()));

create function task_changed() returns trigger language plpgsql as $$
begin
  if new.assignee <> old.assignee then new.status := 'open'; end if;  -- a new person starts afresh
  new.updated_at := clock_timestamp();
  return new;
end $$;
create trigger task_changed before update on tasks for each row execute function task_changed();

-- The only way a task moves on. Returns the new status, or null if the task is not at a point where this can be done.
create function step_task(t uuid, step text, note uuid, body_ bytea, doc uuid, draft uuid) returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare x tasks; me uuid := ctx_user(); lead boolean := ctx_role() in ('partner', 'senior'); judge boolean; at text;
begin
  select * into x from tasks where id = t for update;
  if not found or ctx_role() is null or ctx_support() or not can_see_matter(x.matter_id) or not (lead or me in (x.assignee, x.given_by)) then raise exception 'no such task' using errcode = '42501'; end if;
  -- Nobody approves their own work, unless they also set themselves the task.
  judge := (lead or x.given_by = me) and (x.assignee <> me or x.given_by = me);
  if step = 'submitted' then
    if x.assignee <> me then raise exception 'not yours' using errcode = '42501'; end if;
    if x.status not in ('open', 'returned') then return null; end if;
    if doc is not null and not exists (select 1 from documents d where d.id = doc and d.matter_id = x.matter_id)
      or draft is not null and not exists (select 1 from drafts d where d.id = draft and d.matter_id = x.matter_id) then raise exception 'work of another case' using errcode = '42501'; end if;
  elsif step in ('returned', 'approved') then
    if not judge then raise exception 'not the reviewer' using errcode = '42501'; end if;
    if step = 'returned' and x.status not in ('submitted', 'approved') then return null; end if;
    if step = 'approved' and not (x.status = 'submitted' or (x.assignee = me and x.status <> 'approved')) then return null; end if;
    if doc is not null or draft is not null then return null; end if;
  elsif step = 'comment' then if doc is not null or draft is not null then return null; end if;
  else return null; end if;
  insert into task_notes (id, task_id, firm_id, kind, body, document_id, draft_id, made_by) values (note, t, x.firm_id, step, body_, doc, draft, me);
  update tasks set status = case when step = 'comment' then status else step end where id = t returning status into at;
  return at;
end $$;

alter table users add column task_mail boolean not null default true;
grant select (task_mail) on users to auxzon_app;
create function set_task_mail(on_ boolean) returns void language sql security definer set search_path = public, pg_temp as
  $$ update users set task_mail = on_ where id = ctx_user() and firm_id = ctx_firm() $$;
grant execute on function step_task(uuid, text, uuid, bytea, uuid, uuid), set_task_mail(boolean) to auxzon_app;
