-- Foundation: firms, people, cases, documents, activity log.
--
-- Three database roles:
--   owner        runs migrations only.
--   auxzon_app   every request made on behalf of a signed-in person. Row-level security limits it to
--                that person's firm, and to the cases they may see.
--   auxzon_auth  sign-in, sign-up, sessions and tokens only. It cannot read cases or documents.
-- The API sets app.firm_id and app.user_id at the start of each transaction. With neither set, auxzon_app sees nothing.

revoke all on schema public from public;
grant usage on schema public to auxzon_app, auxzon_auth;
alter default privileges revoke execute on functions from public;

create type role as enum ('partner', 'senior', 'junior', 'intern', 'assistant');

create table firms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 2 and 200),
  created_at timestamptz not null default now()
);

create table users (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null references firms,
  email text not null unique check (email = lower(email)),
  name text not null,
  role role not null,
  active boolean not null default true,
  password_hash text not null,
  totp_secret text,                 -- encrypted by the API
  totp_confirmed_at timestamptz,
  totp_last_step bigint not null default 0,
  failed_count int not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  unique (id, firm_id)
);
create index on users (firm_id);

create table recovery_codes (
  user_id uuid not null references users on delete cascade,
  code_hash text not null,
  used_at timestamptz,
  primary key (user_id, code_hash)
);

create table sessions (
  token_hash text primary key,
  user_id uuid not null references users on delete cascade,
  mfa_at timestamptz,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ip text,
  user_agent text
);
create index on sessions (user_id);

-- Links sent by email: sign-up, invitation, password reset. Only a hash is stored.
create table email_tokens (
  id uuid primary key default gen_random_uuid(),
  purpose text not null check (purpose in ('signup', 'invite', 'reset')),
  email text not null check (email = lower(email)),
  token_hash text not null unique,
  firm_id uuid references firms,
  role role,
  invited_by uuid references users,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  check ((purpose = 'invite') = (firm_id is not null and role is not null and invited_by is not null))
);
create index on email_tokens (firm_id);

create table matters (
  id uuid primary key,
  firm_id uuid not null references firms,
  title text not null check (length(title) between 1 and 300),
  case_number text not null default '',
  court text not null default '',
  side text not null default '',
  about text not null default '',
  status text not null default 'open' check (status in ('open', 'closed')),
  restricted boolean not null default false,   -- only assigned people, not even other partners
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, firm_id),
  foreign key (created_by, firm_id) references users (id, firm_id)
);
create index on matters (firm_id, updated_at desc);

-- The two-column foreign keys make it impossible to assign another firm's person, or attach another firm's case.
create table matter_members (
  matter_id uuid not null,
  user_id uuid not null,
  firm_id uuid not null,
  added_at timestamptz not null default now(),
  primary key (matter_id, user_id),
  foreign key (matter_id, firm_id) references matters (id, firm_id) on delete cascade,
  foreign key (user_id, firm_id) references users (id, firm_id)
);
create index on matter_members (user_id);

create table documents (
  id uuid primary key,
  firm_id uuid not null,
  matter_id uuid not null,
  title text not null check (length(title) between 1 and 300),
  filename text not null,
  mime text not null,
  size int not null,
  sha256 text not null,
  file_key text not null,           -- this file's own key, encrypted with the master key
  do_not_quote boolean not null default false,
  uploaded_by uuid not null,
  created_at timestamptz not null default now(),
  foreign key (matter_id, firm_id) references matters (id, firm_id),
  foreign key (uploaded_by, firm_id) references users (id, firm_id)
);
create index on documents (matter_id, created_at);

create sequence audit_seq;
create table audit_log (
  id bigint primary key,
  firm_id uuid not null references firms,
  at timestamptz not null,
  user_id uuid,
  action text not null,
  matter_id uuid,                   -- no foreign keys: entries outlive what they describe
  entity_id text,
  detail jsonb not null default '{}',
  ip text,
  prev_hash text not null,
  hash text not null
);
create index on audit_log (firm_id, id desc);

-- Who is asking -------------------------------------------------------------------------------

create function ctx_firm() returns uuid language sql stable as
  $$ select nullif(current_setting('app.firm_id', true), '')::uuid $$;
create function ctx_user() returns uuid language sql stable as
  $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;

-- Read from the table, not from a setting, so the API cannot claim a role the person does not have.
create function ctx_role() returns role language sql stable security definer set search_path = public, pg_temp as
  $$ select role from users where id = ctx_user() and firm_id = ctx_firm() and active $$;

create function can_see_matter(m uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from matters x
    where x.id = m and x.firm_id = ctx_firm() and ctx_role() is not null
      and ((ctx_role() = 'partner' and not x.restricted)
           or exists (select 1 from matter_members mm where mm.matter_id = m and mm.user_id = ctx_user())))
$$;

-- Restricted cases that nobody could open if this person left. Partners may not see those cases, so only the count is given.
create function restricted_only_with(u uuid) returns int language sql stable security definer set search_path = public, pg_temp as $$
  select count(*)::int from matters x
  join matter_members me on me.matter_id = x.id and me.user_id = u
  where x.firm_id = ctx_firm() and x.restricted and ctx_role() = 'partner'
    and not exists (select 1 from matter_members o join users ou on ou.id = o.user_id
                    where o.matter_id = x.id and o.user_id <> u and ou.active)
$$;

create function add_creator() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into matter_members (matter_id, user_id, firm_id) values (new.id, new.created_by, new.firm_id);
  return null;
end $$;
create trigger matter_creator after insert on matters for each row execute function add_creator();

-- Activity log: each entry includes the hash of the one before, so an edited or removed entry breaks the chain. ---

create function audit_digest(a audit_log, prev text) returns text language sql immutable as $$
  select encode(sha256(convert_to(jsonb_build_array(prev, a.id, a.firm_id, extract(epoch from a.at)::text, a.user_id, a.action,
    a.matter_id, a.entity_id, a.detail, a.ip)::text, 'UTF8')), 'hex')
$$;

create function audit_chain() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('audit:' || new.firm_id, 0));
  new.id := nextval('audit_seq');   -- taken after the lock, so order and chain agree
  new.at := clock_timestamp();
  new.prev_hash := coalesce((select hash from audit_log where firm_id = new.firm_id order by id desc limit 1), '');
  new.hash := audit_digest(new, new.prev_hash);
  return new;
end $$;
create trigger audit_chain before insert on audit_log for each row execute function audit_chain();

-- Null when the chain is whole, otherwise the first entry that does not fit.
create function audit_broken_at() returns bigint language plpgsql stable security definer set search_path = public, pg_temp as $$
declare a audit_log; prev text := '';
begin
  if ctx_role() is distinct from 'partner' then raise exception 'partners only' using errcode = '42501'; end if;
  for a in select * from audit_log where firm_id = ctx_firm() order by id loop
    if a.prev_hash <> prev or a.hash <> audit_digest(a, prev) then return a.id; end if;
    prev := a.hash;
  end loop;
  return null;
end $$;

grant execute on function ctx_firm(), ctx_user(), ctx_role(), can_see_matter(uuid), restricted_only_with(uuid), audit_broken_at() to auxzon_app;

-- What each role may touch ---------------------------------------------------------------------

alter table firms enable row level security;
alter table users enable row level security;
alter table recovery_codes enable row level security;
alter table sessions enable row level security;
alter table email_tokens enable row level security;
alter table matters enable row level security;
alter table matter_members enable row level security;
alter table documents enable row level security;
alter table audit_log enable row level security;

-- Sign-in role: identity tables only.
grant select, insert on firms to auxzon_auth;
grant select, insert, update on users to auxzon_auth;
grant select, insert, update, delete on recovery_codes, sessions, email_tokens to auxzon_auth;
grant insert on audit_log to auxzon_auth;
create policy auth_all on firms to auxzon_auth using (true) with check (true);
create policy auth_all on users to auxzon_auth using (true) with check (true);
create policy auth_all on recovery_codes to auxzon_auth using (true) with check (true);
create policy auth_all on sessions to auxzon_auth using (true) with check (true);
create policy auth_all on email_tokens to auxzon_auth using (true) with check (true);
create policy auth_add on audit_log for insert to auxzon_auth with check (true);

-- Request role. No access to password hashes, two-step secrets, sessions or token hashes.
grant select on firms to auxzon_app;
create policy own_firm on firms for select to auxzon_app using (id = ctx_firm());

grant select (id, firm_id, email, name, role, active, totp_confirmed_at, created_at), update (role, active) on users to auxzon_app;
create policy same_firm on users for select to auxzon_app using (firm_id = ctx_firm());
create policy partner_edits on users for update to auxzon_app
  using (firm_id = ctx_firm() and ctx_role() = 'partner') with check (firm_id = ctx_firm());

grant select (id, purpose, email, firm_id, role, invited_by, created_at, expires_at, used_at), delete on email_tokens to auxzon_app;
create policy firm_invites on email_tokens to auxzon_app
  using (purpose = 'invite' and firm_id = ctx_firm() and ctx_role() = 'partner');

grant select, insert, update (title, case_number, court, side, about, status, restricted, updated_at) on matters to auxzon_app;
create policy see on matters for select to auxzon_app using (can_see_matter(id));
create policy add on matters for insert to auxzon_app
  with check (firm_id = ctx_firm() and created_by = ctx_user() and ctx_role() in ('partner', 'senior', 'junior'));
create policy edit on matters for update to auxzon_app
  using (can_see_matter(id) and ctx_role() in ('partner', 'senior')) with check (firm_id = ctx_firm());

grant select, insert, delete on matter_members to auxzon_app;
create policy see on matter_members for select to auxzon_app using (can_see_matter(matter_id));
create policy add on matter_members for insert to auxzon_app
  with check (firm_id = ctx_firm() and can_see_matter(matter_id) and ctx_role() in ('partner', 'senior'));
create policy remove on matter_members for delete to auxzon_app
  using (can_see_matter(matter_id) and ctx_role() in ('partner', 'senior'));

grant select, insert, update (title, do_not_quote), delete on documents to auxzon_app;
create policy see on documents for select to auxzon_app using (can_see_matter(matter_id));
create policy add on documents for insert to auxzon_app
  with check (firm_id = ctx_firm() and uploaded_by = ctx_user() and can_see_matter(matter_id));
create policy edit on documents for update to auxzon_app
  using (can_see_matter(matter_id) and ctx_role() in ('partner', 'senior', 'junior')) with check (firm_id = ctx_firm());
create policy remove on documents for delete to auxzon_app
  using (can_see_matter(matter_id) and ctx_role() in ('partner', 'senior'));

-- Entries can be added and read, never changed or removed.
grant select, insert on audit_log to auxzon_app;
create policy add on audit_log for insert to auxzon_app with check (firm_id = ctx_firm() and user_id = ctx_user());
create policy partners_read on audit_log for select to auxzon_app
  using (firm_id = ctx_firm() and ctx_role() = 'partner' and (matter_id is null or can_see_matter(matter_id)));
