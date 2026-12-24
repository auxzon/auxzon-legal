-- Clears what sign-in no longer needs: ended sessions, with their address and browser, and links that were used or ran out.
-- The activity log keeps its own record. Invitations stay a month, to explain one that ran out.
create function sweep() returns void language sql security definer set search_path = public, pg_temp as $$
  delete from sessions where expires_at < now() or last_seen_at < now() - interval '1 day';
  delete from email_tokens where expires_at < now() - case when purpose = 'invite' then interval '30 days' else interval '1 hour' end;
$$;
revoke execute on function sweep() from public;
grant execute on function sweep() to auxzon_app;
