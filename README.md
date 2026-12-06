# Nightowl

A reference manager for Android. It takes citation exports from Google Scholar, PubMed, journal sites and other
reference managers, keeps them in a searchable library on the phone, and stores the article PDFs alongside.

<img src="docs/library.png" alt="The library screen" width="300">

## Install

Open the [latest release](../../releases/latest) on your phone, download the `.apk` and open it. Android asks once
whether your browser may install apps; allow it. A newer version installs over an older one and keeps your library.

Needs Android 7.0 or newer.

## What it does

- **Imports** BibTeX (`.bib`), RIS (`.ris`), EndNote tagged (`.enw`), PubMed / MEDLINE (`.nbib`) and CSL-JSON. The
  format is detected from the content, so a wrong file extension does not matter.
- **Receives** from other apps: it appears under *Open with* for citation files and PDFs, and under *Share* for
  links, selected text, files and PDFs.
- **Looks up** a DOI or PubMed ID online (doi.org, Crossref, NCBI). A shared PubMed, journal, bioRxiv or arXiv
  link is resolved the same way.
- **Online search**: after searching your library, *Search online* looks the words up in OpenAlex (which covers PubMed, Crossref, arXiv and more), with Europe PMC as a fallback. A free OpenAlex key (Library tools, Downloads) raises the daily allowance tenfold.
- **Author search**: the *Author* chip under the search box matches author names only. Online, it lists the people with that name; add keywords to keep only those with at least one paper mentioning any of them, then open a person to see those papers.
- **Author pages**: on a reference, each author is a link to that exact person's OpenAlex profile (identified through the paper, so namesakes are excluded), with their papers newest first and boxes to tick the ones to add.
- **PDF download**: *Find PDF online* fetches a free, legal copy, trying the publisher's own free PDF first (Unpaywall with your email, then Crossref's publisher links), then PubMed Central, then preprint servers. Downloaded PDFs are attached and a copy goes to `Download/Nightowl`, or a folder you choose once in Library tools.
- **PDFs**: attach one to each reference. A PDF shared to the app is checked for its DOI (embedded metadata, link
  targets, first-page text) and matched to a reference you have, or looked up after you confirm the match.
  PDFs open in the PDF app you already use.
- **Search** across title, authors, journal, year, abstract, keywords, tags and notes, ignoring case and accents.
  `"exact phrase"`, `-exclude`, `year:2019-2023`, `title:word`, `tag:name`.
- **Duplicates** are recognised by DOI, PubMed ID, or title with year and first author. Importing a paper you
  already have fills in what was missing and never creates a second copy.
- **New papers**: follow an author or an online search, optionally only for papers mentioning any of a set of keywords. Nightowl checks OpenAlex twice a day, notifies you, and lists new papers under *New*.
- **Warnings**: retractions, corrections and expressions of concern from Crossref (which includes the Retraction Watch database), and the journal version of a preprint, with one tap to switch to it.
- **Citations**: *References* and *Cited by* on each reference (OpenAlex; Europe PMC as fallback), with boxes to tick papers to add. A free OpenAlex key can be set in Library tools, Downloads.
- **Scanning**: photograph a poster, slide or printed reference, or share a screenshot; the text is read on the phone (ML Kit) and the paper is looked up.
- **AI** (optional, your own free keys): Google Gemini, Groq, OpenRouter, Mistral, Cerebras, GitHub Models or any OpenAI-compatible service, tried in order with automatic fallback. Used for tag suggestions and for *Summarize*, which is saved to the note only if you tap *Save to note*. Only Gemini reads the PDF itself; the others get its first pages' text or the abstract.
- **Private library** (the home tab, a bookcase): each tag is a shelf with a brass nameplate; shelves scroll up and down, and each shelf scrolls sideways on its own. Papers lie flat in neat piles of equal-sized books, spines out, newest on top: the title across the spine in one or two lines, then the first author and the year. A journal always gets the same binding; starred papers carry a ribbon. Open a shelf to see the tags that go with it as shelves of their own.
- **Public library** (same bookcase): the papers shared by authors you follow on the network and the new papers of authors and searches you read. You choose topics; each topic is a shelf holding every such paper whose title or abstract mentions it, and whatever matches no topic goes on one pooled shelf. New ones carry an amber dot.
- Tabs, in order: Private library, Public library, Paper search, Author search.
- **Author search**: search published authors (OpenAlex), optionally only those with papers on given topics. An author's page shows their profile first, with **Read** and **Follow**, then their papers. **Read** is private: their new papers (all, or only as senior or corresponding author) come to the Public library, and nobody is told. On the optional network, verified researchers can also **Follow** each other: the followed author is told and can follow back, and followers get the papers that author shares (one tap, no text). Any two authors who have both switched messages on can exchange private messages of up to 500 characters (off when joining; following not needed). Profiles show the verified email domain, ORCID, Google Scholar and a cropped photo (or an owl with a quill).
- **Tags, notes, stars** and sorting.
- **Tag suggestions** (optional): the AI proposes up to 20 tags per reference, offering the tags you already use first; you switch on the ones to keep. Only that reference's title, journal, year, keywords and abstract (or the PDF's first pages) and your tag list are sent; never notes. Keys are stored outside the database. So that a reinstall does not ask for them again, they are kept on your Nightowl account, encrypted on the server (AES-256-GCM), and come back when you sign in.
- **Export** the library as BibTeX or RIS. **Back up** everything, PDFs included, to one zip file and restore it
  on another phone.

Everything stays on the phone. The internet permission is used only for the DOI / PubMed lookups you ask for.

## On an iPhone (or any browser)

The same app runs as a web page: **https://sourena-s.github.io/Nightowl/app/**. On an iPhone, open it in Safari and
tap *Share > Add to Home Screen*; it then opens full screen like an app and works offline.

- Your library (papers, tags, notes, follows) is kept in the browser on that phone. Back it up from
  *Import, back up and more*; the backup opens in the Android app too, and Android backups open here.
- PDFs are not kept: *PDF online* opens the free copy (or the article page) in a new tab.
- New papers from the authors and journals you follow are checked when the page opens.
- AI runs only through the online services (Gemini, Groq and others), not on the phone.
- The Nightowl network (sign-in, sharing, messages) works as in the app.

The pages are built from the app's own files into `docs/app` with `python3 tools/build_web.py` (the tests check that
it is up to date); GitHub Pages serves them from the `/docs` folder.

## Setting up the network (Author search: follow, share, message)

The app works without it; these steps switch on accounts, following, sharing and messages. Details are in
[docs/SOCIAL_SETUP.md](docs/SOCIAL_SETUP.md).

1. **Supabase project** (free): create one, keep the database password, note the project reference and the publishable key.
2. **Repository settings** (*Settings > Secrets and variables > Actions*):
   - secrets `SUPABASE_ACCESS_TOKEN` (from supabase.com/dashboard/account/tokens) and `SUPABASE_DB_PASSWORD`;
   - variables `SUPABASE_PROJECT_REF`, `NIGHTOWL_SUPABASE_URL` (`https://<reference>.supabase.co`) and `NIGHTOWL_SUPABASE_KEY` (the publishable key).
3. **Deploy**: *Actions > Deploy the network > Run workflow*. This creates the tables and rules and deploys the two server functions. Then build the app again (*Actions > Build APK*).
4. **Email for sign-in codes**: Supabase's own email reaches only your Supabase team, so connect a free email service as custom SMTP
   (*Authentication > Emails > SMTP Settings*), and edit the **Magic Link** template to show the code: `{{ .Token }}`.
5. **Coauthor endorsements** (optional): secret `BREVO_API_KEY`, variable `MAIL_FROM`, and GitHub Pages on for the `/docs` folder
   (the corresponding author's approve page lives there).

Who can join: anyone whose sign-in address is the corresponding-author email on a PubMed journal paper, and coauthors at the
same institution whom that corresponding author approves.

### To do on the server (backend)

Status on 6 December 2026 (app 1.0.65): the steps below are waiting. Until they are done, the copy of the library on
your account and the kept API keys give an error in the app; everything else works, including the copy in
Download/Nightowl.

Do them in this order, with the Supabase CLI (`supabase link --project-ref htvrvnigotovgyjgigzf` first):

1. [ ] **Database** (`supabase db push`): adds
   - `20261206140000_backups.sql`: each member's library backup, one row, gzip+base64 JSON (papers with tags and
     notes, the authors and journals read with their keywords and Read all papers, settings); only its owner can read
     or replace it, at most once a minute (`save_backup`, `backup_info`, `my_backup`). The app saves it at most every
     ten minutes after a change.
   - `20261206150000_kept_keys.sql`: the API keys (AI services, Hugging Face, OpenAlex) kept for their owner,
     encrypted; nobody can read the table directly.
2. [ ] **Secret `KEYS_SECRET`**: `supabase secrets set KEYS_SECRET="$(openssl rand -base64 32)"` (32 random bytes,
   base64). The function encrypts the keys with it (AES-256-GCM, the member's id bound in). Keep it unchanged: if it
   changes, kept keys can no longer be read and people enter them once more.
3. [ ] **Function** `nightowl` again (`supabase functions deploy nightowl`): adds `save_keys` and `get_keys`; the
   pilot code is gone from it.
4. [ ] **Remove the old `pilot` function** if it was ever deployed (`supabase functions delete pilot`); the app no
   longer calls it and it is no longer in `supabase/config.toml` or the deploy workflow.
5. [ ] **Try it on a phone**: Import, back up and more shows "Copy on your Nightowl account" with when it was saved;
   uninstall, reinstall, sign in, and the AI keys come back by themselves; "From your Nightowl account" on the empty
   library brings the papers and what you read back.

Done before:

- [x] **Deploy the new database changes**: `20261206100000_invites.sql` (invites from corresponding authors),
      `20261206110000_reading_lists.sql` (reading lists in messages) and `20261206130000_invite_colleagues.sql`
      (invites to colleagues, no paper).
- [x] **Deploy the `nightowl` function again**: invites (`my_papers`, `invite_coauthors`), the co-author check and the
      new request email. It keeps `verify_jwt = true` from `supabase/config.toml` (the function also checks the
      sign-in itself); `APP_PAGE` is not set, so invite emails link to the GitHub Pages app, which is online.
- [x] **Test members renamed** from "Test member ..." to names made from their addresses, as new ones now get.
- [ ] **Try it on phones**: invite a colleague and sign in with that address; send a reading list to another
      member and import it; ask a corresponding author to confirm a co-author and approve the email link.

- [ ] **Add the deploy settings** in the GitHub repository (optional): secrets `SUPABASE_ACCESS_TOKEN` and
      `SUPABASE_DB_PASSWORD`, variable `SUPABASE_PROJECT_REF`. Until then *Deploy the network* runs but skips every
      step; deploys are done by hand with the Supabase CLI instead.
- [x] **Deploy the database changes**: all migrations up to `20261205120000_thread_papers.sql` are on the server
      (shared papers' publication date, notes with shares, papers sent to one person, papers in message threads).
- [x] **Deploy the functions** `nightowl` and `endorse` (`endorse` with `--no-verify-jwt`).
- [x] **No pilot accounts**: every address signs in with an emailed code. Testers who should skip the PubMed check go
      in the server setting `TEST_MEMBERS` (comma-separated).
- [x] **Sign-in email**: custom SMTP (Brevo) and the Magic Link template with `{{ .Token }}`.
- [x] **Endorsement email**: `BREVO_API_KEY`, `MAIL_FROM`, GitHub Pages on `/docs`.
- [ ] **Check on two phones**: sign in, follow someone, share a paper with a note, send a paper privately and see it in
      the message thread on the other phone.
- [ ] **Before sharing the app widely**: send from an address on your own domain (with DKIM) so codes do not land in
      spam (Outlook files mail from a Gmail address sent through Brevo as junk), and remove `TEST_MEMBERS`.

### Free email services

Any of these works as custom SMTP for the sign-in codes. Endorsement emails currently use Brevo's API.

| Service | Free allowance | Note |
|---|---|---|
| Brevo | 300 emails a day | can send from a verified single address; a domain helps delivery |
| Mailjet | 6,000 a month, 200 a day | |
| Resend | 3,000 a month, 100 a day | needs a domain you own |
| MailerSend | 3,000 a month | needs a domain you own |
| SMTP2GO | 1,000 a month | |
| Mailgun | 100 a day | |

Free allowances change; check the provider's pricing page.

## Getting references in

| From | How |
| --- | --- |
| Google Scholar | *Cite* → *RefMan* or *EndNote* → open the downloaded file with Nightowl. *BibTeX* opens as a page of text: select all → *Share* → Nightowl. |
| PubMed | On the article page use the browser's *Share* → Nightowl. Or *Cite* → download `.nbib` → open with Nightowl. |
| Journal page, bioRxiv, arXiv | Browser *Share* → Nightowl. |
| Zotero, EndNote, Mendeley, Scopus | Export `.bib`, `.ris` or `.enw` and open it; you choose which entries to add. |
| A PDF | *Share* or *Open with* → Nightowl. |

## How it is built

The interface and all bibliographic logic are plain JavaScript in `app/src/main/assets/www`, shown in a WebView.
A small Java layer (`app/src/main/java`) provides what only the platform can: the SQLite database, file storage,
share / open-with intake, file pickers and handing PDFs to a viewer. The app has no third-party runtime dependencies.

| Path | What |
| --- | --- |
| `www/js/parsers.js` | Importers and format detection |
| `www/js/model.js` | The reference record: cleaning, names, merging, citation text |
| `www/js/store.js` | All SQL: schema, search, duplicate detection, import, backup |
| `www/js/lookup.js` | DOI and PubMed lookups |
| `www/js/views.js`, `dom.js` | Screens |
| `java/.../Bridge.java` | The methods the page can call (`window.Android`) |
| `java/.../MainActivity.java` | WebView host, intents, pickers |
| `java/.../PdfHints.java`, `PdfPages.java` | Finding the DOI in a PDF |

### Build

Every push to `main` is built by GitHub Actions (`.github/workflows/build.yml`) and published as a release.

Locally, with JDK 17 and the Android SDK:

```
./gradlew assembleRelease        # app/build/outputs/apk/release/app-release.apk
```

### Tests

```
npm ci
npm test            # importers and database layer, against real SQLite (sql.js)
npm run test:ui     # the screens in a phone-sized Chromium; needs Playwright (npm i -D playwright)
./gradlew test      # PDF scanner and text decoding
supabase/tests/run.sh                    # the network's database rules (needs a local Postgres)
node supabase/tests/functions.test.mjs   # the network's server functions
node web-tests/people.test.js            # the People screens (Playwright)
node web-tests/endorse.test.js           # the coauthor approval page (Playwright)
```

The UI tests replace the Java layer with `web-tests/mock-bridge.js`, which implements the same contract.
`tools/ascii_js.py` keeps the JavaScript sources pure ASCII (special characters are written as `\uXXXX`).

### The signing key

`app/nightowl.keystore` is in the repository with its password in `app/build.gradle`. Android only lets an update
replace an installed app when both are signed with the same key, and keeping the key here is what lets every
build, from any machine, update the one on your phone. The cost: anyone who can read this repository could sign
an APK that your phone would accept as an update, if you were to install it. Keep the repository private, or
replace the key with one held in GitHub Actions secrets, if that matters to you. Changing the key means
uninstalling the app once; back up the library first.

## Credits

Text is set in [STIX Two](https://github.com/stipub/stixfonts) (SIL Open Font License, see
`app/src/main/assets/www/fonts/STIX-Two-OFL.txt`).
