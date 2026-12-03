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
- **Public library** (same bookcase): a shelf for each author you follow on the network with the papers they shared, and a shelf for each author or search you read with their new papers. New ones carry an amber dot.
- Tabs, in order: Private library, Public library, Paper search, Author search.
- **Authors**: search published authors (OpenAlex), optionally only those with papers on given topics. **Read** an author privately: their new papers (all, or only as senior or corresponding author) come to *New*, and nobody is told. On the optional network, verified researchers can also **follow** each other: they are told, followers get the papers someone shares (one tap, no text) under *New*, and people who follow each other can exchange short private messages (500 characters) once both switch messages on (off when joining). Profiles show the verified email domain, ORCID, Google Scholar and a cropped photo (or an owl with a quill).
- **Tags, notes, stars** and sorting.
- **Tag suggestions** (optional): the AI proposes up to 20 tags per reference, offering the tags you already use first; you switch on the ones to keep. Only that reference's title, journal, year, keywords and abstract (or the PDF's first pages) and your tag list are sent; never notes. Keys are stored outside the database and never backed up.
- **Export** the library as BibTeX or RIS. **Back up** everything, PDFs included, to one zip file and restore it
  on another phone.

Everything stays on the phone. The internet permission is used only for the DOI / PubMed lookups you ask for.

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
