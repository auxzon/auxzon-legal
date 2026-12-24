-- Running the practice: clients, who is on which side, the conflict check, hearings and their reminders.

create function today_india() returns date language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

-- Clients and parties -------------------------------------------------------------------------------------------

create table clients (
  id uuid primary key,
  firm_id uuid not null references firms,
  name text not null check (length(name) between 2 and 200),
  phone text not null default '' check (length(phone) <= 100),
  email text not null default '' check (length(email) <= 254),
  address text not null default '' check (length(address) <= 1000),
  note text not null default '' check (length(note) <= 2000),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  unique (id, firm_id),
  foreign key (created_by, firm_id) references users (id, firm_id) on delete cascade  -- people are only ever deleted with their whole firm
);
create index on clients (firm_id, name);

-- Our clients in a case, and those on the other side.
create table parties (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null,
  matter_id uuid not null,
  client_id uuid,
  name text check (length(name) between 2 and 200),
  created_at timestamptz not null default now(),
  check ((client_id is null) = (name is not null)),   -- a client's name is kept in one place
  unique (matter_id, client_id),
  foreign key (matter_id, firm_id) references matters (id, firm_id) on delete cascade,
  foreign key (client_id, firm_id) references clients (id, firm_id)
);
create index on parties (client_id);
create index on parties (firm_id);

-- Someone sees a client through a case they may see. A client on no case is seen by partners and by whoever added it.
create function can_see_client(c uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from clients x where x.id = c and x.firm_id = ctx_firm() and ctx_role() is not null and not ctx_support()
    and (exists (select 1 from parties p where p.client_id = c and can_see_matter(p.matter_id))
         or ((ctx_role() = 'partner' or x.created_by = ctx_user()) and not exists (select 1 from parties p where p.client_id = c))))
$$;

alter table clients enable row level security;
grant select, insert, update (name, phone, email, address, note), delete on clients to auxzon_app;
create policy see on clients for select to auxzon_app using (can_see_client(id));
create policy add on clients for insert to auxzon_app with check (firm_id = ctx_firm() and created_by = ctx_user() and ctx_role() in ('partner', 'senior', 'junior'));
create policy edit on clients for update to auxzon_app using (can_see_client(id) and ctx_role() in ('partner', 'senior', 'junior')) with check (firm_id = ctx_firm());
create policy remove on clients for delete to auxzon_app using (can_see_client(id) and ctx_role() in ('partner', 'senior'));

alter table parties enable row level security;
grant select, insert, delete on parties to auxzon_app;
create policy see on parties for select to auxzon_app using (can_see_matter(matter_id));
create policy add on parties for insert to auxzon_app
  with check (firm_id = ctx_firm() and can_see_matter(matter_id) and ctx_role() in ('partner', 'senior', 'junior') and (client_id is null or can_see_client(client_id)));
create policy remove on parties for delete to auxzon_app using (can_see_matter(matter_id) and ctx_role() in ('partner', 'senior', 'junior'));
-- Who the clients are is not needed to solve a technical problem.
create policy support_no_see on parties as restrictive for select to auxzon_app using ((select not ctx_support()));

-- Conflict check ------------------------------------------------------------------------------------------------

-- The words of a name, written so that usual spellings of the same Indian name come out alike: Lakshmi and Laxmi, Devi and Devy.
-- Initials, titles and words such as "Ltd" are left out.
create function name_words(t text) returns text[] language sql immutable set search_path = pg_catalog, pg_temp as $$
  with raw as (select w, n from regexp_split_to_table(regexp_replace(translate(lower(normalize(t, NFKC)), U&'\200C\200D', ''), '[\x01-\x2f\x3a-\x60\x7b-\x7f]+', ' ', 'g'), ' ') with ordinality x (w, n)
      where length(w) > 1 and w <> all (array['mr','mrs','ms','miss','smt','sri','shri','shree','sree','kum','dr','adv','prof','rev','fr','late','alias','and','of','the','others','other','another','ors','anr','ltd','limited','pvt','private','llp','co','company','inc'])),
  folded as (select n, regexp_replace(regexp_replace(translate(
      replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(regexp_replace(w, 'c(?!h)', 'k', 'g'),
        'x', 'ks'), 'ch', 'c'), 'sh', 's'), 'ph', 'f'), 'th', 't'), 'dh', 'd'), 'bh', 'b'), 'kh', 'k'), 'gh', 'g'), 'jh', 'j'), 'ee', 'i'), 'oo', 'u'), 'ou', 'u'),
      'wzqy', 'vski'), '(.)\1+', '\1', 'g'), '(.)h$', '\1') as w from raw),
  long as (select * from folded where length(w) >= 3 or w ~ '[^\x01-\x7f]')
  select coalesce((select array_agg(w order by n) from long), (select array_agg(w order by n) from folded), '{}')
$$;
-- The same word, or a longer one with a single letter wrong, missing or added.
create function near_word(a text, b text) returns boolean language plpgsql immutable set search_path = pg_catalog, pg_temp as $$
declare la int := length(a); lb int := length(b); p int := 0; s int := 0;
begin
  if a = b then return true; end if;
  if abs(la - lb) > 1 or least(la, lb) < 4 or greatest(la, lb) < 5 then return false; end if;
  while p < least(la, lb) and substr(a, p + 1, 1) = substr(b, p + 1, 1) loop p := p + 1; end loop;
  while s < least(la, lb) - p and substr(a, la - s, 1) = substr(b, lb - s, 1) loop s := s + 1; end loop;
  return p + s >= greatest(la, lb) - 1;
end $$;
-- 2: the same name. 1: may be the same, since every word of the shorter one is in the other. 0: different.
create function name_match(a text[], b text[]) returns int language sql immutable set search_path = public, pg_temp as $$
  select case when cardinality(a) = 0 or cardinality(b) = 0 then 0
    when array_to_string(a, '') = array_to_string(b, '') or (a @> b and b @> a) then 2
    when not exists (select 1 from unnest(case when cardinality(a) <= cardinality(b) then a else b end) x
      where not exists (select 1 from unnest(case when cardinality(a) <= cardinality(b) then b else a end) y where near_word(x, y))) then 1
    when near_word(array_to_string(a, ''), array_to_string(b, '')) then 1 else 0 end
$$;

-- Looks through the whole firm, also in cases the person may not see. Of those it says only that there is something, in one row of kind 'hidden'.
-- side: 'client' or 'opponent' is what the name is about to become. 'any' is a plain question.
create function conflict_check(who text, side text, here uuid default null, self uuid default null)
returns table (kind text, same boolean, name text, matter_id uuid, title text, client_id uuid) language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare w text[] := name_words(who);
begin
  if ctx_role() is null or ctx_role() not in ('partner', 'senior', 'junior') or ctx_support() then raise exception 'lawyers only' using errcode = '42501'; end if;
  return query with
    found as (
      select 'client' as kind, c.name, p.matter_id, c.id as client_id, name_match(w, name_words(c.name)) as score
        from clients c left join parties p on p.client_id = c.id where c.firm_id = ctx_firm() and self is null
      union all select 'opponent', p.name, p.matter_id, null, name_match(w, name_words(p.name))
        from parties p where p.firm_id = ctx_firm() and p.name is not null and side <> 'opponent'
      -- Many cases have no parties entered, but their names give them away. For an opponent this matters only where our client is not entered.
      union all select 'title', trim(t), m.id, null, name_match(w, name_words(t))
        from matters m cross join regexp_split_to_table(m.title, '\s+(v|vs|versus)\.?\s+', 'i') t
        where m.firm_id = ctx_firm() and m.id is distinct from here
          and not exists (select 1 from parties p where p.matter_id = m.id and p.client_id = self)
          and (side <> 'opponent' or not exists (select 1 from parties p where p.matter_id = m.id and p.client_id is not null))),
    hits as (select f.*, case when f.matter_id is null then can_see_client(f.client_id) else can_see_matter(f.matter_id) end as open from found f where f.score > 0)
    (select h.kind, h.score = 2, h.name, h.matter_id, m.title, h.client_id from hits h left join matters m on m.id = h.matter_id
      where h.open and not (h.kind = 'title' and exists (select 1 from hits o where o.matter_id = h.matter_id and o.kind <> 'title'))
      order by h.score desc, h.kind, h.name, m.title limit 50)
    union all (select 'hidden', false, null, null, null, null from hits h where not h.open limit 1);
end $$;
grant execute on function today_india(), can_see_client(uuid), conflict_check(text, text, uuid, uuid), name_words(text) to auxzon_app;

-- Hearings ------------------------------------------------------------------------------------------------------

create table hearings (
  id uuid primary key default gen_random_uuid(),
  firm_id uuid not null,
  matter_id uuid not null,
  on_date date not null,
  at time,
  purpose text not null default '' check (length(purpose) <= 200),
  place text not null default '' check (length(place) <= 200),    -- court hall and item number
  result text not null default '' check (length(result) <= 4000), -- what happened and what the court directed
  created_by uuid not null,
  created_at timestamptz not null default now(),
  foreign key (matter_id, firm_id) references matters (id, firm_id) on delete cascade,
  foreign key (created_by, firm_id) references users (id, firm_id)
);
create index on hearings (matter_id, on_date);
create index on hearings (firm_id, on_date);
alter table hearings enable row level security;
-- Clerks and interns keep the diary too, so everyone on the case may add and change dates.
grant select, insert, update (on_date, at, purpose, place, result), delete on hearings to auxzon_app;
create policy see on hearings for select to auxzon_app using (can_see_matter(matter_id));
create policy add on hearings for insert to auxzon_app with check (firm_id = ctx_firm() and created_by = ctx_user() and can_see_matter(matter_id));
create policy edit on hearings for update to auxzon_app using (can_see_matter(matter_id)) with check (firm_id = ctx_firm());
create policy remove on hearings for delete to auxzon_app using (can_see_matter(matter_id) and ctx_role() in ('partner', 'senior', 'junior'));

do $$ declare t text; begin
  foreach t in array array['clients','parties','hearings'] loop
    execute format('create policy support_no_add on %I as restrictive for insert to auxzon_app with check ((select not ctx_support()))', t);
    execute format('create policy support_no_edit on %I as restrictive for update to auxzon_app using ((select not ctx_support()))', t);
    execute format('create policy support_no_remove on %I as restrictive for delete to auxzon_app using ((select not ctx_support()))', t);
  end loop;
end $$;

-- Reminders by email, one a day for each person on a case that is listed.
alter table users add column reminders boolean not null default true;
grant select (reminders) on users to auxzon_app;
create function set_reminders(on_ boolean) returns void language sql security definer set search_path = public, pg_temp as
  $$ update users set reminders = on_ where id = ctx_user() and firm_id = ctx_firm() $$;
create table reminders (
  user_id uuid not null references users on delete cascade,
  day date not null,
  claimed_at timestamptz not null default now(),
  sent_at timestamptz,
  primary key (user_id, day)
);
alter table reminders enable row level security;

-- The next person to remind of day d, for any firm. Only numbers, never a case. If sending fails, the person comes up again after ten minutes.
create function claim_reminder(d date) returns table (user_id uuid, email text, hearings int, first_at time, week int) language plpgsql security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare r record;
begin
  if d not between today_india() and today_india() + 1 then return; end if;
  for r in select u.id, u.email, count(*) filter (where h.on_date = d)::int as n, min(h.at) filter (where h.on_date = d) as first_at, count(*) filter (where h.on_date = d + 6)::int as week
      from hearings h join matters m on m.id = h.matter_id and m.status = 'open' join matter_members mm on mm.matter_id = m.id join users u on u.id = mm.user_id and u.active and u.reminders
      where h.on_date in (d, d + 6) and h.result = '' group by u.id loop
    insert into reminders (user_id, day) values (r.id, d) on conflict (user_id, day) do update set claimed_at = now() where reminders.sent_at is null and reminders.claimed_at < now() - interval '10 minutes';
    if found then return query select r.id, r.email, r.n, r.first_at, r.week; return; end if;
  end loop;
end $$;
create function reminder_sent(u uuid, d date) returns void language sql security definer set search_path = public, pg_temp as
  $$ update reminders set sent_at = now() where user_id = u and day = d; delete from reminders where day < today_india() - 30 $$;
grant execute on function set_reminders(boolean), claim_reminder(date), reminder_sent(uuid, date) to auxzon_app;

-- Deleting a case for good takes its clients too, unless they are on another case. Otherwise a restricted case would leave a name behind.
create or replace function erase_rows(m uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare them uuid[] := array(select client_id from parties where matter_id = m and client_id is not null);
begin
  delete from jobs where matter_id = m; delete from findings where matter_id = m; delete from questions where matter_id = m;
  delete from drafts where matter_id = m; delete from documents where matter_id = m;
  delete from parties where matter_id = m; delete from clients c where c.id = any (them) and not exists (select 1 from parties p where p.client_id = c.id);
  delete from matters where id = m;
end $$;
