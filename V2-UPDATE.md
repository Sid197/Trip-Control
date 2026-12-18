# Trip Control V2 update

This is an **incremental update** to Sid197/Trip-Control. It keeps existing trips,
the configured Supabase project URL and publishable key, and the original URL.
No new repository or Supabase project is required.

## New features

- System, light and dark display modes; six accent palettes. Preferences are saved per browser.
- Report summary and detailed report: traveler balances, net suggested payments, loan-specific balances, individual expense payers and shares, payment history.
- Email and WhatsApp draft links, copy, TXT download, print to PDF, and native file sharing where the browser supports it. No message is sent automatically. Long reports may exceed draft URL limits; use a file or copy instead.
- Admin control: unique recently active accounts (last observed in the last five minutes), total registered/verified user counts, last sign-in, database-size estimate, shared trip count, paginated searchable accounts, suspend/restore shared access and allow/revoke new trip creation.
- The admin role is separate from being a trip organizer. It is configured only by a database administrator. Admins cannot suspend or modify other admin accounts from the panel. A creator-permission change does not remove existing trip membership.
- No new telemetry such as IP address, device fingerprint, or session token is stored. One timestamp per user records the last successful heartbeat from a visible signed-in app. This is an estimate, not a count of concurrent logged-in sessions. After sign-out or browser closure an account may remain in the five-minute window.
- Realtime ledger notifications still work; fallback polling is now every 30 seconds to reduce bandwidth. Existing ledger calculations are unchanged.

## 1. Apply database migration FIRST

In Supabase SQL Editor create a new query, paste all of `supabase/v2-admin.sql`, and Run. This adds only the admin-related tables, role API, and a suspension check to the existing verified-email function (all are used server-side). It does not alter or delete existing trip records.

Open a second query, paste `supabase/v2-owner.sql`, replace `REPLACE_WITH_YOUR_EMAIL` with your exact Trip Control login email, then Run. It authorizes that verified email as app admin + trip creator. Never commit the edited owner SQL with your actual email to your public repo.

If you have not yet signed in, create a Trip Control account first using that email and verify it. Keep email confirmation enabled. Supabase's default email delivery only supports project-team addresses; configure custom SMTP for friends.

## 2. Publish the frontend update

Copy these five frontend files into the EXISTING GitHub repo root, replacing
only the three matching old files and adding the two new files:

- index.html (updated)
- app.js (updated)
- cloud.js (updated)
- v2.js (new)
- v2.css (new)

Also copy V2-UPDATE.md, the new SQL templates to supabase/ and the updated tests/render.test.js to tests/.

**Do not overwrite config.js. Do not rerun the original schema.sql.**
The original styles.css and ledger.js are unchanged and not needed in this update archive.

From your existing local Trip-Control checkout, after copying the update contents:

```bash
git status
git add index.html app.js cloud.js v2.js v2.css V2-UPDATE.md supabase/v2-admin.sql supabase/v2-owner.sql supabase/v2-test-admin.sql tests/render.test.js
git commit -m "Add appearance, admin controls and report sharing"
git push origin main
```

You may also upload to GitHub via the browser; preserve paths inside the folders.
Wait for Pages deployment and refresh https://sid197.github.io/Trip-Control/ using Ctrl+F5.

## 3. Test

- Choose Appearance and switch between Light, Dark, System and six palettes. Reload to check that preferences persist.
- Sign in with your verified owner account. The Admin navigation appears after the app checks your server-side role. The admin list may take a few seconds to load.
- Create a dummy trip, invite a second verified app account, and log in separately. Verify that Admin is not visible to the second account and that only authorized trips are visible.
- In Admin, refresh and verify the registered, verified and estimated recently active counts. Suspend the test traveler's shared access and check that future shared queries fail; restore and test again.
- On a demo or dummy trip, click Report and compare balance and payment totals to Settlements. Check that WhatsApp/Email open a prefilled message; do not send real data to unintended recipients.
- Optional: in Supabase SQL Editor run `supabase/v2-test-admin.sql` with two existing verified accounts; it rolls back any test changes. Use a non-admin second account. Do not commit a filled-in script.
- Node tests from the existing repository: `node tests/ledger.test.js` and `node tests/render.test.js` (mock DOM and mock admin API).

Security notes: the public GitHub frontend never contains a service_role key, secret key, database password, SMTP credentials or private account list. The narrow admin RPC verifies the caller's confirmed email against a separate server-side allowlist on every operation. Suspension blocks new shared reads and writes; connected clients detect this on refresh, but data already seen/downloaded cannot be recalled. Local-only trips remain on their owner's device. Do not share private report files with unauthorized recipients.

The app uses Supabase Free plan resources. Actual capacity is determined by ledger snapshot sizes, database overhead, activity, and transfer traffic, not just the auth monthly active user quota. The database-size statistic is an estimate, not the Supabase billing dashboard. See https://supabase.com/pricing for current quotas.

Validation: ledger and V2 simulated UI tests pass. Apply and test the SQL and real authentication flow in your Supabase project before using the admin controls for real data.
