package io.github.sourena_s.nightowl;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.sqlite.SQLiteDatabase;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/**
 * What survives deleting and reinstalling the app.
 * - "account" preferences (in Android's own backup, see res/xml): the last email and session, so signing in again is quick.
 * - A copy of the library database in Documents/Nightowl, kept up to date when the app goes to the background. It stays
 *   on the phone after the app is deleted; after reinstalling, the person picks it once to bring the library back.
 * PDFs are not in the copy (too large); "Back up library and PDFs" makes a full .zip.
 */
final class Keeper {

    static final String ACCOUNT = "account";
    static final String COPY_NAME = "nightowl-library.db";
    private static final long MIN_GAP_MS = 5 * 60 * 1000L;
    private static final byte[] SQLITE = "SQLite format 3\0".getBytes(StandardCharsets.US_ASCII);

    private Keeper() { }

    static SharedPreferences account(Context c) {
        return c.getSharedPreferences(ACCOUNT, Context.MODE_PRIVATE);
    }

    // ------------------------------------------------------------------ the copy in Documents/Nightowl

    /** Copies the database to Documents/Nightowl when it changed since the last copy. Runs off the main thread. */
    static synchronized void snapshot(Context c) {
        if (Build.VERSION.SDK_INT < 29) return;   // older Android needs a storage permission for this; the .zip backup covers it
        Library lib = Library.get(c);
        File db = c.getDatabasePath(Library.DATABASE);
        if (!db.isFile()) return;
        SharedPreferences p = account(c);
        long now = System.currentTimeMillis();
        long changed = Math.max(db.lastModified(), new File(db.getPath() + "-wal").lastModified());
        if (changed <= p.getLong("copy_of", 0) || now - p.getLong("copied_at", 0) < MIN_GAP_MS) return;
        if (lib.count() == 0) return;   // never replace a good copy with an empty library
        File tmp = new File(c.getCacheDir(), "keeper.db");
        try {
            synchronized (lib) {
                try { lib.db().rawQuery("PRAGMA wal_checkpoint(FULL)", null).close(); } catch (RuntimeException ignored) { /* not in WAL mode */ }
                copy(new FileInputStream(db), new FileOutputStream(tmp));
            }
            ContentResolver cr = c.getContentResolver();
            Uri target = null;
            String saved = p.getString("copy_uri", "");
            if (!saved.isEmpty()) target = Uri.parse(saved);
            OutputStream os = null;
            if (target != null) {
                try { os = cr.openOutputStream(target, "wt"); } catch (Exception gone) { os = null; }
            }
            if (os == null) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, COPY_NAME);
                v.put(MediaStore.MediaColumns.MIME_TYPE, "application/octet-stream");
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOCUMENTS + "/Nightowl");
                target = cr.insert(MediaStore.Files.getContentUri("external"), v);
                if (target == null) return;
                os = cr.openOutputStream(target, "wt");
                if (os == null) return;
            }
            copy(new FileInputStream(tmp), os);
            p.edit().putString("copy_uri", target.toString()).putLong("copy_of", changed).putLong("copied_at", now).apply();
        } catch (IOException | RuntimeException e) {
            // best effort: the next time the app goes to the background tries again
        } finally {
            tmp.delete();
        }
    }

    /** Puts a copy picked by the person in place of the (empty) library. Returns an error message, or null. */
    static String restore(Context c, Uri source) {
        File tmp = new File(c.getCacheDir(), "restore.db");
        try {
            InputStream in = c.getContentResolver().openInputStream(source);
            if (in == null) return "Could not open that file.";
            copy(in, new FileOutputStream(tmp));
            byte[] head = new byte[SQLITE.length];
            FileInputStream check = new FileInputStream(tmp);
            int n = check.read(head);
            check.close();
            if (n != head.length || !Arrays.equals(head, SQLITE)) return "That is not a Nightowl library copy (" + COPY_NAME + ").";
            SQLiteDatabase probe = SQLiteDatabase.openDatabase(tmp.getPath(), null, SQLiteDatabase.OPEN_READONLY);
            try { probe.rawQuery("SELECT count(*) FROM refs", null).close(); } finally { probe.close(); }
            Library lib = Library.get(c);
            synchronized (lib) {
                lib.closeDb();
                File db = c.getDatabasePath(Library.DATABASE);
                new File(db.getPath() + "-wal").delete();
                new File(db.getPath() + "-shm").delete();
                new File(db.getPath() + "-journal").delete();
                copy(new FileInputStream(tmp), new FileOutputStream(db));
            }
            account(c).edit().putLong("copy_of", 0).apply();
            return null;
        } catch (IOException | RuntimeException e) {
            return "That file could not be read as a Nightowl library.";
        } finally {
            tmp.delete();
        }
    }

    /** Where the copy was last written, for the restore picker to open at (Documents). */
    static Uri documentsHint() {
        if (Build.VERSION.SDK_INT < 26) return null;
        return Uri.parse("content://com.android.externalstorage.documents/document/primary%3ADocuments%2FNightowl");
    }

    private static void copy(InputStream in, OutputStream out) throws IOException {
        try {
            byte[] buf = new byte[1 << 16];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        } finally {
            try { in.close(); } catch (IOException ignored) { /* closing */ }
            out.close();
        }
    }
}
