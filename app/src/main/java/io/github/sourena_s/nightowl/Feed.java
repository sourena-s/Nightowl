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
            + "checked INTEGER NOT NULL DEFAULT 0)";
    static final String SCHEMA_FEED = "CREATE TABLE IF NOT EXISTS feed (follow_id INTEGER NOT NULL, key TEXT NOT NULL, kind TEXT NOT NULL DEFAULT '', "
            + "raw TEXT NOT NULL DEFAULT '', pubdate TEXT NOT NULL DEFAULT '', found INTEGER NOT NULL DEFAULT 0, state INTEGER NOT NULL DEFAULT 0, "
            + "PRIMARY KEY (follow_id, key))";

    /** state: 0 new, 1 seen, 2 added or dismissed, 3 older than the follow (kept only so it never shows as new) */
    private static final long MIN_GAP = 20L * 3600 * 1000;
    private static final long BASELINE = 30L * 24 * 3600 * 1000;
    private static final String CHANNEL = "feed";
    private static final Pattern ARXIV_ID = Pattern.compile("<id>\\s*https?://arxiv\\.org/abs/([^<\\s]+?)(?:v\\d+)?\\s*</id>");
    private static final Pattern ARXIV_DATE = Pattern.compile("<published>\\s*(\\d{4}-\\d{2}-\\d{2})");

    private Feed() { }

    static synchronized int check(Context context, boolean force, String agent) {
        SQLiteDatabase db = Library.get(context).db();
        db.execSQL(SCHEMA_FOLLOWS);
        db.execSQL(SCHEMA_FEED);
        long now = System.currentTimeMillis();
        int added = 0;
        Cursor c = db.rawQuery("SELECT id, q_epmc, q_arxiv, checked FROM follows", null);
        try {
            while (c.moveToNext()) {
                long id = c.getLong(0);
                long checked = c.getLong(3);
                if (!force && now - checked < MIN_GAP) continue;
                boolean first = checked == 0;
                boolean ok = true;
                try {
                    if (!c.getString(1).isEmpty()) added += epmc(db, id, c.getString(1), first, now, agent);
                } catch (Exception e) {
                    ok = false;
                }
                try {
                    if (!c.getString(2).isEmpty()) added += arxiv(db, id, c.getString(2), first, now, agent);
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

    static int unseen(Context context) {
        SQLiteDatabase db = Library.get(context).db();
        db.execSQL(SCHEMA_FOLLOWS);
        db.execSQL(SCHEMA_FEED);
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

    private static int store(SQLiteDatabase db, long follow, String key, String kind, String raw, String date, boolean first, long now) {
        int state;
        if (inLibrary(db, key)) state = 2;
        else if (first && old(date, now)) state = 3;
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
        return row != -1 && state == 0 ? 1 : 0;
    }

    private static int epmc(SQLiteDatabase db, long follow, String query, boolean first, long now, String agent) throws Exception {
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
            added += store(db, follow, key, "epmc", o.toString(), date, first, now);
        }
        return added;
    }

    private static int arxiv(SQLiteDatabase db, long follow, String query, boolean first, long now, String agent) throws Exception {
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
            added += store(db, follow, key, "arxiv", entry, d.find() ? d.group(1) : "", first, now);
        }
        return added;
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
