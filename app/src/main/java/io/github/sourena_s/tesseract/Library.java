package io.github.sourena_s.tesseract;

import android.content.Context;
import android.database.sqlite.SQLiteDatabase;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.util.ArrayList;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * What outlives a screen: the database, the folder of PDFs, and the queue of events waiting for the
 * web layer (files that were shared in, finished lookups, saved exports).
 */
final class Library {

    static final String DATABASE = "tesseract.db";
    // the database under the name it had before the rename: moved to DATABASE when first opened
    static final String OLD_DATABASE = "nightowl.db";
    private static final Pattern SAFE_NAME = Pattern.compile("[A-Za-z0-9][A-Za-z0-9._-]{0,120}");

    private static Library instance;

    final Context app;
    private SQLiteDatabase db;
    private final ArrayList<String> events = new ArrayList<String>();
    private volatile Runnable poke;

    private Library(Context app) {
        this.app = app;
    }

    static synchronized Library get(Context context) {
        if (instance == null) instance = new Library(context.getApplicationContext());
        return instance;
    }

    synchronized SQLiteDatabase db() {
        if (db == null || !db.isOpen()) {
            moveOldDatabase();
            db = app.openOrCreateDatabase(DATABASE, Context.MODE_PRIVATE, null);
            // readers (the page) no longer wait for the background check's writes, and writes are cheaper
            try { db.enableWriteAheadLogging(); } catch (RuntimeException ignored) { /* stays in rollback mode */ }
        }
        return db;
    }

    /** Renames nightowl.db (and its -wal, -shm and -journal files) to tesseract.db, once, when only the old one exists. */
    private void moveOldDatabase() {
        java.io.File now = app.getDatabasePath(DATABASE);
        java.io.File old = app.getDatabasePath(OLD_DATABASE);
        if (now.exists() || !old.exists()) return;
        for (String end : new String[] { "-wal", "-shm", "-journal" }) {
            java.io.File o = new java.io.File(old.getPath() + end);
            if (o.exists() && !o.renameTo(new java.io.File(now.getPath() + end))) return;
        }
        old.renameTo(now);
    }

    synchronized void closeDb() {
        if (db != null && db.isOpen()) db.close();
        db = null;
    }

    /** How many references the library holds (0 when it has none or no table yet). */
    synchronized int count() {
        try {
            android.database.Cursor cur = db().rawQuery("SELECT count(*) FROM refs", null);
            try { return cur.moveToFirst() ? cur.getInt(0) : 0; } finally { cur.close(); }
        } catch (RuntimeException noTable) {
            return 0;
        }
    }

    // ------------------------------------------------------------------ PDF files

    File pdfDir() {
        File dir = new File(app.getFilesDir(), "pdfs");
        if (!dir.isDirectory()) dir.mkdirs();
        return dir;
    }

    /** The stored PDF with this name, or null when the name is not one this app could have produced. */
    File pdfFile(String name) {
        if (name == null || name.contains("..") || !SAFE_NAME.matcher(name).matches()) return null;
        return new File(pdfDir(), name);
    }

    File newPdfFile() {
        return new File(pdfDir(), UUID.randomUUID().toString().replace("-", "") + ".pdf");
    }

    // ------------------------------------------------------------------ events for the web layer

    static JSONObject event(String type) {
        JSONObject o = new JSONObject();
        try {
            o.put("type", type);
        } catch (JSONException impossible) {
            // a constant key and a string value cannot fail
        }
        return o;
    }

    static JSONObject error(String message) {
        JSONObject o = event("error");
        try {
            o.put("message", message);
        } catch (JSONException impossible) {
            // see above
        }
        return o;
    }

    void post(JSONObject event) {
        synchronized (events) {
            events.add(event.toString());
        }
        Runnable p = poke;
        if (p != null) p.run();
    }

    /** All waiting events as a JSON array, removing them from the queue. */
    String takeEvents() {
        synchronized (events) {
            if (events.isEmpty()) return "[]";
            StringBuilder sb = new StringBuilder("[");
            for (int i = 0; i < events.size(); i++) {
                if (i > 0) sb.append(',');
                sb.append(events.get(i));
            }
            events.clear();
            return sb.append(']').toString();
        }
    }

    /** The current screen registers a callback that tells the web layer to collect its events. */
    void setPoke(Runnable r) {
        poke = r;
    }

    Runnable getPoke() {
        return poke;
    }
}
