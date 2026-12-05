package io.github.sourena_s.nightowl;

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
import org.json.JSONObject;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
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

    /** state: 0 new, 1 seen, 2 added or dismissed, 3 older than the follow (kept only so it never shows as new) */
    private static final long MIN_GAP = 20L * 3600 * 1000;
    private static final long BASELINE = 30L * 24 * 3600 * 1000;
    private static final String CHANNEL = "feed";
    private static final Pattern ARXIV_ID = Pattern.compile("<id>\\s*https?://arxiv\\.org/abs/([^<\\s]+?)(?:v\\d+)?\\s*</id>");
    private static final Pattern ARXIV_DATE = Pattern.compile("<published>\\s*(\\d{4}-\\d{2}-\\d{2})");

    /** Set when OpenAlex refused a request because the day's allowance is used up (HTTP 429). */
    static volatile boolean quota = false;

    private Feed() { }

    private static void ensure(SQLiteDatabase db) {
        db.execSQL(SCHEMA_FOLLOWS);
        db.execSQL(SCHEMA_FEED);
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
     * Lower case, accents removed, possessives and apostrophes dropped ("Alzheimer\u2019s" and "Alzheimer's" both become
     * "alzheimer"), so keywords match however a title spells them.
     */
    static String fold(String s) {
        String n = java.text.Normalizer.normalize(s == null ? "" : s, java.text.Normalizer.Form.NFKD).replaceAll("\\p{M}+", "");
        n = n.toLowerCase(Locale.ROOT).replaceAll("[\u2018\u2019\u02bc`\u00b4]", "'");
        return n.replaceAll("'s\\b", "").replace("'", "").replaceAll("\\s+", " ");
    }

    /** The keyword groups as an OpenAlex search: ("a" AND "b") OR ("c"), so the server sends matching papers only. */
    static String searchOf(String[] groups) {
        StringBuilder q = new StringBuilder();
        for (String g : groups) {
            StringBuilder one = new StringBuilder();
            for (String part : g.split(",")) {
                String w = part.trim().replace("\"", "");
                if (w.isEmpty()) continue;
                if (one.length() > 0) one.append(" AND ");
                one.append('"').append(w).append('"');
            }
            if (one.length() == 0) continue;
            if (q.length() > 0) q.append(" OR ");
            q.append('(').append(one).append(')');
        }
        return q.toString();
    }

    /**
     * True when there are no keywords, or the text matches one of them. Each keyword line is a group: words separated
     * by commas must all appear ("alzheimer's, dna"); a line of one word is that word alone.
     */
    static boolean matches(String text, String[] keywords) {
        if (keywords.length == 0) return true;
        String t = fold(text);
        for (String k : keywords) {
            if (k.isEmpty()) continue;
            boolean all = true, any = false;
            for (String part : k.split(",")) {
                String w = part.trim();
                if (w.isEmpty()) continue;
                any = true;
                if (!t.contains(w)) { all = false; break; }
            }
            if (any && all) return true;
        }
        return false;
    }

    static final String JOURNAL = "filter=primary_location.source.id:";

    private static String[] keywords(String stored) {
        java.util.ArrayList<String> out = new java.util.ArrayList<String>();
        for (String k : (stored == null ? "" : stored).split("\n")) {
            String f = fold(k).trim();
            if (!f.isEmpty()) out.add(f);
        }
        return out.toArray(new String[0]);
    }

    static synchronized int check(Context context, boolean force, String agent) {
        SQLiteDatabase db = Library.get(context).db();
        ensure(db);
        long now = System.currentTimeMillis();
        int added = 0;
        quota = false;
        String oaKey = meta(db, "openalex_key");
        // the groups for all journals and for all authors; those ticked "Read all papers" take every paper instead
        String journalRaw = meta(db, "journal_groups");
        String authorRaw = meta(db, "author_groups");
        String readAll = meta(db, "read_all");
        // papers an earlier version kept hidden as too old are shown now (as already seen)
        db.execSQL("UPDATE feed SET state = 1 WHERE state = 3");
        Cursor c = db.rawQuery("SELECT f.id, f.q_epmc, f.q_arxiv, f.checked, f.q_openalex, f.keywords, "
                + "(SELECT COUNT(*) FROM feed WHERE follow_id = f.id AND state IN (0, 1)) FROM follows f", null);
        try {
            while (c.moveToNext()) {
                long id = c.getLong(0);
                long checked = c.getLong(3);
                if (!force && now - checked < MIN_GAP) continue;
                // the first time, or nothing to show yet: the newest 100
                boolean first = checked == 0 || c.getLong(6) == 0;
                boolean ok = true;
                boolean all = readAll.contains("," + id + ",");
                String globalRaw = globalFor(c.getString(4), journalRaw, authorRaw);
                String[] kw = groupsOf(c.getString(5), c.getString(4), keywords(globalRaw), all);
                // a journal or author not read in full, with no keyword groups at all: nothing to bring
                boolean skip = scoped(c.getString(4)) && !all && kw.length == 0;
                try {
                    if (!c.getString(4).isEmpty() && !skip && !quota) added += openalex(db, id, c.getString(4), kw, raw(c.getString(5), c.getString(4), globalRaw, all), first, checked, now, agent, oaKey, "");
                } catch (Exception e) {
                    if (String.valueOf(e.getMessage()).contains("429")) quota = true;
                    ok = false;
                }
                try {
                    if (!c.getString(1).isEmpty()) added += epmc(db, id, c.getString(1), kw, first, now, agent);
                } catch (Exception e) {
                    ok = false;
                }
                try {
                    if (!c.getString(2).isEmpty()) added += arxiv(db, id, c.getString(2), kw, first, now, agent);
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

    /** A follow's keyword groups, folded, with the groups for all journals when it is a journal. */
    static final String AUTHOR = "filter=author.id:";

    /** Journals and authors take keyword groups (their own and the groups for all of their kind), or Read all papers. */
    private static boolean scoped(String query) {
        return query.startsWith(JOURNAL) || query.startsWith(AUTHOR);
    }

    private static String globalFor(String query, String journalRaw, String authorRaw) {
        return query.startsWith(JOURNAL) ? journalRaw : query.startsWith(AUTHOR) ? authorRaw : "";
    }

    private static String[] groupsOf(String own, String query, String[] global, boolean all) {
        if (all && scoped(query)) return new String[0];
        String[] kw = keywords(own);
        if (global.length == 0 || !scoped(query)) return kw;
        String[] both = new String[kw.length + global.length];
        System.arraycopy(kw, 0, both, 0, kw.length);
        System.arraycopy(global, 0, both, kw.length, global.length);
        return both;
    }

    /** The same groups as typed, for the search sent to OpenAlex. */
    private static String[] raw(String own, String query, String globalRaw, boolean all) {
        java.util.ArrayList<String> out = new java.util.ArrayList<String>();
        if (all && scoped(query)) return new String[0];
        String lines = (own == null ? "" : own) + (scoped(query) && !globalRaw.isEmpty() ? "\n" + globalRaw : "");
        for (String k : lines.split("\n")) {
            String t = k.trim().toLowerCase(Locale.ROOT).replaceAll("[\u2018\u2019\u02bc`\u00b4]", "'");
            if (!t.isEmpty()) out.add(t);
        }
        return out.toArray(new String[0]);
    }

    /**
     * The next 100 papers back in time for every follow read through OpenAlex, before the oldest one already found.
     * Returns how many papers were added to the Public library.
     */
    static synchronized int more(Context context, String agent) {
        SQLiteDatabase db = Library.get(context).db();
        ensure(db);
        long now = System.currentTimeMillis();
        int added = 0;
        quota = false;
        String oaKey = meta(db, "openalex_key");
        // the groups for all journals and for all authors; those ticked "Read all papers" take every paper instead
        String journalRaw = meta(db, "journal_groups");
        String authorRaw = meta(db, "author_groups");
        String readAll = meta(db, "read_all");
        Cursor c = db.rawQuery("SELECT f.id, f.q_openalex, f.keywords, (SELECT MIN(pubdate) FROM feed WHERE follow_id = f.id AND pubdate <> '') "
                + "FROM follows f WHERE f.q_openalex <> ''", null);
        try {
            while (c.moveToNext()) {
                String oldest = c.isNull(3) ? "" : c.getString(3);
                if (oldest.length() < 10) continue;
                boolean all = readAll.contains("," + c.getLong(0) + ",");
                String globalRaw = globalFor(c.getString(1), journalRaw, authorRaw);
                String[] kw = groupsOf(c.getString(2), c.getString(1), keywords(globalRaw), all);
                if (scoped(c.getString(1)) && !all && kw.length == 0) continue;
                try {
                    added += openalex(db, c.getLong(0), c.getString(1), kw,
                            raw(c.getString(2), c.getString(1), globalRaw, all), true, 0, now, agent, oaKey, oldest.substring(0, 10));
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

    private static int store(SQLiteDatabase db, long follow, String key, String kind, String raw, String date, boolean first, long now, boolean wanted) {
        return store(db, follow, key, kind, raw, date, first, now, wanted, false);
    }

    /** first: older papers come in as already seen (shown, not counted as new). countShown: count every paper shown. */
    private static int store(SQLiteDatabase db, long follow, String key, String kind, String raw, String date, boolean first, long now, boolean wanted,
                             boolean countShown) {
        int state;
        if (!wanted || inLibrary(db, key)) state = 2;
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
        return countShown ? (state != 2 ? 1 : 0) : (state == 0 ? 1 : 0);
    }

    private static int epmc(SQLiteDatabase db, long follow, String query, String[] kw, boolean first, long now, String agent) throws Exception {
        String url = "https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=core&pageSize=25&sort="
                + URLEncoder.encode("P_PDATE_D desc", "UTF-8") + "&query=" + URLEncoder.encode(query, "UTF-8");
        JSONArray list = new JSONObject(get(url, "application/json", agent)).getJSONObject("resultList").getJSONArray("result");
        int added = 0;
        for (int i = 0; i < list.length(); i++) {
            JSONObject o = list.getJSONObject(i);
            String doi = o.optString("doi", "").toLowerCase(Locale.ROOT);
            String pmid = o.optString("pmid", "");
            String key = !doi.isEmpty() ? "doi:" + doi : !pmid.isEmpty() ? "pmid:" + pmid : "id:" + o.optString("source", "") + o.optString("id", "");
            String date = o.optString("firstPublicationDate", o.optString("pubYear", ""));
            added += store(db, follow, key, "epmc", o.toString(), date, first, now, matches(o.optString("title", "") + " " + o.optString("abstractText", ""), kw));
        }
        return added;
    }

    private static int arxiv(SQLiteDatabase db, long follow, String query, String[] kw, boolean first, long now, String agent) throws Exception {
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
            added += store(db, follow, key, "arxiv", entry, d.find() ? d.group(1) : "", first, now, matches(entry.replaceAll("<[^>]+>", " "), kw));
        }
        return added;
    }

    static final String OA_FIELDS = "id,doi,display_name,publication_year,publication_date,type,authorships,primary_location,biblio,ids,"
            + "abstract_inverted_index,best_oa_location,open_access";

    /**
     * query is "filter=author.id:A123" (a person) or "search=words" (a search), as stored by the page. A person's query
     * ending in ";senior" keeps only papers where they are the last or a corresponding author.
     */
    private static int openalex(SQLiteDatabase db, long follow, String query, String[] kw, String[] groups, boolean first, long checked, long now,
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
        String search = rest.startsWith("&search=") ? "" : searchOf(groups);
        String url = "https://api.openalex.org/works?per-page=100&sort=publication_date:desc&select=" + OA_FIELDS
                + (filter.isEmpty() ? "" : "&filter=" + filter) + rest
                + (search.isEmpty() ? "" : "&search=" + URLEncoder.encode(search, "UTF-8"))
                + (key.isEmpty() ? "" : "&api_key=" + URLEncoder.encode(key, "UTF-8"));
        JSONArray list = new JSONObject(get(url, "application/json", agent)).getJSONArray("results");
        int added = 0;
        for (int i = 0; i < list.length(); i++) {
            JSONObject o = list.getJSONObject(i);
            String doi = o.optString("doi", "").replaceFirst("^https?://(dx\\.)?doi\\.org/", "").toLowerCase(Locale.ROOT);
            String id = o.optString("id", "").replaceFirst("^.*/", "");
            String k = (doi.isEmpty() || "null".equals(doi)) ? "oa:" + id : "doi:" + doi;
            StringBuilder text = new StringBuilder(o.optString("display_name", ""));
            JSONObject inv = o.optJSONObject("abstract_inverted_index");
            if (inv != null) {
                java.util.Iterator<String> words = inv.keys();
                while (words.hasNext()) text.append(' ').append(words.next());
            }
            boolean wanted = matches(text.toString(), kw) && (!senior || seniorOrCorresponding(o.optJSONArray("authorships"), author));
            added += store(db, follow, k, "openalex", o.toString(), o.optString("publication_date", ""), first, now, wanted, !before.isEmpty());
        }
        return added;
    }

    /** True when this author (an OpenAlex id such as A123) is the last author or marked corresponding on the paper. */
    static boolean seniorOrCorresponding(JSONArray authorships, String author) {
        if (authorships == null || author.isEmpty()) return false;
        for (int i = 0; i < authorships.length(); i++) {
            JSONObject a = authorships.optJSONObject(i);
            if (a == null) continue;
            JSONObject who = a.optJSONObject("author");
            String id = who == null ? "" : who.optString("id", "").replaceFirst("^.*/", "");
            if (!author.equalsIgnoreCase(id)) continue;
            if ("last".equals(a.optString("author_position", "")) || a.optBoolean("is_corresponding", false)) return true;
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
        b.setSmallIcon(R.drawable.ic_launcher_monochrome).setContentTitle("Nightowl").setContentText(text).setContentIntent(pi).setAutoCancel(true)
                .setNumber(count);
        nm.notify(1, b.build());
    }

    @SuppressWarnings("deprecation")
    private static Notification.Builder legacyBuilder(Context context) {
        return new Notification.Builder(context);
    }
}
