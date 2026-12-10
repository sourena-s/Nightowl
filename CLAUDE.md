# Tesseract: notes for Claude Code

Tesseract is a reference manager: an Android WebView app (`app/`), the same app as a web page (`docs/app`, built from
the app's files) and an optional network on Supabase (`supabase/`). The README describes features, setup and the
server to-do list. Owner: Sourena Soheili-Nezhad (GitHub `sourena-s`).

## First job in this session: deploy the server

The server is behind the app. *Deploy the network* (`.github/workflows/network.yml`) has never deployed: the
repository lacks `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` (secrets) and `SUPABASE_PROJECT_REF` (variable), so
it skips every step and still shows success. Every migration after `20261206160000_share_note.sql` and this week's
changes to the `nightowl` function are missing on the server. In the app this shows as switches that do not keep
their setting (*Not saved*), shared libraries that do not open, and so on.

On this computer:

1. `supabase --version` (install the Supabase CLI if missing), `supabase login`, then
   `supabase link --project-ref <reference>` (ask the owner for the reference and the database password if the
   project is not linked yet).
2. `supabase migration list` and compare with `supabase/migrations`. Then `supabase db push --include-all`.
   Before pushing, read each pending migration. They redefine functions (`set_profile`, `person_row` and others) and
   must run in order. If one fails, stop and report it; do not edit a migration that is already on the server.
3. `supabase functions deploy nightowl` and `supabase functions deploy endorse --no-verify-jwt`. The function is
   named `nightowl` (see `supabase/config.toml`; the app calls `functions/v1/nightowl`), not `tesseract`.
4. Do not change the secret `KEYS_SECRET`: kept AI keys would stop opening.
5. Check the deploy: `supabase migration list` shows every migration as applied. Then tick the items in the README's
   *To do on the server* and push that change.
6. Optionally, ask the owner whether to add the three deploy settings to the repository so future pushes deploy on
   their own (`gh secret set`, `gh variable set`). Never print or commit their values.

## Working rules (the owner's standing instructions)

- Commit and push without asking, unless there is a real question for the owner first.
- For app changes: branch, test, push, open a PR, merge it, wait for the *Build APK* run, then give the release link
  (`https://github.com/sourena-s/Tesseract/releases/latest`).
- Keep names from before the rename: package `io.github.sourena_s.nightowl`, function `nightowl`, variables
  `NIGHTOWL_SUPABASE_*`, browser storage names, `eagle-library.json`. Changing them breaks updates and data.
- Keywords and Concepts start with a capital letter. Text in the app is short and plain.

## Code map

- `app/src/main/assets/www/js`: all UI and logic (`views.js` screens, `people.js` network and profile, `dom.js`
  helpers and the tesseract drawing, `store.js` SQL, `cloud.js` server calls). JavaScript must be pure ASCII: run
  `python3 tools/ascii_js.py` (special characters as `\uXXXX`).
- After changing app files, run `python3 tools/build_web.py` to rebuild `docs/app` (the tests check it).
- `supabase/migrations`: one new migration per server change; a changed SQL function is redefined in full there.
- `supabase/functions/nightowl`, `_shared/core.mjs`: the server function.
- `web-tests/mock-bridge.js`: stands in for the Java layer and the server in browser tests. Keep it in step with
  server changes.

## Tests

```
npm test                                          # check its exit code, not only its output
node supabase/tests/functions.test.mjs
sh supabase/tests/run.sh                          # needs a local Postgres (PGHOST, PGPORT, PGUSER)
node web-tests/shared-library.test.js             # Playwright; also profile-feed, speed-safety, web-safety, developer-invite
```

The older browser tests (`ui`, `people`, `ribbon`, `tags` and others) already fail on main; see the README's *Later*.
