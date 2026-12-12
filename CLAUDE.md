# Tesseract: notes for Claude Code

Tesseract is a reference manager: an Android WebView app (`app/`), the same app as a web page (`docs/app`, built from
the app's files) and an optional network on Supabase (`supabase/`). The README describes features, setup and the
server to-do list. Owner: Sourena Soheili-Nezhad (GitHub `sourena-s`).

## Deploying the server

Deployed by hand on 11 December 2026 (every migration through `20261211300000`, functions `tesseract`, `nightowl` and `endorse`).
*Deploy the network* (`.github/workflows/network.yml`) still skips every step and shows success: the repository lacks
`SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` (secrets) and `SUPABASE_PROJECT_REF` (variable). Until the owner adds
them, deploy by hand (this computer is signed in and linked to the project):

1. `supabase migration list --remote` and compare with `supabase/migrations`. Without `--remote` (or `--linked`) the
   CLI looks at the local stack, not the server.
2. Read each pending migration, then `supabase db push --remote --include-all`. They redefine functions
   (`set_profile`, `person_row` and others) and must run in order. If one fails, stop and report it; do not edit a
   migration that is already on the server.
3. `supabase functions deploy tesseract --remote`, `supabase functions deploy nightowl --remote` (the same function,
   for older apps) and `supabase functions deploy endorse --no-verify-jwt --remote`. The CLI asks the owner before
   deploying to production.
4. Do not change the secret `KEYS_SECRET`: kept AI keys would stop opening.
5. Tick the items in the README's *To do on the server*.

## Working rules (the owner's standing instructions)

- Commit and push without asking, unless there is a real question for the owner first.
- For app changes: branch, test, push, open a PR, merge it, wait for the *Build APK* run, then give the release link
  (`https://github.com/sourena-s/Tesseract/releases/latest`).
- The old names (Eagle, Nightowl) were renamed to Tesseract on 10 December 2026: package
  `io.github.sourena_s.tesseract`, function `tesseract`, variables `TESSERACT_SUPABASE_*`, `tesseract.db`, browser
  storage `tesseract`. What remains of the old names is there on purpose: the `nightowl` function (an alias for older
  apps), the fallbacks that read `NIGHTOWL_SUPABASE_*`, `nightowl.db`, `own_uri_eagle` and the old browser storage, the
  old library files and folders (`eagle-library.json`, `Download/Nightowl`, ...) that are still read, migrations
  already on the server, and the alias and passwords inside `app/tesseract.keystore`. Do not remove those fallbacks.
- Keywords and Concepts start with a capital letter. Text in the app is short and plain.

## Code map

- `app/src/main/assets/www/js`: all UI and logic (`views.js` screens, built from `app/src/main/views`, `people.js` network and profile, `dom.js`
  helpers and the tesseract drawing, `store.js` SQL, `cloud.js` server calls). JavaScript must be pure ASCII: run
  `python3 tools/ascii_js.py` (special characters as `\uXXXX`).
- The screens' code is kept in parts in `app/src/main/views/*.js` (navigation, shared, search, adding, reference,
  tools and reading network, AI, paper boxes, Public library, dates and colours, Personal library, organise, theme
  and events, keeping, browser), joined in name order into `www/js/views.js` by `python3 tools/build_views.py`. Edit
  the parts, never `views.js` itself (the tests check it).
- After changing app files, run `python3 tools/build_web.py` to rebuild `docs/app` (the tests check it).
- Font sizes: only the scale in `app.css` (`var(--fs-xs)` 12px ... `var(--fs-xxl)` 24px; `--fs-input` 16px for fields).
- `supabase/migrations`: one new migration per server change; a changed SQL function is redefined in full there.
- `supabase/functions/tesseract` (and its alias `nightowl`), `_shared/core.mjs`: the server function.
- `web-tests/mock-bridge.js`: stands in for the Java layer and the server in browser tests. Keep it in step with
  server changes.

## Tests

```
npm test                                          # check its exit code, not only its output
node supabase/tests/functions.test.mjs
sh supabase/tests/run.sh                          # needs a local Postgres (PGHOST, PGPORT, PGUSER)
node web-tests/shared-library.test.js             # Playwright; also follow-requests, people-tab, chip-boxes, chip-windows, journal-filter, organise-parallel, organise-actions, ai-test, logic-all, swipe-panel, profile-feed, feed-states, reading-network, deep-scan, speed-safety, web-safety, developer-invite, devices, account-sync, account-switch, account-emails, export-profile, tour, feed-relogic, review-fixes, quiet-ai, share-search, aliases, keywords-file
```

The older browser tests (`ui`, `people`, `ribbon`, `tags` and others) already fail on main; see the README's *Later*.
