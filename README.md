# Tesseract

A reference manager for Android. It takes citation exports from Google Scholar, PubMed, journal sites and other
reference managers, keeps them in a searchable library on the phone, and stores the article PDFs alongside.

<img src="docs/library.png" alt="The Personal library screen" width="300">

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
- **Online search**: after searching your library, *Search online* looks the words up in OpenAlex (which covers PubMed, Crossref, arXiv and more), with Europe PMC as a fallback. A free OpenAlex key (AI services) raises the daily allowance tenfold.
- **Author search**: searching online for a name lists the people with that name (OpenAlex); open a person to see their papers and Read or Follow them.
- **Author pages**: on a reference, each author is a link to that exact person's OpenAlex profile (identified through the paper, so namesakes are excluded), with their papers newest first and boxes to tick the ones to add.
- **PDF download**: *Find PDF online* fetches a free, legal copy, trying the publisher's own free PDF first (Unpaywall with your email, then Crossref's publisher links), then PubMed Central, then preprint servers. Downloaded PDFs are attached and a copy goes to `Download/Tesseract`, or a folder you choose once in Library tools.
- **Kept safe**: the library (papers, keywords, notes, what you read, Concepts and settings) goes to the copy on your Tesseract account a few seconds after each change and at once when the app is put away, and to `Download/Tesseract` with its PDFs, where it outlives the app. Android's own Google backup keeps only the sign-in and AI keys, not the library, so a fresh install starts empty until you bring the library back. Where it is saved is its own setting (Library tools, *Where Tesseract saves*): `Download/Tesseract` unless you choose another folder, which gets `tesseract-library.json` and a `pdf` folder; a phone that kept it in `Download/Nightowl` before the rename keeps that folder until you choose another. A folder that already holds a library file is brought in before Tesseract writes there.
- **Import**: *Import a library file* takes a backup `.zip` or any library `.json` (`tesseract-library.json`, or one saved under the app's earlier names) from any folder, the picker opening at `Download/Tesseract`. *Import PDFs from a folder* takes the PDFs from any folder for papers without one, matched by file name; the picker opens at the `pdf` folder next to the library file imported last (else `Download/Tesseract/pdf`), and importing a `.json` whose papers had PDFs offers it at once. Nothing is overwritten.
- **PDFs**: attach one to each reference. A PDF shared to the app is checked for its DOI (embedded metadata, link
  targets, first-page text) and matched to a reference you have, or looked up after you confirm the match.
  PDFs open in the PDF app you already use.
- **Search** across title, authors, journal, year, abstract, the publisher's keywords, your keywords and notes, ignoring case and accents.
  `"exact phrase"`, `-exclude`, `year:2019-2023`, `title:word`, `keyword:name` (`tag:` still works).
- **Duplicates** are recognised by DOI, PubMed ID, or title with year and first author. Importing a paper you
  already have fills in what was missing and never creates a second copy.
- **New papers**: follow an author or an online search, optionally only for papers mentioning any of a set of keywords. Tesseract checks OpenAlex twice a day, notifies you, and lists new papers in the *Public library*.
- **Warnings**: retractions, corrections and expressions of concern from Crossref (which includes the Retraction Watch database) and OpenAlex; a retracted paper's title is bright red with a note. The journal version of a preprint, with one tap to switch to it.
- **Full records**: opening a paper gathers its record from OpenAlex, Crossref, PubMed and Semantic Scholar, merged by DOI: the abstract (also for papers shared or sent to you, which travel without one), the authors' ORCIDs, notices, and the other version of a preprint; a preprint and its journal version show as one box with both PDFs and the publisher's page.
- **Citations**: *References* and *Cited by* on each reference (OpenAlex; Europe PMC as fallback), with boxes to tick papers to add. A free OpenAlex key can be set in AI services.
- **Scanning**: photograph a poster, slide or printed reference, or share a screenshot; the text is read on the phone (ML Kit) and the paper is looked up.
- **AI** (optional, your own keys; online only): Anthropic Claude (Opus 5.5 by default, or Sonnet 5.5, Haiku 5.5, Fable 5.2 or any model your key offers; a paid key from the Claude Console), Google Gemini, Groq, OpenRouter, Mistral, Cerebras, GitHub Models (free keys) or any OpenAI-compatible service. Each time you start an AI job (keywords for a paper, Organise, a summary) a sheet asks which services and which model each; ask one, or several at once, and a reviser you choose merges their answers into the final one. Keywords made on their own when a paper is added use the last choice. Used for keyword suggestions, Organise keywords and *Summarize*, which is saved to the note only if you tap *Save to note*. The request for keywords can be edited (by default 10 per paper, at least 5 new, covering the disease and the methods, in British English). Only Gemini reads the PDF itself; the others get its first pages' text or the abstract.
- **Tour**: offered on the first start (with a box to not ask again), a green arrow and a card through the four tabs,
  with a progress bar. It runs on an example library of its own (papers of Einstein, Newton, Galileo and others, with
  keywords, Concepts, a reading logic and new papers), kept in memory and gone when the tour ends: your library is not
  touched. Where something is typed, tapped or swiped, the card asks you to try it there. End it at any step, and take
  it again from the three-stripe menu (*Tour*).
- **Personal library** (the home tab): your Concepts, keywords, journals and authors as chips, the most used first, one topic at a time; tap one to show its papers; several chips on one page show the papers of any of them, each in its own box; chips on another page start afresh. Back and forward step through what you chose. Papers stand in coloured shelf boxes: with no chip on, the keywords that together cover the most papers (a paper can be in several), then *Uncategorized*. A slider limits them by publication date (3 months to all), under the topic slider. The grip under both brings the chips back with a tap or a drag down, and folds them away only with a drag up.
- **Public library**: the papers shared by authors you follow on the network and the new papers of the authors, journals and searches you read, new ones on top with what brought them. Swipe right to add a paper to the Personal library (green; again: its note, send and share, in yellow), left to put it out of scope (red; it moves below an orange line on the next visit). A red paper swiped right goes straight to green, a green one swiped left straight to red.
- **Shared Personal libraries** (network): the *Personal library private* switch on your profile, under *Reading logic
  private* (private when you sign up; switched on, open to your followers or to everyone) lets others open your Personal library, without your notes or PDFs. Deactivating
  your network switches sharing off. *Libraries* in the three-stripe menu switches to a library
  you added with its **+** (*View libraries of people you follow*); their papers are sorted under your own keywords and Concepts, and
  swiping right adds one to yours.
- **Preprints and their journal versions**: one paper, though their DOIs differ (the same title, years close, the same first author): the journal version's details first, the gaps filled from the preprint, keywords and notes of both, the preprint's DOI kept as its preprint. Joined when either arrives, and once at start for pairs already in the library.
- **Your network in the Public library**: in the reading network, *Use this network in the Public library* chooses one of its networks (kept on this device only). The Public library then has a network button beside its search: the network in place of the chips and the topic slider (the timeline stays), the authors with papers there in red; tapping one shows only their papers, tapping again all of them.
- **Notes on Public library papers**: after a right swipe, *Write a note*; a paper with a note keeps a yellow quill.
- **Profile**: a short bio, keyword chips and an institute taken from one of your papers.
- **Open reading logic**: a switch on your profile shares your reading logic (the authors and journals you read with their keyword groups, your keywords and Concepts) openly: others see it on your profile and save what they want of it. It is brought up to date when you open your profile. In a conversation, the menu sends it to that person.
- **Reading logic**: keyword groups per author or journal and global ones for all authors and all journals; within a group every element must match, between groups any one. Matching is by whole words, in every British and American spelling. A *Concept* (Search logic: *Keywords and Concepts*) is a named set of keywords used as `@name`. Notifications per author or journal. *Send my reading logic and keywords to a follower* (Search menu) sends it as a message, with a *Keywords and concepts* tick at the bottom for your keywords and Concepts.
- Tabs, in order: Personal library, Public library, Search (papers, authors, journals and the Search logic), My network.
- **Adding papers**: *Add papers* in the menu, or the **+** on the Personal library: a file (BibTeX, RIS, EndNote, .nbib, PDF), a citation pasted, a DOI or link, a folder of PDFs, or a backup. The OpenAlex key and the theme are in *Export and settings*.
- **Author search**: search published authors (OpenAlex), optionally only those with papers on given topics. An author's page shows their profile first, with **Read** and **Follow**, then their papers. **Read** is private: their new papers (all, or only as senior or corresponding author) come to the Public library, and nobody is told. On the optional network, verified researchers can also **Follow** each other: the followed author is told and can follow back, and followers get the papers that author shares (one tap, no text). Any two authors who have both switched messages on can exchange private messages of up to 500 characters (off when joining; following not needed). Profiles show the verified email domain, ORCID, Google Scholar and a cropped photo (or a tesseract with a quill).
- **Reading network** (three-stripe menu): from the papers in your library, a graph of the authors you read (ringed) and the co-authors you do not read yet, pruned to each one's strongest links, each coloured by degree centrality (how many people they wrote with: five steps of one blue), each link coloured by the papers the two wrote together (five steps of one orange) and with groups who write together (modularity) each laid round a circle of its own, the circles apart; the graph's networks (linked authors; those linked to nobody are left out) are chosen above it, largest first, and *Deep scan this network* scans only that network's authors; two fingers zoom and move it, dots and labels keeping their size; each author is labelled with their surname, no dot or label overlapping another, and a tap shows their full name and affiliation (OpenAlex) with a way to their page; *Deep scan* (10 to 50 authors, the last 5, 10 or 20 years) takes the authors you read and the most connected authors in your library, fetches all their papers of those years from OpenAlex with every co-author (people told apart by their OpenAlex id, affiliations included) and draws the graph and the authors to read from those papers instead, with a switch back to your library; a list of authors to read, ranked by the papers they wrote with the authors you read (shared fairly in large teams; consortia of more than 30 make no links), each opening their page with **Read**; keywords your papers carry (or title phrases) that are not among yours; and papers that mention one of your keywords without having it, added in one tap with Undo. Worked out on the phone; affiliations are not in the records, so institutes are not shown.
- **Keywords, notes** and sorting. *Define keywords and Concepts* (in Search logic, above the subtabs): rename, merge, delete, British or American spelling, Concepts, and AI proposals as coloured chips (on by default; hold or double-click one to change it).
- **Keyword suggestions** (optional): the AI proposes keywords for a reference, offering the ones you already use first; all come switched on, and you switch off the ones not to keep. Only that reference's title, journal, year, keywords and abstract (or the PDF's first pages) and your keyword list are sent; never notes. Keys are stored outside the database. If you switch on *Keep AI keys on my Tesseract account* (Library tools), they are also kept on your Tesseract account, encrypted on the server (AES-256-GCM), and come back when you sign in after a reinstall.
- **Export** the library as BibTeX or RIS. **Back up** everything, PDFs included, to one zip file and restore it
  on another phone.

The library lives on the phone. The internet is used for the lookups you ask for (doi.org, Crossref, PubMed, OpenAlex,
Europe PMC, Semantic Scholar, Unpaywall), the twice-daily check for new papers, the AI services you set up, and, once you
sign in to the Tesseract network, a copy of the library on your account. AI keys go to your account only if you switch on
*Keep keys on my account* in AI services (they are then encrypted with the server's key).

## On an iPhone (or any browser)

The same app runs as a web page: **https://sourena-s.github.io/Tesseract/app/**. Added to the Home Screen it opens full
screen like an app and works offline. The page says how, once, for each kind of device:

- **iPhone and iPad**: open it in Safari and tap *Share > Add to Home Screen* (on an iPad, Share is at the top). On an
  iPhone, text fields do not zoom the page, sheets stay above the home bar and the clock stays readable.
- **Android tablet**: Chrome's menu, *Add to Home screen* (or the tip's *Add* button).
- **Android phone**: the page points to the Android app, which keeps PDFs and checks for new papers every day.
- **Computer**: it stays a web page in the browser, with nothing to add.

- Your library (papers, tags, notes, follows) is kept in the browser on that phone. Back it up from
  *Import, back up and more*; the backup opens in the Android app too, and Android backups open here.
- Safari may clear a website's data after a week without a visit, and the Home Screen app has storage of its own: use
  Tesseract from the Home Screen and sign in to the Tesseract network so there is a copy on your account.
- Only one tab saves the library; a second tab says so and saves nothing. If the browser's storage cannot be read,
  Tesseract says so and does not save over it.
- On a computer: drop a citation file on the page or paste citation text to import it; `/` searches, `1`-`4` switch
  tabs, `n` adds a paper, Esc and the browser's Back close what is open; a link ending in `?open=public` (or `private`, `search`,
  `network`) opens on that tab, as a tap on a new-papers notification does.
- PDFs are not kept: *PDF online* opens the free copy (or the article page) in a new tab.
- New papers from the authors and journals you follow are checked when the page opens.
- AI runs only through the online services (Claude, Gemini, Groq and others), not on the phone.
- The Tesseract network (sign-in, sharing, messages) works as in the app.

The pages are built from the app's own files into `docs/app` with `python3 tools/build_web.py` (the tests check that
it is up to date); GitHub Pages serves them from the `/docs` folder.

## Setting up the network (Author search: follow, share, message)

The app works without it; these steps switch on accounts, following, sharing and messages. Details are in
[docs/SOCIAL_SETUP.md](docs/SOCIAL_SETUP.md).

1. **Supabase project** (free): create one, keep the database password, note the project reference and the publishable key.
2. **Repository settings** (*Settings > Secrets and variables > Actions*):
   - secrets `SUPABASE_ACCESS_TOKEN` (from supabase.com/dashboard/account/tokens) and `SUPABASE_DB_PASSWORD`;
   - variables `SUPABASE_PROJECT_REF`, `TESSERACT_SUPABASE_URL` (`https://<reference>.supabase.co`) and `TESSERACT_SUPABASE_KEY` (the publishable key). The names from before the rename, `NIGHTOWL_SUPABASE_*`, are still used while the new ones are not set.
3. **Deploy**: *Actions > Deploy the network > Run workflow*. This creates the tables and rules and deploys the two server functions. Then build the app again (*Actions > Build APK*).
4. **Email for sign-in codes**: Supabase's own email reaches only your Supabase team, so connect a free email service as custom SMTP
   (*Authentication > Emails > SMTP Settings*), and edit the **Magic Link** template to show the code: `{{ .Token }}`.
5. **Coauthor endorsements** (optional): secret `BREVO_API_KEY`, variable `MAIL_FROM`, and GitHub Pages on for the `/docs` folder
   (the corresponding author's approve page lives there).

Who can join: anyone whose sign-in address is the corresponding-author email on a PubMed journal paper, and coauthors at the
same institution whom that corresponding author approves.

### To do on the server (backend)

**Deployed by hand on 11 December 2026** (all migrations through `20261211300000`, functions `tesseract`, `nightowl` and `endorse`). The *Deploy the network* workflow has still never deployed: without the secrets
`SUPABASE_ACCESS_TOKEN` and `SUPABASE_DB_PASSWORD` and the variable `SUPABASE_PROJECT_REF` it skips every step but
still shows success. Until they are added, each server change must be deployed by hand from a computer with the Supabase CLI,
signed in (`supabase login`) and linked (`supabase link --project-ref <reference>`):

```
supabase migration list                    # which migrations the server has
supabase db push --include-all             # the missing ones, in order
supabase functions deploy tesseract
supabase functions deploy nightowl         # the same function under its old name, for older apps
supabase functions deploy endorse --no-verify-jwt
```

Or add the two secrets and the variable to the repository (*Settings > Secrets and variables > Actions*) and run
*Actions > Deploy the network*, which then deploys on every push to `main`.

Migrations added since the last deploy (6 December): `20261208120000_backup_often`, `20261208200000_network_off`,
`20261208210000_network_off_shares`, `20261209010000_send_stars`, `20261209100000_hardening`, `20261209200000_terms`,
`20261210100000_profile_bio`, `20261210200000_open_library` (shared Personal libraries, `open_library`),
`20261210300000_share_needs_network` (sharing off while the network is deactivated). The function `nightowl` changed
too (terms, invites, profile bio, `open_library`).

- [x] Deploy the migrations and both functions (above).
- [x] **Reading logic open to all (11 December 2026, deployed):** push `20261211200000_open_logic` (`members.logic_open`,
      `members.logic`; `person_row` and `set_profile` redefined). Until it is on the server, the switch on your
      profile says *Not saved*.
- [x] **Follow requests (11 December 2026, deployed):** push `20261211300000_follow_requests` (`follow_requests`,
      `request_follow`, `answer_follow`; `person_row` redefined; a follow now needs an accepted request). Until it is
      on the server, Follow still follows at once.
- [x] **Your name, changed a little (11 December 2026, deployed):** push `20261211100000_edit_name` (`members.paper_name`,
      `name_change_ok`, `set_name`, `my_paper_name`). Until then the pencil by your name says the server cannot change
      names yet.
- [x] **Supabase dashboard, Authentication, Emails, SMTP Settings: Sender name "Tesseract"** (done 11 December 2026;
      the Brevo settings stay). The *Magic link or OTP* template now reads *Your Tesseract code* / *Your Tesseract
      sign-in code is: ... Do not share this code with anyone.*
- [x] **Second and changed addresses (10 December 2026, deployed):** push `20261210400000_member_emails` (a member's personal
      address, codes for addresses, `endorsements.new_email`, `address_owner`) and deploy `tesseract`, `nightowl` and
      `endorse` again (`emails`, `send_email_code`, `confirm_email_code`, `request_address_coauthor`,
      `remove_personal_email`; `sign_in_address` on `endorse`; an approval for a new address changes the account's
      address). Until then the Profile shows no email section and the app signs in as before.
- [ ] On a phone: Deactivate network and *Share my personal library* keep their setting after leaving the tab; a
      follower can add your library with the **+** and open it.

New with the Tesseract version (8 December 2026):

- [ ] **Password sign-in**: the app now signs in with an emailed code once, then asks for a password (Supabase
      `auth/v1/token?grant_type=password`, set with `PUT auth/v1/user`). In the Supabase dashboard, Authentication,
      Providers, Email: keep email sign-in on and set the minimum password length to 8 (the app asks for 8). If
      *Secure password change* is on, changing the password later from the profile may ask for a fresh sign-in by code.
- [x] **Names kept from before the rename to Tesseract** (9 December; renamed on 10 December, see below), so updates install over the old app and no data
      moves: the server function `nightowl`, the Android package `io.github.sourena_s.nightowl`, the repository
      variables `NIGHTOWL_SUPABASE_*`, the browser's storage names, and the repository is now `sourena-s/Tesseract` (its pages,
      linked from emails, are `sourena-s.github.io/Tesseract`; GitHub does not redirect the old `/eagle/` pages). Library files and folders from before
      (`eagle-library.json`, `nightowl-library.json`, `Download/Eagle`, `Download/Nightowl`) are still read.
- [ ] **The last old names renamed** (10 December): the Android package is now `io.github.sourena_s.tesseract`, the
      server function `tesseract` (the app calls `functions/v1/tesseract`), the repository variables
      `TESSERACT_SUPABASE_*`, the database `tesseract.db`, the browser's storage `tesseract`. To finish:
      - deploy the function `tesseract` (`supabase functions deploy tesseract`); keep `nightowl` deployed until no
        phone runs an older version, then delete it (`supabase functions delete nightowl`);
      - set the variables `TESSERACT_SUPABASE_URL` and `TESSERACT_SUPABASE_KEY` (same values), then delete the
        `NIGHTOWL_SUPABASE_*` ones;
      - **phones reinstall once**: Android sees the new package as a new app, so it installs beside the old one. Open
        it, allow `Download/Tesseract` (or sign in: the copy on your account comes back), check the library, then
        uninstall the old Tesseract. Best released together with the new signing key (*Later*), so it is one reinstall;
      - the browser version moves its library and keys to the new storage names by itself on first load;
      - the Supabase project is still called `nightowl` in the dashboard (Project settings, General, to rename).
- [x] **Deploy the functions again** so their emails say Tesseract (codes for addresses, invites, endorsements;
      deployed 11 December 2026, with the new invite text). The sign-in code email itself is sent by Supabase: see
      *Sender name* above.
- [ ] **Terms of Use and Privacy Notice** (`docs/terms.html`, version `2026-12-09`, published at
      `sourena-s.github.io/Tesseract/terms.html`): accepted with a tick before the sign-up code is sent, recorded on the
      account (`terms_acceptances`, migration `20261209200000_terms.sql`); the server makes nobody a member without it,
      and members are asked once. To change them: edit the page, raise `TERMS_VERSION` in `supabase/functions/_shared/core.mjs`
      and `js/people.js` together, deploy. Not legal advice: have a lawyer check them.
- [ ] **Developer invites**: the developer (server setting `DEVELOPERS`, comma-separated; by default
      `sourena.soheili@gmail.com`) sends invites to any address, without a limit, from My network's menu, *Send invites
      (developer)*. Every invite email now carries an activation link (`/app/#invite=address`) that opens Tesseract at
      the code step with the address filled in. Needs the functions deployed again.
- [ ] **Database**: `20261208120000_backup_often.sql` (`save_backup` takes a copy every 5 seconds instead of once a
      minute: the app now sends the library a few seconds after each change). Applied by the *Deploy the network*
      workflow when pushed.

Status on 6 December 2026: the server is up to date with the app.

0. [x] **Database**: `20261206160000_share_note.sql` (`set_share_note`: change or remove the note on a paper you
   shared, from My network, Shared) is on the server.
1. [x] **Database**: `20261206140000_backups.sql` (each member's library backup, owner only, at most once a minute)
   and `20261206150000_kept_keys.sql` (API keys kept encrypted; no signed-in user can read the table) are on the server.
2. [x] **Secret `KEYS_SECRET`** is set: 32 random bytes made on the deploying computer and never shown or stored
   anywhere else. Do not change it: kept keys would no longer open, and people would type their keys once more.
3. [x] **Function** `nightowl` deployed with `save_keys` and `get_keys`, without the pilot code.
4. [x] **Old `pilot` function**: it was never deployed, so there was nothing to delete.
5. [ ] **Try it on a phone**: Import, back up and more shows "Copy on your Tesseract account" with when it was saved;
   uninstall, reinstall, sign in, and the AI keys come back by themselves; "From your Tesseract account" on the empty
   library brings the papers and what you read back.

Keep an eye on the free plan's 500 MB database: a backup can be up to 8 MB per member (Supabase dashboard, Database,
usage).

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

### To do on the server: hardening (9 December 2026)

- [x] **Database**: `20261209100000_hardening.sql` (members readable only through the functions, photos fetched once
      per person, member search index, the account copy saved only over the copy the device saw and the day-old copy
      kept, limits and a cache for lookups before sign-up). Applied by *Deploy the network*.
- [x] **Functions**: deploy `nightowl` and `endorse` again (sign-up needs a session from an emailed code; same
      institution for co-author requests; single-use codes; invites; lookup limits; plain error messages).
- [ ] **Supabase dashboard, Authentication, Providers, Email: turn "Confirm email" on.** With it off, anyone can sign up
      with a password for another person's address and the account counts as confirmed. The function now refuses to
      make such a session a member, but the account itself would still exist. Sign-in codes keep working with it on.

### To do on the server: reading logic for followers (12 December 2026)

- [ ] **Database**: `20261212100000_logic_share.sql` (`supabase db push --remote --include-all`). The reading logic can be
      shared with your followers only, or with everyone (`logic_share`: off, followers, everyone); `logic_open` stays for
      older apps. Until it is deployed, choosing *Your followers* says the server does not have the setting yet and
      changes nothing; *Everyone* works as before. No function to deploy.

### To do on the server: review (10 December 2026)

- [x] **Functions** (deployed 11 December 2026): deploy `tesseract`, `nightowl` and `endorse` again (`supabase functions deploy ... --remote`, as
      above). Signing in with a personal address now takes at most 10 passwords an hour per address, from any
      connection (before, only per connection, so many connections could keep guessing an account's password); and
      the limits before sign-up use Cloudflare's address of the caller (`cf-connecting-ip`), which the caller cannot
      choose, instead of the first `x-forwarded-for` hop, which it can. No migration: the tries are counted in
      `lookup_hits`.
- [ ] **After that deploy, check on a phone**: sign in with a personal address (right password: it works; 11 wrong ones
      within an hour: *Too many tries*). The limit has a cost: anyone who knows a member's personal address can block
      signing in with it for an hour by typing wrong passwords; the institutional address still works. If that
      happens in practice, count only failed tries per address and add a short delay instead.
- [ ] **Sign-in method that cannot be read** (`provedByCode` in `supabase/functions/_shared/core.mjs`): a token whose
      `amr` claim cannot be read counts as signed in with a code, so it may join. Supabase tokens always carry `amr`,
      so this is unlikely to matter; to make it refuse instead, the tests' fake tokens (`tok-ann` and others in
      `supabase/tests/functions.test.mjs`) must first become JWTs with `amr`.

### Later

- [ ] **Two-way sync** between phones and the web: the copy on your account is now saved only over the copy a device
      last saw (another device's save is brought in first) and deleted papers stay deleted, but each save still sends
      the whole library. True two-way sync would send per-record changes and merge papers, keywords, notes and what you read.
- [ ] **Semantic Scholar key** (optional): the app uses its public allowance; a key would raise it.
- [ ] **Browser tests** (`npm run test:ui`, `test:web`, `people`, `ribbon`, `tags`, `drag`, `keep`, `keeper`, `local`,
      `import`, `organise-ui`, `organise-ai`, `shots`, Playwright): all fail on the current screens (they did before the
      December review too) and need rewriting; then run them, and `web-tests/web-safety.test.js` (passing), in the
      *Tests* workflow. Checked on 10 December: most fail on things that changed on purpose, not on bugs: buttons and
      screens that moved (the Star button, Library tools, Search's Reading subtab, the join form), keywords now
      starting with a capital (`tau` is `Tau`), papers folded in boxes on the Personal library, and *From a file* on the
      empty library. Not looked into yet: `keeper` (*last email filled in*), `organise-ai` (waits for a dialog) and
      `keep` (*the account copy is saved, gzip-compressed*; `account-sync`, which passes, covers the same).
- [ ] **Backups encrypted on the device**: the library copy on your account is stored as sent (gzip), and kept AI keys
      are encrypted with the server's key, so the server could read both. Encrypting on the device needs a key the
      owner keeps (a passphrase or recovery code): losing it would lose the copy, so it needs a recovery design first.
- [ ] **Signing key (most urgent, 10 December 2026 review)**: the APK is signed with `app/tesseract.keystore`, whose
      passwords are in `app/build.gradle` in this public repository, so anyone could sign an "update" that installs over
      Tesseract and reads its library, session and AI keys. Add the `TESSERACT_KEYSTORE_*` secrets (see *The signing
      key*), uninstall and reinstall once, then delete `app/tesseract.keystore` from the repository. Best together with
      the package rename's reinstall (above), so phones reinstall only once.
- [ ] **Server speed**: the function asks the auth server who the caller is on every call; for actions that need no
      fresh check, the token's claims (already verified by the gateway) would do and save a round trip.
- [ ] **Desktop paper cards**: swipes and long-press have mouse equivalents (the open preview's buttons, right-click),
      but the closed cards in the lists show no buttons for them; hover buttons would make them discoverable.
- [ ] **Java changes from the December review** (compact feed records, WAL, AI thread pool): they compile (*Build APK*
      1.0.140, 10 December); still to check the feed on a phone.

### Later: from the review of 10 December 2026

Found in the review and not fixed yet (small, or a choice for the owner):

- [ ] **Search, one failure, two messages**: when OpenAlex cannot be reached, Search shows *OpenAlex could not be
      reached.* at the top and *The search services could not be reached. Check the internet connection.* under Papers
      (`online.js`, `views.js`, near *search services could not be reached*). One message would do.
- [ ] **Acronyms typed in lower case**: keywords start with a capital, so `dna, mri` becomes `Dna, Mri` (`U.capital` in
      `js/util.js` keeps mixed case such as mRNA, but not an acronym typed all in lower case). A short list of known
      acronyms (DNA, RNA, MRI, PET, GWAS, fMRI ...) would keep them as they should be.
- [ ] **Folded boxes in the Personal library**: each row reads *First author et al. (year) Journal*, so papers by the
      same author in the same year and journal look alike until the box is opened. A few words of the title would tell
      them apart.
- [ ] **A PDF over 300 MB** (`Downloads.java`): the download stops and the app says the site *offered a web page, not
      a PDF*; it should say the PDF is too large to keep.
- [ ] **Bringing PDFs back from a folder** (`MainActivity.pickPdfsBack`): the list of PDFs wanted is kept only in memory;
      if Android closes the app while the folder picker is open (low memory), the chosen folder brings nothing back.
      Keep the list in a file in the cache (not in the saved state, which it could be too large for).
- [ ] **Leftovers ESLint finds**: unused variables (`found` in the journal list and `lowOpen` in `views.js`;
      `pollTimer` in `people.js`, whose interval is never cleared) and unused names in `exporters.js` (`U`),
      `online.js` (`P`, `has`) and `web/js/webbridge.js` (`fold`, `meta`).

### Later: from the review of 12 December 2026

Options to reconsider (not done):

- [ ] **Paper actions in the open paper**: an open paper would show one row of actions under its abstract (*Note*,
      *Share*, *Cite*, *More*), with *Add note* there and the pen moved into *More*, instead of the swipe-right panel
      being the only way to share or annotate. Easier to find; the swipe would stay as the quick way.
- [ ] **Backups on the account, incremental too**: the file in Download/Tesseract and the copy on the account are now
      made from each paper's kept JSON (only changed papers are read and written out again), but the account copy is
      still uploaded whole (gzipped). Sending only the changed papers needs a new table and RPC on the server.
- [ ] **Spacing tokens**: the type scale is done; paddings and gaps still use many near values.

Done (12 December 2026, second round): one share sheet (who sees it, the paper as a citation or a file, who can
open your whole library); Search logic in three subtabs (Keywords and Concepts, Authors, Journals); the chip window
capped at 180 px on tablets and desktops; one type scale (`--fs-xs` 12 to `--fs-xxl` 24 px, nothing under 12 px);
`views.js` kept in parts (`app/src/main/views`, joined by `tools/build_views.py`) and 152 CSS rules no screen used
removed; incremental backups; authors "wrote this", journals "published this".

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
| Google Scholar | *Cite* → *RefMan* or *EndNote* → open the downloaded file with Tesseract. *BibTeX* opens as a page of text: select all → *Share* → Tesseract. |
| PubMed | On the article page use the browser's *Share* → Tesseract. Or *Cite* → download `.nbib` → open with Tesseract. |
| Journal page, bioRxiv, arXiv | Browser *Share* → Tesseract. |
| Zotero, EndNote, Mendeley, Scopus | Export `.bib`, `.ris` or `.enw` and open it; you choose which entries to add. |
| A PDF | *Share* or *Open with* → Tesseract. |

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
| `app/src/main/views/*.js` | Screens, in parts by area; `tools/build_views.py` joins them into `www/js/views.js` |
| `www/js/dom.js` | Helpers, icons, the tesseract drawing |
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
node web-tests/shared-library.test.js    # switches, shared libraries, reading logic (Playwright)
node web-tests/profile-feed.test.js      # profile and Public library (Playwright)
node web-tests/people.test.js            # the People screens (Playwright)
node web-tests/endorse.test.js           # the coauthor approval page (Playwright)
```

The UI tests replace the Java layer with `web-tests/mock-bridge.js`, which implements the same contract.
`tools/ascii_js.py` keeps the JavaScript sources pure ASCII (special characters are written as `\uXXXX`).

### The signing key

`app/tesseract.keystore` is in the repository with its password in `app/build.gradle`, so anyone who can read this
public repository could sign an APK that a phone would accept as an update. The *Build APK* workflow therefore signs
with a private key when the repository has these Actions secrets, and warns when it falls back to the public one:

| Secret | Value |
|---|---|
| `TESSERACT_KEYSTORE_BASE64` | a keystore, base64 (`keytool -genkeypair -keystore tesseract.keystore -alias tesseract -keyalg RSA -keysize 4096 -validity 20000`, then `base64 -w0 tesseract.keystore`) |
| `TESSERACT_KEYSTORE_PASSWORD` | its password |
| `TESSERACT_KEY_ALIAS` | optional, default `tesseract` |
| `TESSERACT_KEY_PASSWORD` | optional, default the keystore password |

Android only installs an update signed with the same key as the installed app, so the first build with the new key
needs the app uninstalled once: back up the library (or sign in, for the copy on your account) first. After that,
delete `app/tesseract.keystore` from the repository.

## Credits

Text is set in [STIX Two](https://github.com/stipub/stixfonts) (SIL Open Font License, see
`app/src/main/assets/www/fonts/STIX-Two-OFL.txt`).
