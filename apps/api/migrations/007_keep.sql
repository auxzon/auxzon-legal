-- Keeping, giving back and deleting data. Support access, given by the firm for one case and a short time. Signs of life for alerts.

-- Deleting takes effect after a waiting time, and any partner who can see it can stop it until then.
alter table firms add column keep_years int check (keep_years between 1 and 30),  -- after a case is closed. Null: the firm has not decided
  add column delete_after timestamptz, add column delete_by uuid,
  add column support boolean not null default false;  -- our own support team. Set by hand in the database, never by the app
alter table matters add column closed_at timestamptz, add column delete_after timestamptz, add column delete_by uuid,
  add constraint only_closed check (delete_after is null or status = 'closed');
update matters set closed_at = updated_at where status = 'closed';

create function note_closing() returns trigger language plpgsql as $$
begin
  if new.status = 'open' then new.closed_at := null; elsif old.status = 'open' then new.closed_at := now(); end if;
  return new;
end $$;
create trigger note_closing before update of status on matters for each row execute function note_closing();

grant update (keep_years) on firms to auxzon_app;
create policy partner_edits on firms for update to auxzon_app using (id = ctx_firm() and ctx_role() = 'partner') with check (id = ctx_firm());

-- Recently confirmed with a two-step code, which the most sensitive actions ask for.
alter table sessions add column confirmed_at timestamptz;

-- Support access ------------------------------------------------------------------------------------------------

create table support_grants (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  matter_id uuid not null,
  granted_by uuid not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  revoked_by uuid,
  check (expires_at <= created_at + interval '3 days'),
  foreign key (matter_id, firm_id) references matters (id, firm_id) on delete cascade,
  foreign key (granted_by, firm_id) references users (id, firm_id),
  foreign key (revoked_by, firm_id) references users (id, firm_id)
);
create index on support_grants (matter_id);
alter table sessions add column support_grant uuid references support_grants on delete set null;

-- Someone from the support team whom this firm lets in now, to case m, or to any case when m is null.
create function ctx_support(m uuid default null) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from support_grants g join users u on u.id = ctx_user() and u.active join firms f on f.id = u.firm_id and f.support
    where g.firm_id = ctx_firm() and u.firm_id <> g.firm_id and g.revoked_at is null and g.expires_at > now() and (m is null or g.matter_id = m))
$$;
grant execute on function ctx_support(uuid) to auxzon_app;

create or replace function ctx_role() returns role language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select role from users where id = ctx_user() and firm_id = ctx_firm() and active), case when ctx_support() then 'assistant'::role end)
$$;
create or replace function can_see_matter(m uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from matters x
    where x.id = m and x.firm_id = ctx_firm() and ctx_role() is not null
      and ((ctx_role() = 'partner' and not x.restricted)
           or exists (select 1 from matter_members mm where mm.matter_id = m and mm.user_id = ctx_user())
           or ctx_support(m)))
$$;

alter table support_grants enable row level security;
grant select, insert (firm_id, matter_id, granted_by, expires_at), update (revoked_at, revoked_by) on support_grants to auxzon_app;
create policy see on support_grants for select to auxzon_app using (can_see_matter(matter_id));
create policy add on support_grants for insert to auxzon_app
  with check (firm_id = ctx_firm() and granted_by = ctx_user() and ctx_role() = 'partner' and can_see_matter(matter_id));
create policy take_back on support_grants for update to auxzon_app
  using (ctx_role() = 'partner' and can_see_matter(matter_id)) with check (revoked_by = ctx_user() and revoked_at is not null);
grant select (id, firm_id, matter_id, expires_at, revoked_at) on support_grants to auxzon_auth;
create policy auth_see on support_grants for select to auxzon_auth using (true);

-- Support can look and never change anything, whatever the API does. The activity log is the one place it writes to.
do $$ declare t text; begin
  foreach t in array array['firms','users','email_tokens','matters','matter_members','documents','pages','jobs','findings','finding_sources','questions','answer_sources',
      'formats','drafts','draft_versions','draft_sources','draft_comments','support_grants'] loop
    execute format('create policy support_no_add on %I as restrictive for insert to auxzon_app with check ((select not ctx_support()))', t);
    execute format('create policy support_no_edit on %I as restrictive for update to auxzon_app using ((select not ctx_support()))', t);
    execute format('create policy support_no_remove on %I as restrictive for delete to auxzon_app using ((select not ctx_support()))', t);
  end loop;
end $$;
-- The firm's formats belong to no case, so a permission for one case does not cover them.
create policy support_no_see on formats as restrictive for select to auxzon_app using ((select not ctx_support()));

-- Deleting for good --------------------------------------------------------------------------------------------

-- Files still to be taken out of storage. Filled whenever a document's row goes, so that a failed removal is tried again.
create table files_to_remove (place text primary key, at timestamptz not null default now());
alter table files_to_remove enable row level security;
create function note_file() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into files_to_remove (place) values (old.firm_id || '/' || old.matter_id || '/' || old.id) on conflict do nothing;
  return null;
end $$;
create trigger note_file after delete on documents for each row execute function note_file();
create function next_files_to_remove(after text) returns setof text language sql stable security definer set search_path = public, pg_temp as
  $$ select place from files_to_remove where place > after order by place limit 200 $$;
create function file_removed(p text) returns void language sql security definer set search_path = public, pg_temp as
  $$ delete from files_to_remove where place = p $$;

-- Cases of this firm that the person asking may not see.
create function hidden_matters() returns int language sql stable security definer set search_path = public, pg_temp as $$
  select count(*)::int from matters x where x.firm_id = ctx_firm() and ctx_role() = 'partner' and not can_see_matter(x.id)
$$;
create function schedule_matter(m uuid, on_ boolean) returns timestamptz language plpgsql security definer set search_path = public, pg_temp as $$
declare at timestamptz;
begin
  if ctx_role() is distinct from 'partner' or not can_see_matter(m) then raise exception 'partners only' using errcode = '42501'; end if;
  update matters set delete_after = case when on_ then coalesce(delete_after, now() + interval '7 days') end, delete_by = case when on_ then coalesce(delete_by, ctx_user()) end
    where id = m returning delete_after into at;
  return at;
end $$;
create function schedule_firm(on_ boolean) returns timestamptz language plpgsql security definer set search_path = public, pg_temp as $$
declare at timestamptz;
begin
  if ctx_role() is distinct from 'partner' then raise exception 'partners only' using errcode = '42501'; end if;
  update firms set delete_after = case when on_ then coalesce(delete_after, now() + interval '30 days') end, delete_by = case when on_ then coalesce(delete_by, ctx_user()) end
    where id = ctx_firm() and not support returning delete_after into at;
  return at;
end $$;

-- What is due, for every firm. Ids only.
create function due_deletions() returns table (kind text, id uuid) language sql stable security definer set search_path = public, pg_temp as $$
  select 'firm', f.id from firms f where f.delete_after <= now() union all
  select 'case', m.id from matters m join firms f on f.id = m.firm_id where m.delete_after <= now() and (f.delete_after is null or f.delete_after > now())
$$;
-- These do nothing before the waiting time is over, whoever calls them.
create function erase_rows(m uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from jobs where matter_id = m; delete from findings where matter_id = m; delete from questions where matter_id = m;
  delete from drafts where matter_id = m; delete from documents where matter_id = m; delete from matters where id = m;
end $$;
create function erase_matter(m uuid) returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare x matters;
begin
  select * into x from matters where id = m and delete_after <= now() for update; -- nothing can be added to the case from here on
  if not found then return false; end if;
  -- Not tied to the case, so that partners can still read it. The name of a restricted case is not given away.
  insert into audit_log (firm_id, user_id, action, entity_id, detail) values (x.firm_id, x.delete_by, 'case.deleted', m::text,
    jsonb_build_object('title', case when x.restricted then 'a restricted case' else x.title end, 'documents', (select count(*) from documents where matter_id = m)));
  perform erase_rows(m);
  return true;
end $$;
create function erase_firm(f uuid) returns table (firm text, email text) language plpgsql security definer set search_path = public, pg_temp as $$
declare x firms; m uuid; who text[];
begin
  select * into x from firms where id = f and delete_after <= now() and not support for update;
  if not found then return; end if;
  who := array(select u.email from users u where u.firm_id = f and u.active and u.role = 'partner');
  for m in select y.id from matters y where y.firm_id = f for update loop perform erase_rows(m); end loop;
  delete from formats where firm_id = f;
  delete from email_tokens t where t.firm_id = f or t.email in (select u.email from users u where u.firm_id = f);
  delete from users where firm_id = f;
  delete from audit_log where firm_id = f;
  delete from firms where id = f;
  return query select x.name, w from unnest(who) w;
end $$;
grant execute on function next_files_to_remove(text), file_removed(text), hidden_matters(), schedule_matter(uuid, boolean), schedule_firm(boolean), due_deletions(), erase_matter(uuid), erase_firm(uuid) to auxzon_app;

-- When a task outside the API last went well.
create table last_done (what text primary key, at timestamptz not null default now());
alter table last_done enable row level security;
grant select on last_done to auxzon_app;
create policy see on last_done for select to auxzon_app using (true);
