package io.github.sourena_s.tesseract;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * New papers from followed authors and searches. The page stores each follow with its Europe PMC and arXiv
 * queries; this class runs them (from the page or from the daily background job) and files new results in
 * the feed table. Raw results are stored as they came; the page turns them into references.
 */
final class Feed {

    static final String SCHEMA_FOLLOWS = "CREATE TABLE IF NOT EXISTS follows (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL DEFAULT '', "
            + "label TEXT NOT NULL DEFAULT '', q_epmc TEXT NOT NULL DEFAULT '', q_arxiv TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL DEFAULT 0, "
            + "checked INTEGER NOT NULL DEFAULT 0, q_openalex TEXT NOT NULL DEFAULT '', keywords TEXT NOT NULL DEFAULT '')";
    static final String SCHEMA_FEED = "CREATE TABLE IF NOT EXISTS feed (follow_id INTEGER NOT NULL, key TEXT NOT NULL, kind TEXT NOT NULL DEFAULT '', "
            + "raw TEXT NOT NULL DEFAULT '', pubdate TEXT NOT NULL DEFAULT '', found INTEGER NOT NULL DEFAULT 0, state INTEGER NOT NULL DEFAULT 0, "
            + "PRIMARY KEY (follow_id, key))";
    /** Papers removed from the Public library: they stay removed whoever brings them (as store.js). */
    static final String SCHEMA_DISMISSED = "CREATE TABLE IF NOT EXISTS dismissed (key TEXT PRIMARY KEY, at INTEGER NOT NULL DEFAULT 0)";

    /** state: 0 new, 1 seen, 2 removed by you, 3 older than the follow (kept only so it never shows as new), 4 in the
     *  Personal library (shown, marked), 5 not wanted by that follow's keywords (judged again when keywords change) */
    /** A follow is asked again after six hours; the refresh button asks every one at once. */
    private static final long MIN_GAP = 6L * 3600 * 1000;
    private static final long BASELINE = 30L * 24 * 3600 * 1000;
    private static final String CHANNEL = "feed";
    private static final Pattern ARXIV_ID = Pattern.compile("<id>\\s*https?://arxiv\\.org/abs/([^<\\s]+?)(?:v\\d+)?\\s*</id>");
    private static final Pattern ARXIV_DATE = Pattern.compile("<published>\\s*(\\d{4}-\\d{2}-\\d{2})");
    private static final Pattern ARXIV_TITLE = Pattern.compile("<title>([\\s\\S]*?)</title>");

    /** Set when OpenAlex refused a request because the day's allowance is used up (HTTP 429). */
    static volatile boolean quota = false;

    private Feed() { }

    private static void ensure(SQLiteDatabase db) {
        db.execSQL(SCHEMA_FOLLOWS);
        db.execSQL(SCHEMA_FEED);
        // as store.js: papers are read and marked by key and state
        db.execSQL("CREATE INDEX IF NOT EXISTS feed_key ON feed(key, state)");
        db.execSQL("CREATE INDEX IF NOT EXISTS feed_state ON feed(state)");
        db.execSQL(SCHEMA_DISMISSED);
        Cursor c = db.rawQuery("PRAGMA table_info(follows)", null);
        boolean oa = false, kw = false;
        try {
            while (c.moveToNext()) {
                String n = c.getString(1);
                if ("q_openalex".equals(n)) oa = true;
                if ("keywords".equals(n)) kw = true;
            }
        } finally {
            c.close();
        }
        if (!oa) db.execSQL("ALTER TABLE follows ADD COLUMN q_openalex TEXT NOT NULL DEFAULT ''");
        if (!kw) db.execSQL("ALTER TABLE follows ADD COLUMN keywords TEXT NOT NULL DEFAULT ''");
    }

    private static String meta(SQLiteDatabase db, String key) {
        Cursor c = null;
        try {
            c = db.rawQuery("SELECT v FROM meta WHERE k = ?", new String[] { key });
            return c.moveToFirst() ? c.getString(0) : "";
        } catch (Exception e) {
            return "";
        } finally {
            if (c != null) c.close();
        }
    }

    /**
     * What a follow brings: its reading logic (Logic.java), whether it brings every paper, and whether new papers are
     * notified. Journals and authors take their own keyword groups and the groups for all of their kind, each of which
     * can be switched off; an author can instead be read in full ("Read all papers"). A journal is never read in full.
     */
    static final class Plan {
        Logic.Rule rule;
        List<String> lines = new ArrayList<String>();
        boolean all, skip, notify;
        String search = "";
    }

    static final class Settings {
        String journalRaw, authorRaw, readAll, ownOff, globalOff, notifyOff;
        Map<String, List<String>> concepts = new HashMap<String, List<String>>();

        Settings(SQLiteDatabase db) {
            journalRaw = meta(db, "journal_groups");
            authorRaw = meta(db, "author_groups");
            readAll = meta(db, "read_all");
            ownOff = meta(db, "own_off");
            globalOff = meta(db, "global_off");
            notifyOff = meta(db, "notify_off");
            try {
                JSONArray list = new JSONArray(meta(db, "concepts").isEmpty() ? "[]" : meta(db, "concepts"));
                for (int i = 0; i < list.length(); i++) {
                    JSONObject o = list.optJSONObject(i);
                    if (o == null || o.optString("name", "").isEmpty()) continue;
                    JSONArray w = o.optJSONArray("words");
                    List<String> words = new ArrayList<String>();
                    if (w != null) for (int k = 0; k < w.length(); k++) words.add(w.optString(k, ""));
                    concepts.put(o.optString("name", ""), words);
                }
            } catch (Exception e) {
                // no Concepts
            }
            // aliases: other names of a keyword, looked for with it (the main name first)
            try {
                JSONArray fams = new JSONArray(meta(db, "keyword_aliases").isEmpty() ? "[]" : meta(db, "keyword_aliases"));
                List<List<String>> list = new ArrayList<List<String>>();
                for (int i = 0; i < fams.length(); i++) {
                    JSONObject o = fams.optJSONObject(i);
                    if (o == null || o.optString("name", "").trim().isEmpty()) continue;
                    List<String> fam = new ArrayList<String>();
                    fam.add(o.optString("name", "").trim());
                    JSONArray a = o.optJSONArray("aliases");
                    if (a != null) for (int k = 0; k < a.length(); k++) { String x = a.optString(k, "").trim(); if (!x.isEmpty()) fam.add(x); }
                    list.add(fam);
                }
                Logic.setAliases(list);
            } catch (Exception e) {
                Logic.setAliases((List<List<String>>) null);
            }
        }

        private static boolean listed(String list, long id) { return list != null && list.contains("," + id + ","); }

        Plan plan(long id, String query, String own) {
            Plan p = new Plan();
            boolean journal = query.startsWith(JOURNAL), author = query.startsWith(AUTHOR);
            p.notify = !listed(notifyOff, id);
            if (author && listed(readAll, id)) {
                p.all = true;
                p.rule = Logic.compile(p.lines, concepts);
                return p;
            }
            if (!(journal || author) || !listed(ownOff, id)) for (String k : (own == null ? "" : own).split("\n")) if (!k.trim().isEmpty()) p.lines.add(k.trim());
            if ((journal || author) && !listed(globalOff, id)) for (String k : (journal ? journalRaw : authorRaw).split("\n")) if (!k.trim().isEmpty()) p.lines.add(k.trim());
            p.rule = Logic.compile(p.lines, concepts);
            // a journal or author with no keywords brings nothing; a search with none brings everything
            if (p.rule.isEmpty()) { if (journal || author) p.skip = true; else p.all = true; }
            p.search = p.all ? "" : Logic.search(p.lines, concepts);
            return p;
        }
    }

    /** A paper wanted by a follow: notified afterwards when its follow is set to notify (title, journal, keywords). */
    static final List<String[]> notes = new ArrayList<String[]>();
    private static String noteLabel = "";

    private static boolean wanted(Plan p, String text) { return p.all || p.rule.matches(text); }

    private static String[] note(Plan p, String title, String journal, String text) {
        if (!p.notify) return null;
        StringBuilder w = new StringBuilder();
        if (!p.all) for (String k : p.rule.words(text)) { if (w.length() > 0) w.append(", "); w.append(k); }
        return new String[] { noteLabel, title, journal, w.toString() };
    }

    static synchronized int check(Context context, boolean force, String agent) {
        SQLiteDatabase db = Library.get(context).db();
        ensure(db);
        long now = System.currentTimeMillis();
        int added = 0;
        // OpenAlex said "too many" not long ago: not asked again until the hour is over (each start would ask again)
        long waitUntil = 0;
        try { waitUntil = Long.parseLong(meta(db, "openalex_wait_until")); } catch (NumberFormatException e) { waitUntil = 0; }
        quota = now < waitUntil;
        String oaKey = meta(db, "openalex_key");
        Settings set = new Settings(db);
        synchronized (notes) { notes.clear(); }
        Cursor c = db.rawQuery("SELECT f.id, f.q_epmc, f.q_arxiv, f.checked, f.q_openalex, f.keywords, "
                + "(SELECT COUNT(*) FROM feed WHERE follow_id = f.id AND state IN (0, 1)), f.label FROM follows f", null);
        try {
            while (c.moveToNext()) {
                long id = c.getLong(0);
                long checked = c.getLong(3);
                if (!force && now - checked < MIN_GAP) continue;
                // the first time, or nothing to show yet: the newest 100
                boolean first = checked == 0 || c.getLong(6) == 0;
                boolean ok = true;
                Plan plan = set.plan(id, c.getString(4), c.getString(5));
                noteLabel = c.getString(7);
                try {
                    if (!c.getString(4).isEmpty() && !plan.skip && !quota) added += openalex(db, id, c.getString(4), plan, first, checked, now, agent, oaKey, "");
                } catch (Exception e) {
                    if (String.valueOf(e.getMessage()).contains("429")) {
                        quota = true;
                        try { db.execSQL("INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)", new Object[] { "openalex_wait_until", String.valueOf(now + 3600L * 1000) }); }
                        catch (Exception ignored) { /* kept for this run only */ }
                    }
                    ok = false;
                }
                try {
                    if (!c.getString(1).isEmpty() && !plan.skip) added += epmc(db, id, c.getString(1), plan, first, now, agent);
                } catch (Exception e) {
                    ok = false;
                }
                try {
                    if (!c.getString(2).isEmpty() && !plan.skip) added += arxiv(db, id, c.getString(2), plan, first, now, agent);
                } catch (Exception e) {
                    ok = false;
                }
                if (ok || first) {
                    ContentValues v = new ContentValues();
                    v.put("checked", now);
                    db.update("follows", v, "id = ?", new String[] { String.valueOf(id) });
                }
            }
        } finally {
            c.close();
        }
        return added;
    }

    static final String JOURNAL = "filter=primary_location.source.id:";
    static final String AUTHOR = "filter=author.id:";

    /**
     * The next 100 papers back in time for every follow read through OpenAlex, before the oldest one already found.
     * Returns how many papers were added to the Public library.
     */
    static synchronized int more(Context context, String agent) {
        SQLiteDatabase db = Library.get(context).db();
        ensure(db);
        long now = System.currentTimeMillis();
        int added = 0;
        // OpenAlex said "too many" not long ago: not asked again until the hour is over (each start would ask again)
        long waitUntil = 0;
        try { waitUntil = Long.parseLong(meta(db, "openalex_wait_until")); } catch (NumberFormatException e) { waitUntil = 0; }
        quota = now < waitUntil;
        String oaKey = meta(db, "openalex_key");
        Settings set = new Settings(db);
        Cursor c = db.rawQuery("SELECT f.id, f.q_openalex, f.keywords, (SELECT MIN(pubdate) FROM feed WHERE follow_id = f.id AND pubdate <> '') "
                + "FROM follows f WHERE f.q_openalex <> ''", null);
        try {
            while (c.moveToNext()) {
                String oldest = c.isNull(3) ? "" : c.getString(3);
                if (oldest.length() < 10) continue;
                Plan plan = set.plan(c.getLong(0), c.getString(1), c.getString(2));
                if (plan.skip) continue;
                plan.notify = false;
                try {
                    added += openalex(db, c.getLong(0), c.getString(1), plan, true, 0, now, agent, oaKey, oldest.substring(0, 10));
                } catch (Exception e) {
                    // the next scroll tries again
                    if (String.valueOf(e.getMessage()).contains("429")) { quota = true; break; }
                }
            }
        } finally {
            c.close();
        }
        return added;
    }

    static int unseen(Context context) {
        SQLiteDatabase db = Library.get(context).db();
        ensure(db);
        Cursor c = db.rawQuery("SELECT COUNT(DISTINCT key) FROM feed WHERE state = 0", null);
        try {
            return c.moveToFirst() ? c.getInt(0) : 0;
        } finally {
            c.close();
        }
    }

    private static String get(String url, String accept, String agent) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        InputStream in = null;
        try {
            c.setConnectTimeout(15000);
            c.setReadTimeout(30000);
            c.setRequestProperty("User-Agent", agent);
            c.setRequestProperty("Accept", accept);
            if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
            in = c.getInputStream();
            byte[] data = Ingest.readAll(in, 8 * 1024 * 1024);
            if (data == null) throw new Exception("too large");
            return new String(data, StandardCharsets.UTF_8);
        } finally {
            Ingest.close(in);
            c.disconnect();
        }
    }

    private static boolean dismissed(SQLiteDatabase db, String key) {
        Cursor c = db.rawQuery("SELECT 1 FROM dismissed WHERE key = ? LIMIT 1", new String[] { key });
        try { return c.moveToFirst(); } finally { c.close(); }
    }

    private static boolean inLibrary(SQLiteDatabase db, String key) {
        String sql;
        String arg;
        if (key.startsWith("doi:")) {
            sql = "SELECT 1 FROM refs WHERE doi_key = ? LIMIT 1";
            arg = key.substring(4);
        } else if (key.startsWith("pmid:")) {
            sql = "SELECT 1 FROM refs WHERE pmid = ? LIMIT 1";
            arg = key.substring(5);
        } else {
            return false;
        }
        Cursor c = null;
        try {
            c = db.rawQuery(sql, new String[] { arg });
            return c.moveToFirst();
        } catch (Exception e) {
            return false;
        } finally {
            if (c != null) c.close();
        }
    }

    private static boolean old(String date, long now) {
        try {
            String d = date.length() >= 10 ? date.substring(0, 10) : (date.length() == 4 ? date + "-01-01" : "");
            if (d.isEmpty()) return true;
            Date when = new SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).parse(d);
            return when == null || now - when.getTime() > BASELINE;
        } catch (Exception e) {
            return true;
        }
    }

    private static int store(SQLiteDatabase db, long follow, String key, String kind, String raw, String date, boolean first, long now, boolean wanted,
                             String[] note) {
        int n = store(db, follow, key, kind, raw, date, first, now, wanted, false);
        if (n > 0 && note != null && !first) synchronized (notes) { notes.add(note); }
        return n;
    }

    /** first: older papers come in as already seen (shown, not counted as new). countShown: count every paper shown. */
    private static int store(SQLiteDatabase db, long follow, String key, String kind, String raw, String date, boolean first, long now, boolean wanted,
                             boolean countShown) {
        int state;
        if (!wanted) state = 5;
        else if (dismissed(db, key)) state = 2;
        else if (inLibrary(db, key)) state = 4;
        else if (first && old(date, now)) state = 1;
        else state = 0;
        ContentValues v = new ContentValues();
        v.put("follow_id", follow);
        v.put("key", key);
        v.put("kind", kind);
        v.put("raw", raw);
        v.put("pubdate", date);
        v.put("found", now);
        v.put("state", state);
        long row = db.insertWithOnConflict("feed", null, v, SQLiteDatabase.CONFLICT_IGNORE);
        if (row == -1) return 0;
        return countShown ? (state != 2 && state != 5 ? 1 : 0) : (state == 0 ? 1 : 0);
    }

    private static int epmc(SQLiteDatabase db, long follow, String query, Plan plan, boolean first, long now, String agent) throws Exception {
        String url = "https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=core&pageSize=25&sort="
                + URLEncoder.encode("P_PDATE_D desc", "UTF-8") + "&query=" + URLEncoder.encode(query, "UTF-8");
        JSONArray list = new JSONObject(get(url, "application/json", agent)).getJSONObject("resultList").getJSONArray("result");
        int added = 0;
        for (int i = 0; i < list.length(); i++) {
            JSONObject o = list.getJSONObject(i);
            if (reviewPiece(o.optString("title", ""), "", o.optString("doi", ""))) continue;   // a review, not a paper
            String doi = o.optString("doi", "").toLowerCase(Locale.ROOT);
            String pmid = o.optString("pmid", "");
            String key = !doi.isEmpty() ? "doi:" + doi : !pmid.isEmpty() ? "pmid:" + pmid : "id:" + o.optString("source", "") + o.optString("id", "");
            String date = o.optString("firstPublicationDate", o.optString("pubYear", ""));
            String text = o.optString("title", "") + " " + o.optString("abstractText", "");
            boolean want = wanted(plan, text);
            added += store(db, follow, key, "epmc", o.toString(), date, first, now, want,
                    want ? note(plan, o.optString("title", ""), o.optJSONObject("journalInfo") != null && o.optJSONObject("journalInfo").optJSONObject("journal") != null
                            ? o.optJSONObject("journalInfo").optJSONObject("journal").optString("title", "") : "", text) : null);
        }
        return added;
    }

    private static int arxiv(SQLiteDatabase db, long follow, String query, Plan plan, boolean first, long now, String agent) throws Exception {
        String xml = get("https://export.arxiv.org/api/query?max_results=25&sortBy=submittedDate&sortOrder=descending&search_query=" + query,
                "application/atom+xml", agent);
        int added = 0, pos = 0;
        while (true) {
            int s = xml.indexOf("<entry>", pos);
            if (s < 0) break;
            int e = xml.indexOf("</entry>", s);
            if (e < 0) break;
            String entry = xml.substring(s, e + 8);
            pos = e + 8;
            Matcher id = ARXIV_ID.matcher(entry);
            if (!id.find()) continue;
            Matcher d = ARXIV_DATE.matcher(entry);
            String key = "doi:10.48550/arxiv." + id.group(1).toLowerCase(Locale.ROOT);
            String text = entry.replaceAll("<[^>]+>", " ");
            boolean want = wanted(plan, text);
            Matcher t = ARXIV_TITLE.matcher(entry);
            added += store(db, follow, key, "arxiv", entry, d.find() ? d.group(1) : "", first, now, want,
                    want ? note(plan, t.find() ? t.group(1).replaceAll("\\s+", " ").trim() : "", "arXiv", text) : null);
        }
        return added;
    }

    static final String OA_FIELDS = "id,doi,display_name,publication_year,publication_date,type,authorships,primary_location,biblio,ids,"
            + "abstract_inverted_index,best_oa_location,open_access,is_retracted";

    /**
     * query is "filter=author.id:A123" (a person) or "search=words" (a search), as stored by the page. A person's query
     * ending in ";senior" keeps only papers where they are the last or a corresponding author.
     */
    private static int openalex(SQLiteDatabase db, long follow, String query, Plan plan, boolean first, long checked, long now,
                                String agent, String key, String before) throws Exception {
        boolean senior = query.endsWith(";senior");
        if (senior) query = query.substring(0, query.length() - ";senior".length());
        String author = query.startsWith("filter=author.id:") ? query.substring("filter=author.id:".length()) : "";
        // the first time: the newest 100; later: everything since the last check; scrolling back: 100 before the oldest
        String filter;
        if (!before.isEmpty()) filter = "to_publication_date:" + before;
        else if (first) filter = "";
        else filter = "from_publication_date:" + new SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).format(new Date(checked - 7L * 24 * 3600 * 1000));
        String rest = "";
        if (query.startsWith("filter=")) filter = query.substring(7) + (filter.isEmpty() ? "" : "," + filter);
        else rest = "&" + query;
        // keyword groups go to OpenAlex as a search, so the 100 that come back are the ones that match
        String search = rest.startsWith("&search=") ? "" : plan.search;
        String url = "https://api.openalex.org/works?per-page=100&sort=publication_date:desc&select=" + OA_FIELDS
                + (filter.isEmpty() ? "" : "&filter=" + filter) + rest
                + (search.isEmpty() ? "" : "&search=" + URLEncoder.encode(search, "UTF-8"))
                + (key.isEmpty() ? "" : "&api_key=" + URLEncoder.encode(key, "UTF-8"));
        // your email (as set for Unpaywall): OpenAlex's polite pool, faster and more reliable
        String mail = meta(db, "unpaywall_email");
        if (mail.matches("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")) url += "&mailto=" + URLEncoder.encode(mail, "UTF-8");
        JSONArray list = new JSONObject(get(url, "application/json", agent)).getJSONArray("results");
        int added = 0;
        // all 100 in one transaction: one write to storage instead of one per paper
        db.beginTransaction();
        try {
        for (int i = 0; i < list.length(); i++) {
            JSONObject o = list.getJSONObject(i);
            // a review or an author response published with its own DOI is not a paper: it never comes
            if (reviewPiece(o.optString("display_name", ""), o.optString("type", ""), o.optString("doi", ""))) continue;
            String doi = o.optString("doi", "").replaceFirst("^https?://(dx\\.)?doi\\.org/", "").toLowerCase(Locale.ROOT);
            String id = o.optString("id", "").replaceFirst("^.*/", "");
            String k = (doi.isEmpty() || "null".equals(doi)) ? "oa:" + id : "doi:" + doi;
            // the abstract in its own word order, so keywords of several words are found in it too
            String text = o.optString("display_name", "") + " " + abstractText(o.optJSONObject("abstract_inverted_index"));
            boolean want = wanted(plan, text) && (!senior || leadAuthor(o.optJSONArray("authorships"), author));
            JSONObject src = o.optJSONObject("primary_location") == null ? null : o.optJSONObject("primary_location").optJSONObject("source");
            String[] n = want && before.isEmpty() ? note(plan, o.optString("display_name", ""), src == null ? "" : src.optString("display_name", ""), text) : null;
            int one = store(db, follow, k, "openalex", compact(o, text.substring(o.optString("display_name", "").length()).trim()), o.optString("publication_date", ""), first, now, want, !before.isEmpty());
            if (one > 0 && n != null && !first) synchronized (notes) { notes.add(n); }
            added += one;
        }
        db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
        return added;
    }

    /**
     * The parts of an OpenAlex work the app shows (as js/online.js oaToRef reads them), with the abstract as plain text:
     * a fraction of the full answer, which carried every author's institutions and the abstract as a word index.
     */
    static String compact(JSONObject o, String abstractText) {
        try {
            JSONObject w = new JSONObject();
            String[] keep = { "id", "doi", "display_name", "publication_year", "publication_date", "type", "biblio", "is_retracted" };
            for (String k : keep) if (o.has(k)) w.put(k, o.get(k));
            JSONArray as = o.optJSONArray("authorships"), out = new JSONArray();
            if (as != null) for (int i = 0; i < as.length(); i++) {
                JSONObject a = as.optJSONObject(i);
                JSONObject au = a == null ? null : a.optJSONObject("author");
                if (au == null) continue;
                out.put(new JSONObject().put("author", new JSONObject().put("id", au.optString("id", "")).put("display_name", au.optString("display_name", "")))
                    .put("author_position", a.optString("author_position", "")).put("is_corresponding", a.optBoolean("is_corresponding", false)));
            }
            w.put("authorships", out);
            JSONObject pl = o.optJSONObject("primary_location");
            JSONObject src = pl == null ? null : pl.optJSONObject("source");
            if (src != null) w.put("primary_location", new JSONObject().put("source", new JSONObject().put("id", src.optString("id", "")).put("display_name", src.optString("display_name", ""))));
            JSONObject ids = o.optJSONObject("ids");
            if (ids != null) w.put("ids", new JSONObject().put("pmid", ids.optString("pmid", "")).put("pmcid", ids.optString("pmcid", "")));
            JSONObject best = o.optJSONObject("best_oa_location");
            if (best != null && !best.isNull("pdf_url")) w.put("best_oa_location", new JSONObject().put("pdf_url", best.optString("pdf_url", "")));
            JSONObject oa = o.optJSONObject("open_access");
            if (oa != null) w.put("open_access", new JSONObject().put("is_oa", oa.optBoolean("is_oa", false)));
            if (abstractText != null && !abstractText.isEmpty()) w.put("abstract", abstractText);
            return w.toString();
        } catch (JSONException e) {
            return o.toString();
        }
    }

    /** An OpenAlex abstract (an index of word positions) back to its text, in order. */
    // as js/logic.js reviewPiece: peer reviews, author responses, decision letters, assessments (eLife's .sa1, .sa2...)
    private static final java.util.regex.Pattern REVIEW_TITLE = java.util.regex.Pattern.compile(
        "^\\s*(author response|authors?'? response|response to (the )?reviewers?|reviewer #?\\s*\\d|review #?\\s*\\d|referee report|peer review( report)?|review report|decision letter|editor'?s? evaluation|elife('?s)? assessment|joint public review|public review|recommendations for the authors|consolidated (peer )?reviews?)\\b",
        java.util.regex.Pattern.CASE_INSENSITIVE);
    static boolean reviewPiece(String title, String type, String doi) {
        if ("peer-review".equals(type) || "paratext".equals(type)) return true;
        String d = doi == null ? "" : doi.replaceFirst("(?i)^https?://(dx\\.)?doi\\.org/", "");
        if (d.matches("(?i)^10\\.7554/elife\\.\\d+(\\.\\d+)?\\.sa\\d+$")) return true;
        return title != null && REVIEW_TITLE.matcher(title).find();
    }

    static String abstractText(JSONObject inv) {
        if (inv == null) return "";
        java.util.TreeMap<Integer, String> at = new java.util.TreeMap<Integer, String>();
        java.util.Iterator<String> words = inv.keys();
        while (words.hasNext()) {
            String w = words.next();
            JSONArray pos = inv.optJSONArray(w);
            if (pos != null) for (int i = 0; i < pos.length(); i++) at.put(pos.optInt(i), w);
        }
        StringBuilder b = new StringBuilder();
        for (String w : at.values()) { if (b.length() > 0) b.append(' '); b.append(w); }
        return b.toString();
    }

    /**
     * True when this author (an OpenAlex id such as A123) is the first or the last author, or marked corresponding, on
     * the paper (a follow ending in ";senior": "First, last or corresponding author").
     */
    static boolean leadAuthor(JSONArray authorships, String author) {
        if (authorships == null || author.isEmpty()) return false;
        for (int i = 0; i < authorships.length(); i++) {
            JSONObject a = authorships.optJSONObject(i);
            if (a == null) continue;
            JSONObject who = a.optJSONObject("author");
            String id = who == null ? "" : who.optString("id", "").replaceFirst("^.*/", "");
            if (!author.equalsIgnoreCase(id)) continue;
            String pos = a.optString("author_position", "");
            if ("first".equals(pos) || "last".equals(pos) || a.optBoolean("is_corresponding", false)) return true;
        }
        return false;
    }

    // ------------------------------------------------------------------ notification

    static void notifyNew(Context context, int count) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null || count <= 0) return;
        if (Build.VERSION.SDK_INT >= 24 && !nm.areNotificationsEnabled()) return;
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, "New papers", NotificationManager.IMPORTANCE_DEFAULT));
        }
        Intent open = new Intent(context, MainActivity.class).putExtra(MainActivity.EXTRA_OPEN, "feed").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getActivity(context, 1, open, flags);
        String text = count == 1 ? "1 new paper from what you follow" : count + " new papers from what you follow";
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(context, CHANNEL) : legacyBuilder(context);
        b.setSmallIcon(R.drawable.ic_launcher_monochrome).setContentTitle("Tesseract").setContentText(text).setContentIntent(pi).setAutoCancel(true)
                .setNumber(count);
        nm.notify(1, b.build());
    }

    /**
     * The papers found by the last check whose follow is set to notify: one notification each (Paper published
     * "title" in journal, keywords a, b), or one for a follow that brought more than three.
     */
    static void notifyPapers(Context context) {
        List<String[]> list;
        synchronized (notes) { list = new ArrayList<String[]>(notes); notes.clear(); }
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null || list.isEmpty()) return;
        if (Build.VERSION.SDK_INT >= 24 && !nm.areNotificationsEnabled()) return;
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, "New papers", NotificationManager.IMPORTANCE_DEFAULT));
        }
        Intent open = new Intent(context, MainActivity.class).putExtra(MainActivity.EXTRA_OPEN, "feed").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getActivity(context, 1, open, flags);
        Map<String, List<String[]>> byFollow = new java.util.LinkedHashMap<String, List<String[]>>();
        for (String[] n : list) {
            List<String[]> l = byFollow.get(n[0]);
            if (l == null) { l = new ArrayList<String[]>(); byFollow.put(n[0], l); }
            l.add(n);
        }
        for (Map.Entry<String, List<String[]>> e : byFollow.entrySet()) {
            List<String[]> papers = e.getValue();
            if (papers.size() > 3) {
                Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(context, CHANNEL) : legacyBuilder(context);
                Notification.InboxStyle box = new Notification.InboxStyle();
                for (int i = 0; i < Math.min(6, papers.size()); i++) box.addLine("\u201c" + papers.get(i)[1] + "\u201d");
                b.setSmallIcon(R.drawable.ic_launcher_monochrome).setContentTitle(papers.size() + " new papers: " + e.getKey())
                        .setContentText("\u201c" + papers.get(0)[1] + "\u201d and more").setStyle(box).setContentIntent(pi).setAutoCancel(true);
                nm.notify(("follow:" + e.getKey()).hashCode(), b.build());
                continue;
            }
            for (String[] n : papers) {
                String text = "Paper published \u201c" + n[1] + "\u201d" + (n[2].isEmpty() ? "" : " in " + n[2]) + (n[3].isEmpty() ? "" : ", keywords " + n[3]);
                Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(context, CHANNEL) : legacyBuilder(context);
                b.setSmallIcon(R.drawable.ic_launcher_monochrome).setContentTitle(e.getKey()).setContentText(text)
                        .setStyle(new Notification.BigTextStyle().bigText(text)).setContentIntent(pi).setAutoCancel(true);
                nm.notify(("paper:" + n[1]).hashCode(), b.build());
            }
        }
    }

    @SuppressWarnings("deprecation")
    private static Notification.Builder legacyBuilder(Context context) {
        return new Notification.Builder(context);
    }
}
