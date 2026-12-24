-- Found in the security audit.

-- An entry that rested on a paper marked "do not quote", or kept from AI, stays held back after that paper is deleted.
alter table findings add column held boolean not null default false;
create function hold_entries() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if old.do_not_quote or old.no_ai then update findings set held = true where id in (select finding_id from finding_sources where document_id = old.id); end if;
  return old;
end $$;
create trigger hold_entries before delete on documents for each row execute function hold_entries();

-- How much a firm may store, so that one account cannot fill the storage for everyone. In GB, by plan.
create function storage_most(p text) returns bigint language sql immutable as
  $$ select case p when 'trial' then 5 when 'solo' then 50 when 'professional' then 200 else 1000 end::bigint * 1000000000 $$;
create function storage_free() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('storage:' || new.firm_id, 0)); -- two uploads cannot take the last of it together
  if new.size + (select coalesce(sum(size), 0) from documents where firm_id = new.firm_id) > (select storage_most(plan) from firms where id = new.firm_id and not support)
    then raise exception 'storage is full' using errcode = 'AX002'; end if;
  return new;
end $$;
create trigger storage_free before insert on documents for each row execute function storage_free();
create index on documents (firm_id);
-- The firm's own total, which counts cases that a partner cannot see. A number only.
create function my_storage() returns table (used bigint, most bigint) language sql stable security definer set search_path = public, pg_temp as $$
  select (select coalesce(sum(size), 0)::bigint from documents where firm_id = f.id), storage_most(f.plan) from firms f where f.id = ctx_firm() and ctx_role() = 'partner' and not ctx_support()
$$;
grant execute on function my_storage() to auxzon_app;

-- The firm with the least work running goes first, so that one with a long queue does not hold up the others.
create or replace function claim_job() returns table (id uuid, firm_id uuid, matter_id uuid, document_id uuid, kind text, only_pages int[], requested_by uuid, created_at timestamptz)
language plpgsql security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
  update jobs set status = 'failed', finished_at = now(), message = 'This stopped unexpectedly. Please try again.'
    where status = 'running' and beat_at < now() - interval '3 minutes' and attempts >= 3;
  return query update jobs j set status = 'running', beat_at = now(), attempts = j.attempts + 1
    where j.id = (select x.id from jobs x left join (select r.firm_id, count(*) as n from jobs r where r.status = 'running' and r.beat_at >= now() - interval '3 minutes' group by r.firm_id) b on b.firm_id = x.firm_id
                  where x.status = 'queued' or (x.status = 'running' and x.beat_at < now() - interval '3 minutes')
                  order by coalesce(b.n, 0), x.kind not in ('answer', 'order', 'update'), x.created_at for update of x skip locked limit 1)
    returning j.id, j.firm_id, j.matter_id, j.document_id, j.kind, j.only_pages, j.requested_by, j.created_at;
end $$;

-- A firm on trial can email its clients 20 times a day. A stranger cannot use a free account to send mail in bulk.
create or replace function approve_update(u uuid, seen int, how_ text, email_ text, to_ bytea) returns text language plpgsql security definer set search_path = public, pg_temp as $$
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
    if (select count(*) from client_updates c where c.firm_id = x.firm_id and c.how = 'email' and c.approved_at > now() - interval '1 day') >= (select case plan when 'trial' then 20 else 200 end from firms where id = x.firm_id) then return 'limit'; end if;
  end if;
  update client_updates set status = case how_ when 'email' then 'sending' else 'sent' end, how = how_, approved_by = ctx_user(), approved_at = now(), sent_at = case how_ when 'email' then null else now() end, sent_to = to_ where id = u;
  return 'ok';
end $$;
