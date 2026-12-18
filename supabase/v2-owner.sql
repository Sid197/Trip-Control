-- Run once AFTER v2-admin.sql. Replace the placeholder with your own
-- verified Trip Control sign-in email, NOT a traveler's email.
-- Do not commit the edited file with your private email to public GitHub.
do $$
declare owner_email text := lower(trim('REPLACE_WITH_YOUR_EMAIL'));
begin
 if owner_email='replace_with_your_email' or owner_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
  raise exception 'Enter your actual app owner email first.';
 end if;
 insert into trip_control_private.app_admins(email) values(owner_email) on conflict(email) do nothing;
 insert into trip_control_private.organizers(email) values(owner_email) on conflict(email) do nothing;
end;
$$;
