# Setting up the Tesseract network

The Authors tab (reading each other, alerts for new readers and short private messages between verified researchers) needs a
Supabase project, an email sender, and a few repository settings. Everything below fits the free plans. Until it is
set up, the app works as before and the Authors tab says the network is not set up.

## How membership works

* **Corresponding authors.** Someone signs in with an emailed code. The server then searches PubMed (with Europe PMC
  as a fallback) for that exact address in an author's affiliation on a journal article. Preprints, errata and
  retracted papers don't count. If it's found, they become a member under the name PubMed gives for them.
* **Coauthors.** Someone whose address isn't found, but who signed in with an institutional address (free mail such
  as Gmail is refused), names a paper they coauthored. Among that paper's authors they pick themselves and a
  corresponding author whose PubMed address shares their institution's domain. That person gets an email with an
  approve/decline link, valid for 48 hours. On approval they become a member, shown as "endorsed by" that author.
* **Members** can search each other by name and **follow** each other: the followed person is told (and can follow
  back), and followers get the papers that person shares (one tap, no text) in their New tab. Any two members who
  have both switched messages on in their profile can message each other (off when joining); following is not needed. Profiles
  show the domain of the verified address, ORCID, Google Scholar and a photo. Messages are capped at 500 characters,
  60 an hour and 20 new conversations a day; follows at 200 a day. Members can block, report, remove followers and delete their account.
* **Reading** an author is private and stays on the phone: their new papers come from OpenAlex, and nobody is told.
* Email addresses are never visible to other members. The only person who sees one is the corresponding author
  asked to endorse a coauthor.

## 1. Supabase project (free)

1. Create a project at [supabase.com](https://supabase.com). Choose an EU region (Frankfurt) and keep the database
   password.
2. Note the **project reference** (the `abcd…` in `https://abcd….supabase.co`) and, under *Project Settings > API
   Keys*, the **publishable** (anon) key. The publishable key is meant to be public. Never use the secret or
   service-role key in the app.
3. *Authentication > Sign In / Providers*: keep Email enabled and keep **"Confirm email" on**. Sign-in codes still work
   (the code confirms the address); with it off, anyone could sign up with a password for someone else's address and
   the account would count as confirmed. The server function also refuses to make a password-only session a member.

Free projects pause after a week without activity. Once real people rely on the network, upgrade to Pro ($25/month).

## 2. Email: Brevo (free, 300 emails a day), or another free service

Mailjet (6,000 a month), Resend or MailerSend (3,000 a month, need your own domain), SMTP2GO (1,000 a month) and Mailgun
(100 a day) also work as custom SMTP for the sign-in codes; endorsement emails currently use Brevo's API.

Supabase's built-in email only reaches members of your own Supabase team, so sign-in codes need your own sender.

1. Create a [Brevo](https://www.brevo.com) account. Add and verify a sender address. Authenticating a domain you
   own gives much better delivery.
2. *SMTP & API*: create an **SMTP key** (for sign-in codes) and an **API key** (for endorsement emails).
3. In Supabase, *Authentication > Emails > SMTP Settings*: enable custom SMTP with host `smtp-relay.brevo.com`,
   port `587`, your Brevo login as user, the SMTP key as password, and your verified sender.
4. *Authentication > Emails > Templates > Magic Link*: the app signs in with a **code**, so the email must show it.
   For example, subject `Your Tesseract code`, body:

   ```html
   <p>Your Tesseract sign-in code is:</p>
   <p style="font-size:24px;letter-spacing:4px"><b>{{ .Token }}</b></p>
   <p>If you did not ask for it, ignore this email.</p>
   ```

## 3. The approval page (GitHub Pages)

Supabase does not serve web pages, so the page a corresponding author opens is `docs/endorse.html` in this
repository. To publish it, go to the repository's *Settings > Pages* and deploy from branch `main`, folder
`/docs`. It then lives at `https://sourena-s.github.io/Tesseract/endorse.html`. If it ends up somewhere else, set
the variable `ENDORSE_PAGE` (below) to its address.

## 4. Repository settings

*Settings > Secrets and variables > Actions*:

| Kind | Name | Value |
|---|---|---|
| Secret | `SUPABASE_ACCESS_TOKEN` | a personal token from supabase.com/dashboard/account/tokens |
| Secret | `SUPABASE_DB_PASSWORD` | the database password from step 1 |
| Secret | `BREVO_API_KEY` | the Brevo **API** key |
| Secret | `NCBI_API_KEY` | optional: an NCBI key allows more PubMed lookups per second |
| Variable | `SUPABASE_PROJECT_REF` | the project reference |
| Variable | `MAIL_FROM` | the verified Brevo sender address |
| Variable | `TESSERACT_SUPABASE_URL` | `https://<project reference>.supabase.co` (the old name `NIGHTOWL_SUPABASE_URL` still works) |
| Variable | `TESSERACT_SUPABASE_KEY` | the publishable key (the old name `NIGHTOWL_SUPABASE_KEY` still works) |
| Variable | `ENDORSE_PAGE` | optional: the approval page address, if not the default |

## 5. Deploy

1. *Actions > Deploy the network > Run workflow*. This creates the tables and rules, deploys the two server functions
   and gives them their settings. It runs again by itself whenever `supabase/` changes.
2. *Actions > Build APK > Run workflow* (or push any change). The new release has the network address built in.

## Checking it

* Sign in on the phone with an address that is the corresponding-author email on a PubMed paper. The app should
  welcome you by your PubMed name.
* Reports and endorsement requests are visible in the Supabase *Table Editor* (`reports`, `endorsements`). Handle
  reports there: delete a member's row in *Authentication > Users* to remove them.

## Tests

* `supabase/tests/run.sh`: the database rules on a local Postgres (needs `PGHOST`/`PGUSER`).
* `node supabase/tests/functions.test.mjs`: the server functions against fake PubMed, Supabase and Brevo.
* `node web-tests/people.test.js` and `node web-tests/endorse.test.js`: the People screens and the approval page.

All of these run in the *Build APK* workflow, apart from the two browser tests.
