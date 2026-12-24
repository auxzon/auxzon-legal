-- An invented case that a firm can add to try the product. It is made whole in one transaction. After that it takes no papers and no
-- parties, so that nothing real ends up in a case that is left out of conflict checks and can be deleted at once.
alter table matters add column sample boolean not null default false;  -- set when the case is made, and cannot be changed after
create unique index one_sample on matters (firm_id) where sample;
create policy sample_no_add on documents as restrictive for insert to auxzon_app
  with check (not exists (select 1 from matters m where m.id = matter_id and m.sample and m.created_at <> now()));
create policy sample_no_add on parties as restrictive for insert to auxzon_app
  with check (not exists (select 1 from matters m where m.id = matter_id and m.sample and m.created_at <> now()));

-- Makes a sample case due for deletion now. A real case still waits seven days.
create function remove_sample(m uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if ctx_support() or not can_see_matter(m) or coalesce(ctx_role() not in ('partner', 'senior'), true) or not exists (select 1 from matters x where x.id = m and x.sample)
    then raise exception 'not allowed' using errcode = '42501'; end if;
  update matters set status = 'closed', delete_after = now(), delete_by = ctx_user() where id = m;
end $$;
grant execute on function remove_sample(uuid) to auxzon_app;

-- The same as before, but without sample cases: their names are invented, and nobody has to be reminded of them.
create or replace function conflict_check(who text, side text, here uuid default null, self uuid default null)
returns table (kind text, same boolean, name text, matter_id uuid, title text, client_id uuid) language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare w text[] := name_words(who);
begin
  if ctx_role() is null or ctx_role() not in ('partner', 'senior', 'junior') or ctx_support() then raise exception 'lawyers only' using errcode = '42501'; end if;
  return query with
    found as (
      select 'client' as kind, c.name, p.matter_id, c.id as client_id, name_match(w, name_words(c.name)) as score
        from clients c left join parties p on p.client_id = c.id left join matters m on m.id = p.matter_id where c.firm_id = ctx_firm() and self is null and m.sample is not true
      union all select 'opponent', p.name, p.matter_id, null, name_match(w, name_words(p.name))
        from parties p join matters m on m.id = p.matter_id and not m.sample where p.firm_id = ctx_firm() and p.name is not null and side <> 'opponent'
      -- Many cases have no parties entered, but their names give them away. For an opponent this matters only where our client is not entered.
      union all select 'title', trim(t), m.id, null, name_match(w, name_words(t))
        from matters m cross join regexp_split_to_table(m.title, '\s+(v|vs|versus)\.?\s+', 'i') t
        where m.firm_id = ctx_firm() and not m.sample and m.id is distinct from here
          and not exists (select 1 from parties p where p.matter_id = m.id and p.client_id = self)
          and (side <> 'opponent' or not exists (select 1 from parties p where p.matter_id = m.id and p.client_id is not null))),
    hits as (select f.*, case when f.matter_id is null then can_see_client(f.client_id) else can_see_matter(f.matter_id) end as open from found f where f.score > 0)
    (select h.kind, h.score = 2, h.name, h.matter_id, m.title, h.client_id from hits h left join matters m on m.id = h.matter_id
      where h.open and not (h.kind = 'title' and exists (select 1 from hits o where o.matter_id = h.matter_id and o.kind <> 'title'))
      order by h.score desc, h.kind, h.name, m.title limit 50)
    union all (select 'hidden', false, null, null, null, null from hits h where not h.open limit 1);
end $$;
create or replace function claim_reminder(d date) returns table (user_id uuid, email text, hearings int, first_at time, week int) language plpgsql security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare r record;
begin
  if d not between today_india() and today_india() + 1 then return; end if;
  for r in select u.id, u.email, count(*) filter (where h.on_date = d)::int as n, min(h.at) filter (where h.on_date = d) as first_at, count(*) filter (where h.on_date = d + 6)::int as week
      from hearings h join matters m on m.id = h.matter_id and m.status = 'open' and not m.sample join matter_members mm on mm.matter_id = m.id join users u on u.id = mm.user_id and u.active and u.reminders
      where h.on_date in (d, d + 6) and h.result = '' group by u.id loop
    insert into reminders (user_id, day) values (r.id, d) on conflict (user_id, day) do update set claimed_at = now() where reminders.sent_at is null and reminders.claimed_at < now() - interval '10 minutes';
    if found then return query select r.id, r.email, r.n, r.first_at, r.week; return; end if;
  end loop;
end $$;

-- The invented names stay as they are. A real name put in their place would be missed by conflict checks.
create policy sample_no_edit on clients as restrictive for update to auxzon_app
  using (not exists (select 1 from parties p join matters m on m.id = p.matter_id where p.client_id = clients.id and m.sample));
create function sample_kept() returns trigger language plpgsql as $$
begin
  if old.sample and (new.title, new.case_number, new.court, new.side, new.about) is distinct from (old.title, old.case_number, old.court, old.side, old.about) then
    raise exception 'the sample case keeps its details' using errcode = '42501'; end if;
  return new;
end $$;
create trigger sample_kept before update on matters for each row execute function sample_kept();
