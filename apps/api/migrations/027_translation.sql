-- Translations of papers between Malayalam and English, page by page, and the firm's own words for them. A translation is a help for
-- reading. It is never evidence: no answer, draft or list of dates is made from one, and the paper itself stays as it is.

create table translations (
  id uuid primary key,
  firm_id uuid not null,
  matter_id uuid not null,
  document_id uuid not null references documents on delete cascade,
  lang text not null check (lang in ('en', 'ml')),   -- the language it is in
  asked_by uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  unique (document_id, lang),
  unique (id, document_id),
  foreign key (matter_id, firm_id) references matters (id, firm_id) on delete cascade,
  foreign key (asked_by, firm_id) references users (id, firm_id)
);
create index on translations (matter_id);
create index on translations (firm_id);
create table translation_pages (
  translation_id uuid not null references translations on delete cascade,
  firm_id uuid not null,
  n int not null check (n > 0),
  body bytea not null,                -- the text, and a mark of the text it was made from. Encrypted with the document's own key
  by_ai boolean not null default true,
  checked_by uuid,
  checked_at timestamptz,
  rev int not null default 1,         -- goes up with every change of the text
  updated_at timestamptz not null default clock_timestamp(),
  primary key (translation_id, n),
  check ((checked_by is null) = (checked_at is null)),
  foreign key (checked_by, firm_id) references users (id, firm_id)
);
create index on translation_pages (firm_id);

-- A new text has to be checked again. Only an advocate can say that it was, in their own name.
create function translation_changed() returns trigger language plpgsql as $$
begin
  if new.body is distinct from old.body and new.by_ai then new.checked_by := null; new.checked_at := null; end if;
  if new.body is distinct from old.body then new.rev := old.rev + 1; new.updated_at := clock_timestamp(); end if;
  if new.checked_by is not null and (new.checked_by is distinct from old.checked_by or new.body is distinct from old.body) and (new.checked_by <> ctx_user() or not is_lawyer()) then raise exception 'not allowed' using errcode = '42501'; end if;
  return new;
end $$;
create trigger translation_changed before update on translation_pages for each row execute function translation_changed();

create function can_see_translation(t uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as
  $$ select exists (select 1 from translations x where x.id = t and can_see_document(x.document_id)) $$;
grant execute on function can_see_translation(uuid) to auxzon_app;

alter table translations enable row level security;
alter table translation_pages enable row level security;
grant select, insert, delete on translations to auxzon_app;
create policy see on translations for select to auxzon_app using (can_see_document(document_id));
create policy add on translations for insert to auxzon_app with check (firm_id = ctx_firm() and asked_by = ctx_user() and ai_may_read(document_id)
  and exists (select 1 from documents d where d.id = document_id and d.matter_id = translations.matter_id));
create policy remove on translations for delete to auxzon_app using (can_see_document(document_id) and is_lawyer());
grant select, insert (translation_id, firm_id, n, body), update (body, by_ai, checked_by, checked_at) on translation_pages to auxzon_app;
create policy see on translation_pages for select to auxzon_app using (can_see_translation(translation_id));
create policy add on translation_pages for insert to auxzon_app with check (firm_id = ctx_firm() and is_lawyer() and can_see_translation(translation_id)
  and exists (select 1 from translations t where t.id = translation_id and ai_may_read(t.document_id)));
create policy edit on translation_pages for update to auxzon_app using (can_see_translation(translation_id) and is_lawyer()) with check (firm_id = ctx_firm());

-- The words a firm wants used. They belong to no case.
create table terms (
  id uuid primary key,
  firm_id uuid not null references firms on delete cascade,
  body bytea not null,                -- the word in both languages, encrypted with the master key
  made_by uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  foreign key (made_by, firm_id) references users (id, firm_id)
);
create index on terms (firm_id);
alter table terms enable row level security;
grant select, insert, delete on terms to auxzon_app;
create policy see on terms for select to auxzon_app using (firm_id = ctx_firm() and ctx_role() is not null);
create policy add on terms for insert to auxzon_app with check (firm_id = ctx_firm() and made_by = ctx_user() and is_lawyer());
create policy remove on terms for delete to auxzon_app using (firm_id = ctx_firm() and (is_lead() or (is_lawyer() and made_by = ctx_user())));

do $$ declare t text; begin
  foreach t in array array['translations', 'translation_pages', 'terms'] loop
    execute format('create policy support_no_add on %I as restrictive for insert to auxzon_app with check ((select not ctx_support()))', t);
    execute format('create policy plan_no_add on %I as restrictive for insert to auxzon_app with check ((select plan_open()))', t);
    if t <> 'terms' then execute format('create policy support_no_edit on %I as restrictive for update to auxzon_app using ((select not ctx_support()))', t); end if;
    if t <> 'translation_pages' then execute format('create policy support_no_remove on %I as restrictive for delete to auxzon_app using ((select not ctx_support()))', t); end if;
  end loop;
end $$;
create policy support_no_see on terms as restrictive for select to auxzon_app using ((select not ctx_support()));

-- The rule for adding jobs already covers this kind: the paper must be in the case, and AI must be allowed to read it.
alter table jobs add column translation_id uuid;
alter table jobs add constraint jobs_translation_fkey foreign key (translation_id, document_id) references translations (id, document_id) on delete cascade;
grant insert (translation_id) on jobs to auxzon_app;
create index on jobs (translation_id) where translation_id is not null;
alter table jobs drop constraint jobs_kind_check;
alter table jobs add constraint jobs_kind_check check (kind in ('extract', 'transcribe', 'chronology', 'answer', 'draft', 'order', 'update', 'summary', 'clauses', 'check', 'strategy', 'research', 'notes', 'translate')
  and (matter_id is null) = (authority_id is not null or research_id is not null) and (authority_id is null or kind in ('extract', 'transcribe')) and (kind = 'research') = (research_id is not null)
  and (kind in ('chronology', 'answer', 'draft', 'update', 'strategy', 'research', 'notes') or authority_id is not null) = (document_id is null)
  and (kind = 'answer') = (question_id is not null) and (kind = 'draft') = (draft_id is not null) and (kind = 'update') = (update_id is not null) and (kind = 'notes') = (contact_id is not null) and (kind = 'translate') = (translation_id is not null)
  and (kind = 'check') = (check_as is not null) and (kind = 'check' or check_answers is null));

-- The same as before. Translated pages are counted one by one, as pages read are.
create or replace function my_ai_months() returns table (month date, kind text, n int) language sql stable security definer set search_path = public, pg_temp as $$
  select india_month(u.at), u.kind, case when u.kind in ('transcribe', 'translate') then count(*) else count(distinct u.job) end::int from ai_usage u
  where u.firm_id = ctx_firm() and ctx_role() = 'partner' and u.at > now() - interval '1 year' group by 1, 2 order by 1 desc, 2
$$;
