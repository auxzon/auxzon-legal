-- Where someone is signed in, what a person tells the firm about themselves, a change of email address, and who may take files out.

alter table sessions add column id uuid not null unique default gen_random_uuid();  -- names a session on the screen. It opens nothing

alter table users add column phone text not null default '' check (length(phone) <= 30),
  add column enrolment text not null default '' check (length(enrolment) <= 60),    -- number on the roll of the State Bar Council
  add column may_download boolean not null default true;                            -- a partner always may, whatever this says
grant select (phone, enrolment, may_download), update (may_download) on users to auxzon_app;

create function set_profile(name_ text, phone_ text, enrolment_ text) returns void language sql security definer set search_path = public, pg_temp as
  $$ update users set name = name_, phone = phone_, enrolment = enrolment_ where id = ctx_user() and firm_id = ctx_firm() and active $$;
revoke all on function set_profile(text, text, text) from public;
grant execute on function set_profile(text, text, text) to auxzon_app;

-- A link that proves a new address belongs to the person who asked for the change.
alter table email_tokens add column user_id uuid references users on delete cascade, add column may_download boolean not null default true;
create index on email_tokens (user_id) where user_id is not null;
alter table email_tokens drop constraint email_tokens_purpose_check;
alter table email_tokens add constraint email_tokens_purpose_check check (purpose in ('signup', 'invite', 'reset', 'email') and (purpose = 'email') = (user_id is not null));
grant select (may_download) on email_tokens to auxzon_app;
