-- What the firm keeps for all its cases: paragraphs, checklists, research, judgments and sample drafts.
-- It belongs to no case, so nobody but its writer and the partners sees an entry until a partner has read it and approved it.
create table knowledge (
  id uuid primary key,
  firm_id uuid not null references firms,
  kind text not null check (kind in ('clause', 'checklist', 'note', 'judgment', 'draft')),
  body bytea not null,              -- title, source and text, encrypted with the master key
  rev int not null default 1,       -- goes up with each change, so that a person approves exactly the text they read
  made_by uuid not null,
  created_at timestamptz not null default now(),
  approved_by uuid,
  approved_at timestamptz,
  checked_by uuid,                  -- who compared a judgment with its source
  checked_at timestamptz,
  check (checked_by is null or kind = 'judgment'),
  foreign key (made_by, firm_id) references users (id, firm_id) on delete cascade, -- users are deleted only with their firm
  foreign key (approved_by, firm_id) references users (id, firm_id),
  foreign key (checked_by, firm_id) references users (id, firm_id)
);
create index on knowledge (firm_id);
create index on knowledge (made_by);

alter table knowledge enable row level security;
grant select, insert (id, firm_id, kind, body, made_by), update (body), delete on knowledge to auxzon_app;
create policy see on knowledge for select to auxzon_app using (firm_id = ctx_firm() and ctx_role() is not null and (approved_by is not null or made_by = ctx_user() or ctx_role() = 'partner'));
create policy add on knowledge for insert to auxzon_app with check (firm_id = ctx_firm() and made_by = ctx_user() and ctx_role() in ('partner', 'senior', 'junior'));
create policy edit on knowledge for update to auxzon_app
  using (firm_id = ctx_firm() and (ctx_role() = 'partner' or (made_by = ctx_user() and ctx_role() in ('senior', 'junior')))) with check (firm_id = ctx_firm());
create policy remove on knowledge for delete to auxzon_app
  using (firm_id = ctx_firm() and (ctx_role() = 'partner' or (made_by = ctx_user() and approved_by is null and ctx_role() in ('senior', 'junior'))));
create policy support_no_see on knowledge as restrictive for select to auxzon_app using ((select not ctx_support()));
create policy support_no_add on knowledge as restrictive for insert to auxzon_app with check ((select not ctx_support()));
create policy support_no_edit on knowledge as restrictive for update to auxzon_app using ((select not ctx_support()));
create policy support_no_remove on knowledge as restrictive for delete to auxzon_app using ((select not ctx_support()));

-- Any change takes away the approval and the check.
create function knowledge_changed() returns trigger language plpgsql as $$
begin
  if new.body is distinct from old.body and current_user = 'auxzon_app' then
    new.rev := old.rev + 1; new.approved_by := null; new.approved_at := null; new.checked_by := null; new.checked_at := null;
  end if;
  return new;
end $$;
create trigger knowledge_changed before update on knowledge for each row execute function knowledge_changed();

-- The only way to approve an entry, or to mark a judgment as checked. Says 'ok', or 'changed' if the text is not the one that was read.
create function pass_knowledge(k uuid, seen int, what text) returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare x knowledge;
begin
  select * into x from knowledge where id = k and firm_id = ctx_firm() for update;
  if not found or ctx_support() or not coalesce(case what when 'approve' then ctx_role() = 'partner'
      when 'check' then x.kind = 'judgment' and ctx_role() in ('partner', 'senior', 'junior') and (x.approved_by is not null or x.made_by = ctx_user() or ctx_role() = 'partner') end, false)
    then raise exception 'not allowed' using errcode = '42501'; end if;
  if x.rev <> seen then return 'changed'; end if;
  if what = 'approve' then update knowledge set approved_by = ctx_user(), approved_at = now() where id = k;
  else update knowledge set checked_by = ctx_user(), checked_at = now() where id = k; end if;
  return 'ok';
end $$;
grant execute on function pass_knowledge(uuid, int, text) to auxzon_app;
