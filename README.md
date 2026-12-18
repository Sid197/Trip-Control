# Trip Control

Group expense and personal-loan manager for GitHub Pages + Supabase.

## What it does

- Create multiple trips with travelers, dates, destination, budget and one currency per trip (INR default).
- Track who paid for each expense, with multiple contributors, equal splits among selected people or exact shares.
- Track personal loans separately from trip purchases, including partial repayments and outstanding loan amounts.
- See every person's spending, share, loans, net balance, direct debts and suggested simplified transfers. A loan-specific repayment and an ordinary settlement transfer are different records; record a real transfer only once.
- View category breakdown, searchable expenses and member activity.
- Export CSV and JSON backups; restore backups as local copies.
- Sign in to share a trip with invite-only travelers. The organizer controls settings and invitations; travelers can record transactions and edit their own entries. The organizer can correct all entries.
- Realtime updates with five-second polling fallback when connected. Concurrent stale saves are rejected so a traveler does not silently overwrite another edit.

## Structure

```
index.html       entry point
styles.css       responsive UI
ledger.js        money and settlement calculations
cloud.js         Supabase authentication and RPC adapter
app.js           user interface and local storage
config.js        public frontend configuration
.nojekyll        publish as static files
supabase/
  schema.sql               database + authorization policies + RPC
  organizer.sql            initial organizer email allowlist
  test-authorization.sql   optional database smoke test
tests/
  ledger.test.js
  render.test.js
```

## 1. Create a new Supabase project

1. Open https://supabase.com/dashboard and create a new project (use a separate project where practical). Select a plan and region appropriate to your group.
2. In SQL Editor, start a new query. Paste the complete contents of `supabase/schema.sql` and click Run. This creates a private schema, a protected RPC endpoint and a minimal update-notification table with Row Level Security.
3. Open a second query. Paste `supabase/organizer.sql`, replace `REPLACE_WITH_YOUR_EMAIL` with your own actual sign-in email address and run it. **Do not commit the edited SQL file containing your email.** This is an allowlist of trip organizers, not a list of your friends.
4. In Authentication, enable the Email provider, account sign-ups and email confirmation. Keep email confirmation on; set a strong password policy (minimum 8 characters recommended).
5. In Authentication > URL Configuration, set Site URL and add an allowed redirect URL:
   `https://sid197.github.io/Trip-Control/`
   If you change the repo name, use the exact new Pages address including its path and trailing slash.
6. Configure custom SMTP in Authentication settings if friends will sign up with email addresses outside your Supabase project team. The default SMTP service is restricted to project-team recipients and has low sending limits. Do **not** grant your travelers project-team access as a workaround. Keep SMTP credentials in Supabase settings, not in GitHub. You can use an email delivery provider with SMTP support. Test signup and password reset before inviting real travelers.

Docs: [Email settings](https://supabase.com/docs/guides/auth/auth-smtp) · [Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)

## 2. Configure the frontend

From your Supabase project's Connect dialog or API settings, copy its Project URL and its **publishable key** (or legacy **anon key**). Enter these in `config.js`, leaving the rest intact.

```js
window.TRIP_CONTROL_CONFIG = Object.freeze({
  supabaseUrl: "https://YOUR-PROJECT-REF.supabase.co",
  supabasePublishableKey: "sb_publishable_YOUR_PUBLIC_KEY",
  supabaseSdkUrl: "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js"
});
```

These two public values are designed for frontend use, whereas secret keys bypass protection. Never commit an sb_secret key, service_role key, database password, SMTP password, personal access token, or live trip data. The browser loads Supabase's v2 SDK from jsDelivr; for reproducible production builds you may pin a vetted release or vendor a vetted SDK locally.

This app runs in local-only mode until the public configuration is supplied. Local demo and real local trips are saved in that browser, not automatically synchronized.

## 3. Publish with GitHub Pages

Create a **new** repo at https://github.com/new named `Trip-Control` under your GitHub account. Use a public repo for standard GitHub Free Pages. Do not upload private data or secrets. Your existing Cricket Matchday repo remains untouched.

Extract the ZIP and open its extracted folder in Git Bash or your terminal. If you created an empty repository, run:

```bash
git init -b main
git add .
git commit -m "Initial Trip Control app"
git remote add origin https://github.com/Sid197/Trip-Control.git
git push -u origin main
```

Alternatively upload the extracted files and folders using GitHub's Add file > Upload files. Preserve the root-level `index.html` and relative file paths. Keep SQL templates free of real emails or secrets.

In the repository go to **Settings > Pages > Build and deployment**:

- Source: Deploy from a branch
- Branch: main
- Folder: / (root)
- Save

Once GitHub finishes publishing, the expected address is:
https://sid197.github.io/Trip-Control/

[GitHub Pages publishing guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## 4. Sign in and invite your group

1. Open the published website, click Sign in > Create account and enter the organizer email from step 1.
2. Verify your email and sign in. You should see your email and Organizer status.
3. Create a trip and add traveler names. New trips by connected approved organizers are shared automatically. To share an existing local trip, select Enable sharing. Link your organizer account to your entry using Sharing.
4. Select Sharing > Invite traveler. Map the exact verified email address to the appropriate traveler profile. Repeat for each traveler.
5. Send them the published app URL (use Copy site link). They must create an account or sign in with that exact email and verify it. Authorized trips appear automatically. Authorizing a traveler in the app does not automatically send an invitation email.
6. Record expenses, loans and repayments. Use Settlements to see suggested payments, then record each transfer only after it actually occurs. Revoke access under Sharing when needed.

**Privacy boundary:** GitHub Pages serves the public application shell. Real shared trip records stay in the private Supabase schema. Only accounts with a confirmed email that own a trip or have a matching invitation are authorized to read it. Every shared write is checked in the database, not just the browser. The app may show a sample trip or support device-local mode without signing in. Exported backups are not access controlled and should be stored privately. Revoking access prevents future reads, but cannot remove copies already downloaded or viewed.

## 5. Test before using real financial data

Local checks (Node.js, no install required):

```bash
node tests/ledger.test.js
node tests/render.test.js
```

For manual local UI testing:

```bash
python -m http.server 8000
```

Open http://localhost:8000. If testing connected auth locally, add this exact local redirect URL in Supabase.

After deploying:
- Test organizer signup, email confirmation and sign-in.
- Add two travelers and record a shared expense, an advance and a partial repayment. Check amounts in Settlements.
- Use another browser profile or private window with a verified second account. Confirm the trip is absent until invited, then available after invitation.
- Confirm the traveler can record their own transaction but cannot edit organizer transactions or settings.
- Check updates across both browser profiles; test conflicting edits and refresh.
- Revoke the traveler, refresh or reopen their browser, and confirm the shared trip is no longer available.
- Optionally run `supabase/test-authorization.sql` in SQL Editor after filling in two existing verified Auth emails. It asserts RPC authorization and permission grants, then rolls back. Never run the test with real emails in committed code.
- Export a backup and test restoration as a local copy. Import from the previous Trip Control site through Trips & data > Export/Import JSON. Shared access and author permissions must be set up again on the new backend.

## Limits and notes

- Shared mode requires Internet, working Supabase authentication and the configured database. There is no offline queue for shared changes; a failed shared write is rolled back in the browser and should be retried after refresh.
- Amounts use fixed integer hundredths to avoid floating-point drift. All transactions in a trip use that trip's currency; no foreign exchange conversion.
- Shared ledger snapshots are revision-checked and limited in size (about 700 KB per trip, up to 100 travelers and 10,000 entries of each transaction type, subject to the size limit). Intended for ordinary small travel groups.
- Ordinary travelers must only be granted app access, not database or Supabase project admin credentials.
- Ledger calculation tests and simulated DOM render tests are included. The SQL migration and end-to-end authenticated flow must be validated in a real Supabase project before use.
