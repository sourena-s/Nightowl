package io.github.sourena_s.tesseract;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.provider.MediaStore;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * The library kept in Download/Tesseract, where it outlives the app: tesseract-library.json (papers with keywords and notes,
 * the authors and journals read with their keywords, settings) and the PDFs in pdf/. Android lets a reinstalled app
 * read that folder only after the person allows it once (a folder picker opening at Download/Tesseract); from then on
 * the file is written there and read back from there. Before that is allowed, the file is still written through
 * MediaStore, which needs no permission. A phone that allowed a folder under an earlier name of the app keeps using it
 * (and says so) until the person moves to Download/Tesseract; a library file under an earlier name is read, and renamed
 * when next written.
 */
final class DataFolder {

    static final String FILE = "tesseract-library.json";
    // the names the app used before (they are still read, and renamed when next written)
    static final String[] OLD_FILES = { "eagle-library.json", "nightowl-library.json" };
    static final String LABEL = "Download/Tesseract";
    static final String[] OLD_LABELS = { "Download/Eagle", "Download/Nightowl" };
    static final String PDF_DIR = "pdf";
    private static final String PREFS = "datafolder";
    private static final String KEY_TREE = "tree";
    private static final String KEY_OWN = "own_uri";
    // the same setting under the name it had before the rename (still read)
    private static final String OLD_KEY_OWN = "own_uri_eagle";

    private DataFolder() { }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** The folder picker opens here: Download/Tesseract. */
    static Uri initialUri() {
        return Uri.parse("content://com.android.externalstorage.documents/document/primary%3ADownload%2FTesseract");
    }

    /** The folder in use, as people know it: the one allowed (Download/Tesseract, or a folder from before), else Download/Tesseract. */
    static String label(Context c) {
        Uri t = tree(c);
        if (t == null) return LABEL;
        try {
            String id = DocumentsContract.getTreeDocumentId(t);
            int colon = id.indexOf(':');
            String path = colon >= 0 ? id.substring(colon + 1) : id;
            return path.isEmpty() ? "the chosen folder" : path;
        } catch (Exception e) {
            return LABEL;
        }
    }

    private static final String KEY_PDF_HINT = "pdf_hint";
    private static final String STORAGE = "com.android.externalstorage.documents";

    /**
     * Where the folder picker for bringing back PDFs opens: the pdf folder next to the library file last restored
     * from a file (as Android's storage names it, e.g. "primary:Download/Tesseract/pdf"), else Download/Tesseract/pdf.
     */
    static Uri pdfInitialUri(Context c) {
        String id = prefs(c).getString(KEY_PDF_HINT, "");
        if (id.isEmpty()) id = "primary:Download/Tesseract/pdf";
        return DocumentsContract.buildDocumentUri(STORAGE, id);
    }

    /** Notes the folder a restored file came from, so the PDF picker opens at its pdf folder. */
    static void rememberRestoreFile(Context c, Uri file) {
        String hint = "";
        try {
            String id = DocumentsContract.getDocumentId(file);
            if (STORAGE.equals(file.getAuthority())) {
                hint = id;   // "primary:Download/Tesseract/tesseract-library.json"
            } else if (id.startsWith("raw:")) {
                // the Downloads provider can name the file by its path: /storage/emulated/0/Download/...
                String path = id.substring(4);
                String root = Environment.getExternalStorageDirectory().getAbsolutePath() + "/";
                if (path.startsWith(root)) hint = "primary:" + path.substring(root.length());
            }
            int slash = hint.lastIndexOf('/');
            hint = slash > 0 ? hint.substring(0, slash) + "/" + PDF_DIR : "";
        } catch (Exception e) {
            hint = "";
        }
        if (hint.isEmpty()) prefs(c).edit().remove(KEY_PDF_HINT).apply();
        else prefs(c).edit().putString(KEY_PDF_HINT, hint).apply();
    }

    /**
     * Copies PDFs from a folder the person chose (this once) into the app, for papers without one: items [{ id, name }],
     * matched by file name (as Tesseract and Tesseract name the PDFs they keep), letter case aside. Posts "pdfsback" with
     * [{ id, file, name, size }], how many PDFs the folder held, and its name.
     */
    static void takePdfsFrom(Context c, Uri tree, JSONArray items) {
        Library lib = Library.get(c);
        JSONObject ev = Library.event("pdfsback");
        JSONArray done = new JSONArray();
        int pdfs = 0;
        String label = "that folder";
        Cursor cur = null;
        try {
            String treeId = DocumentsContract.getTreeDocumentId(tree);
            int colon = treeId.indexOf(':');
            if (colon >= 0 && colon < treeId.length() - 1) label = treeId.substring(colon + 1);
            java.util.Map<String, Uri> have = new java.util.HashMap<String, Uri>();
            Uri kids = DocumentsContract.buildChildDocumentsUriUsingTree(tree, treeId);
            cur = c.getContentResolver().query(kids, new String[] { DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                    DocumentsContract.Document.COLUMN_DISPLAY_NAME }, null, null, null);
            while (cur != null && cur.moveToNext()) {
                String name = cur.getString(1);
                if (name == null || !name.toLowerCase(java.util.Locale.ROOT).endsWith(".pdf")) continue;
                pdfs++;
                have.put(name.toLowerCase(java.util.Locale.ROOT), DocumentsContract.buildDocumentUriUsingTree(tree, cur.getString(0)));
            }
            for (int i = 0; i < items.length(); i++) {
                JSONObject it = items.getJSONObject(i);
                String name = it.optString("name", "");
                Uri doc = name.isEmpty() ? null : have.get(name.toLowerCase(java.util.Locale.ROOT));
                if (doc == null) continue;
                File f = lib.newPdfFile();
                InputStream in = c.getContentResolver().openInputStream(doc);
                if (in == null) continue;
                long size;
                try { size = Ingest.copy(in, f, 300L * 1024 * 1024); } finally { Ingest.close(in); }
                if (size <= 0) { f.delete(); continue; }
                done.put(new JSONObject().put("id", it.optLong("id")).put("file", f.getName()).put("name", name).put("size", size));
            }
        } catch (Exception e) {
            // what was copied so far
        } finally {
            if (cur != null) cur.close();
        }
        try {
            ev.put("items", done).put("looked", pdfs).put("folder", label);
        } catch (Exception ignored) {
            // constant keys
        }
        lib.post(ev);
    }

    /** The library file in the allowed folder: tesseract-library.json, else one under an earlier name. */
    private static Uri libraryFile(Context c, Uri dir) {
        Uri doc = child(c, dir, FILE);
        for (int i = 0; doc == null && i < OLD_FILES.length; i++) doc = child(c, dir, OLD_FILES[i]);
        return doc;
    }

    private static boolean oldFolder(String label) {
        for (String l : OLD_LABELS) if (l.equalsIgnoreCase(label)) return true;
        return false;
    }

    static Uri tree(Context c) {
        String t = prefs(c).getString(KEY_TREE, "");
        return t.isEmpty() ? null : Uri.parse(t);
    }

    static void setTree(Context c, Uri tree) {
        prefs(c).edit().putString(KEY_TREE, tree.toString()).apply();
    }

    static JSONObject info(Context c) {
        JSONObject o = new JSONObject();
        try {
            Uri t = tree(c);
            o.put("granted", t != null);
            o.put("label", label(c));
            o.put("old", t != null && oldFolder(label(c)));
            if (t != null) o.put("found", libraryFile(c, root(t)) != null);
        } catch (Exception ignored) {
            // an empty answer means: not allowed yet
        }
        return o;
    }

    private static Uri root(Uri tree) {
        return DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
    }

    /** A child of a folder by its display name, or null. */
    static Uri child(Context c, Uri dir, String name) {
        Uri tree = tree(c);
        if (tree == null) return null;
        Uri kids = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getDocumentId(dir));
        Cursor cur = null;
        try {
            cur = c.getContentResolver().query(kids, new String[] { DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                    DocumentsContract.Document.COLUMN_DISPLAY_NAME }, null, null, null);
            while (cur != null && cur.moveToNext()) {
                if (name.equals(cur.getString(1))) return DocumentsContract.buildDocumentUriUsingTree(tree, cur.getString(0));
            }
        } catch (Exception ignored) {
            // treat as missing
        } finally {
            if (cur != null) cur.close();
        }
        return null;
    }

    /** Names (and document addresses) of the files in a folder. */
    private static JSONObject children(Context c, Uri dir) {
        JSONObject out = new JSONObject();
        Uri tree = tree(c);
        if (tree == null || dir == null) return out;
        Uri kids = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getDocumentId(dir));
        Cursor cur = null;
        try {
            cur = c.getContentResolver().query(kids, new String[] { DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                    DocumentsContract.Document.COLUMN_DISPLAY_NAME }, null, null, null);
            while (cur != null && cur.moveToNext()) {
                out.put(cur.getString(1), DocumentsContract.buildDocumentUriUsingTree(tree, cur.getString(0)).toString());
            }
        } catch (Exception ignored) {
            // what was listed so far
        } finally {
            if (cur != null) cur.close();
        }
        return out;
    }

    private static Uri pdfDir(Context c, boolean create) throws Exception {
        Uri tree = tree(c);
        if (tree == null) return null;
        Uri r = root(tree);
        Uri d = child(c, r, PDF_DIR);
        if (d == null && create) d = DocumentsContract.createDocument(c.getContentResolver(), r, DocumentsContract.Document.MIME_TYPE_DIR, PDF_DIR);
        return d;
    }

    /** Writes the library file. Returns null, or why it could not be written. */
    static String save(Context c, String json) {
        ContentResolver cr = c.getContentResolver();
        byte[] data = json.getBytes(StandardCharsets.UTF_8);
        OutputStream out = null;
        try {
            Uri tree = tree(c);
            if (tree != null) {
                Uri r = root(tree);
                Uri doc = child(c, r, FILE);
                if (doc == null) {
                    // the file from before the rename takes the new name, so the folder holds one library file
                    Uri old = null;
                    for (int i = 0; old == null && i < OLD_FILES.length; i++) old = child(c, r, OLD_FILES[i]);
                    if (old != null) {
                        try { doc = DocumentsContract.renameDocument(cr, old, FILE); } catch (Exception keep) { doc = old; }
                    }
                }
                if (doc == null) doc = DocumentsContract.createDocument(cr, r, "application/json", FILE);
                if (doc == null) return label(c) + " could not be written to.";
                out = cr.openOutputStream(doc, "wt");
            } else if (Build.VERSION.SDK_INT >= 29) {
                // not allowed yet: our own file, through MediaStore
                String own = prefs(c).getString(KEY_OWN, prefs(c).getString(OLD_KEY_OWN, ""));
                if (!own.isEmpty()) {
                    try { out = cr.openOutputStream(Uri.parse(own), "wt"); } catch (Exception gone) { out = null; }
                }
                if (out == null) {
                    ContentValues v = new ContentValues();
                    v.put(MediaStore.MediaColumns.DISPLAY_NAME, FILE);
                    v.put(MediaStore.MediaColumns.MIME_TYPE, "application/json");
                    v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Tesseract");
                    Uri made = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                    if (made == null) return LABEL + " could not be written to.";
                    prefs(c).edit().putString(KEY_OWN, made.toString()).apply();
                    out = cr.openOutputStream(made, "wt");
                }
            } else {
                return "Allow " + LABEL + " to keep a copy there.";
            }
            if (out == null) return label(c) + " could not be written to.";
            out.write(data);
            out.flush();
            return null;
        } catch (SecurityException e) {
            String was = label(c);
            prefs(c).edit().remove(KEY_TREE).apply();
            return "Tesseract lost access to " + was + ". Allow it again.";
        } catch (Exception e) {
            return label(c) + " could not be written to.";
        } finally {
            Ingest.close(out);
        }
    }

    /** Reads the library file and lists the PDFs kept in pdf/; posts "dataload". */
    static void load(Context c) {
        Library lib = Library.get(c);
        JSONObject ev = Library.event("dataload");
        try {
            Uri tree = tree(c);
            Uri doc = tree == null ? null : libraryFile(c, root(tree));
            if (doc == null) {
                ev.put("ok", false).put("message", "There is no " + FILE + " in " + label(c) + ".");
            } else {
                InputStream in = c.getContentResolver().openInputStream(doc);
                byte[] data = in == null ? null : Ingest.readAll(in, 64 * 1024 * 1024);
                Ingest.close(in);
                if (data == null) ev.put("ok", false).put("message", "The library file could not be read.");
                else {
                    ev.put("ok", true).put("json", new String(data, StandardCharsets.UTF_8));
                    ev.put("pdfs", new JSONArray(names(children(c, pdfDir(c, false)))));
                }
            }
        } catch (Exception e) {
            try { ev.put("ok", false).put("message", "The library file could not be read."); } catch (Exception ignored) { /* constant keys */ }
        }
        lib.post(ev);
    }

    private static java.util.List<String> names(JSONObject o) {
        java.util.List<String> out = new java.util.ArrayList<String>();
        java.util.Iterator<String> it = o.keys();
        while (it.hasNext()) out.add(it.next());
        return out;
    }

    /**
     * Copies PDFs from pdf/ into the app, for papers brought back: items [{ id, name }]. Posts "pdfsback" with
     * [{ id, file, name, size }] for the ones found.
     */
    static void takePdfs(Context c, JSONArray items) {
        Library lib = Library.get(c);
        JSONObject ev = Library.event("pdfsback");
        JSONArray done = new JSONArray();
        try {
            JSONObject have = children(c, pdfDir(c, false));
            for (int i = 0; i < items.length(); i++) {
                JSONObject it = items.getJSONObject(i);
                String name = it.optString("name", "");
                if (name.isEmpty() || !have.has(name)) continue;
                File f = lib.newPdfFile();
                InputStream in = c.getContentResolver().openInputStream(Uri.parse(have.getString(name)));
                if (in == null) continue;
                long size = Ingest.copy(in, f, 300L * 1024 * 1024);
                if (size <= 0) { f.delete(); continue; }
                done.put(new JSONObject().put("id", it.optLong("id")).put("file", f.getName()).put("name", name).put("size", size));
            }
            ev.put("items", done);
        } catch (Exception e) {
            try { ev.put("items", done); } catch (Exception ignored) { /* constant keys */ }
        }
        lib.post(ev);
    }

    /** Copies the app's PDFs into pdf/ when they are not there yet: items [{ file, name }]. Needs the folder allowed. */
    static void keepPdfs(Context c, JSONArray items) {
        try {
            Uri dir = pdfDir(c, true);
            if (dir == null) return;
            JSONObject have = children(c, dir);
            Library lib = Library.get(c);
            for (int i = 0; i < items.length(); i++) {
                JSONObject it = items.getJSONObject(i);
                String name = it.optString("name", "");
                File f = lib.pdfFile(it.optString("file", ""));
                if (name.isEmpty() || have.has(name) || f == null || !f.isFile()) continue;
                Uri doc = DocumentsContract.createDocument(c.getContentResolver(), dir, "application/pdf", name);
                if (doc == null) continue;
                OutputStream out = c.getContentResolver().openOutputStream(doc);
                InputStream in = new FileInputStream(f);
                try {
                    byte[] buf = new byte[1 << 16];
                    int n;
                    while ((n = in.read(buf)) >= 0) out.write(buf, 0, n);
                } finally {
                    Ingest.close(in);
                    Ingest.close(out);
                }
                have.put(name, doc.toString());
            }
        } catch (Exception ignored) {
            // best effort: the next save tries again
        }
    }
}
