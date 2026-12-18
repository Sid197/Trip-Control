-- RUN AFTER schema.sql. Replace the placeholder with your real sign-in email.
-- This allowlist is for trip creators, not ordinary travelers.
do $$
declare organizer_email text := lower(trim('REPLACE_WITH_YOUR_EMAIL'));
begin
 if organizer_email = 'replace_with_your_email'
   or organizer_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
  raise exception 'Replace the placeholder with your organizer email first.';
 end if;
 insert into trip_control_private.organizers(email) values(organizer_email)
 on conflict (email) do nothing;
end;
$$;
