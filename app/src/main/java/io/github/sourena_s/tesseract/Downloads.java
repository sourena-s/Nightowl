package io.github.sourena_s.tesseract;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.provider.MediaStore;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Fetches a PDF from the web, keeps it in the app's storage (where the library attaches it) and puts a copy
 * in the save folder: Download/Tesseract unless the user chose another folder once.
 */
final class Downloads {

    static final String DEFAULT_LABEL = "Download/Tesseract/pdf";
    private static final long MAX_BYTES = 300L * 1024 * 1024;
    private static final String PREFS = "settings";
    private static final String KEY_TREE = "folder_tree";
    private static final String KEY_LABEL = "folder_label";

    private Downloads() { }

    // ------------------------------------------------------------------ the save folder

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static String folderLabel(Context c) {
        String tree = prefs(c).getString(KEY_TREE, "");
        return tree.isEmpty() ? DEFAULT_LABEL : prefs(c).getString(KEY_LABEL, "the chosen folder");
    }

    static boolean customFolder(Context c) {
        return !prefs(c).getString(KEY_TREE, "").isEmpty();
    }

    static void setFolder(Context c, Uri tree) {
        String label = "the chosen folder";
        try {
            String id = DocumentsContract.getTreeDocumentId(tree);
            int colon = id.indexOf(':');
            String path = colon >= 0 ? id.substring(colon + 1) : id;
            String volume = colon >= 0 ? id.substring(0, colon) : "";
            label = path.isEmpty() ? (volume.equals("primary") ? "Internal storage" : volume) : path;
        } catch (Exception ignored) {
            // keep the generic label
        }
        prefs(c).edit().putString(KEY_TREE, tree.toString()).putString(KEY_LABEL, label).apply();
    }

    static void resetFolder(Context c) {
        String old = prefs(c).getString(KEY_TREE, "");
        if (!old.isEmpty()) {
            try {
                c.getContentResolver().releasePersistableUriPermission(Uri.parse(old),
                        android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION | android.content.Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            } catch (Exception ignored) {
                // already gone
            }
        }
        prefs(c).edit().remove(KEY_TREE).remove(KEY_LABEL).apply();
    }

    /** Before Android 10 the default folder needs the storage permission; a chosen folder never does. */
    static boolean needsPermission(Context c) {
        return Build.VERSION.SDK_INT < 29 && !customFolder(c)
                && c.checkSelfPermission(android.Manifest.permission.WRITE_EXTERNAL_STORAGE) != android.content.pm.PackageManager.PERMISSION_GRANTED;
    }

    /** A file name for the copy: no folders in it (the page gives it), no characters folders refuse, and .pdf at the end. */
    static String safeName(String name) {
        String n = name == null ? "" : name.replaceAll("[\\\\/:*?\"<>|\\u0000-\\u001f]+", " ").replaceAll("\\s+", " ").trim();
        n = n.replaceAll("^[.\\s]+", "");
        if (n.length() > 150) n = n.substring(0, 150).trim();
        if (n.isEmpty()) n = "article";
        return n.toLowerCase(java.util.Locale.ROOT).endsWith(".pdf") ? n : n + ".pdf";
    }

    /** Copies the file into the save folder. Returns null on success, otherwise why it failed. */
    static String saveCopy(Context c, File pdf, String name) {
        name = safeName(name);
        ContentResolver cr = c.getContentResolver();
        OutputStream out = null;
        Uri pending = null;
        try {
            String tree = prefs(c).getString(KEY_TREE, "");
            if (!tree.isEmpty()) {
                Uri t = Uri.parse(tree);
                Uri dir = DocumentsContract.buildDocumentUriUsingTree(t, DocumentsContract.getTreeDocumentId(t));
                Uri doc = DocumentsContract.createDocument(cr, dir, "application/pdf", name);
                if (doc == null) return "The chosen folder cannot be written to. Choose it again in Library tools.";
                out = cr.openOutputStream(doc);
            } else if (Build.VERSION.SDK_INT >= 29) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                v.put(MediaStore.MediaColumns.MIME_TYPE, "application/pdf");
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Tesseract/pdf");
                v.put(MediaStore.MediaColumns.IS_PENDING, 1);
                pending = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (pending == null) return "Download/Tesseract could not be written to.";
                out = cr.openOutputStream(pending);
            } else {
                if (needsPermission(c)) return "Allow storage access to keep copies in Download/Tesseract.";
                @SuppressWarnings("deprecation")
                File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "Tesseract/pdf");
                if (!dir.isDirectory() && !dir.mkdirs()) return "Download/Tesseract could not be created.";
                File target = new File(dir, name);
                for (int i = 1; target.exists() && i < 1000; i++) {
                    target = new File(dir, name.replaceAll("\\.pdf$", "") + " (" + i + ").pdf");
                }
                out = new FileOutputStream(target);
            }
            if (out == null) return "The save folder cannot be written to.";
            InputStream in = new FileInputStream(pdf);
            try {
                byte[] buf = new byte[1 << 16];
                int n;
                while ((n = in.read(buf)) >= 0) out.write(buf, 0, n);
            } finally {
                Ingest.close(in);
            }
            out.close();
            out = null;
            if (pending != null && Build.VERSION.SDK_INT >= 29) {
                ContentValues done = new ContentValues();
                done.put(MediaStore.MediaColumns.IS_PENDING, 0);
                cr.update(pending, done, null, null);
            }
            return null;
        } catch (SecurityException e) {
            return "Tesseract lost access to the save folder. Choose it again in Library tools.";
        } catch (Throwable t) {
            if (pending != null) {
                try {
                    cr.delete(pending, null, null);
                } catch (Exception ignored) {
                    // nothing to clean
                }
            }
            return "The copy in " + folderLabel(c) + " could not be written.";
        } finally {
            Ingest.close(out);
        }
    }

    // ------------------------------------------------------------------ fetching

    /** What one address gave: a PDF, a web page, or a bot check (Cloudflare) that a browser can pass. */
    static final int GOT_PDF = 1, GOT_PAGE = 0, GOT_CHECK = 2;

    /**
     * Tries each address in turn and posts a "download" event. When a site answers with a bot check, the event
     * carries checkUrl instead, so the page can fetch it through the in-app browser (FetchActivity).
     */
    static void fetch(Context context, String token, JSONArray urls, String displayName, String userAgent) {
        Library lib = Library.get(context);
        JSONObject ev = Library.event("download");
        String why = "No free copy could be downloaded.";
        String checkUrl = null;
        try {
            ev.put("token", token);
            for (int i = 0; i < urls.length(); i++) {
                File part = lib.newPdfFile();
                try {
                    int got = get(urls.getString(i), part, userAgent, null, progress(lib, token));
                    if (got == GOT_PDF) {
                        succeed(context, ev, part, displayName, new URL(urls.getString(i)).getHost());
                        lib.post(ev);
                        return;
                    }
                    part.delete();
                    if (got == GOT_CHECK && checkUrl == null) checkUrl = urls.getString(i);
                    else why = "The article's sites offered a web page, not a PDF. It may need a subscription.";
                } catch (Throwable t) {
                    part.delete();
                }
            }
            ev.put("ok", false);
            ev.put("message", why);
            if (checkUrl != null) ev.put("checkUrl", checkUrl);
        } catch (Throwable t) {
            try {
                ev.put("ok", false);
                ev.put("message", "The download failed.");
            } catch (Exception ignored) {
                // constant keys
            }
        }
        lib.post(ev);
    }

    /** Fills a success event for a downloaded file and puts the copy in the save folder. */
    static void succeed(Context context, JSONObject ev, File file, String displayName, String from) throws Exception {
        ev.put("ok", true);
        ev.put("file", file.getName());
        ev.put("size", file.length());
        ev.put("from", from);
        String problem = saveCopy(context, file, displayName);
        ev.put("savedTo", problem == null ? folderLabel(context) : "");
        if (problem != null) ev.put("saveProblem", problem);
    }

    /**
     * Downloads one address to out, following redirects. cookies: for a URL, the cookies to send (from the in-app
     * browser after it passed a check), or null.
     */
    static int get(String address, File out, String userAgent, java.util.Map<String, String> cookies) throws IOException {
        return get(address, out, userAgent, cookies, null);
    }

    /** Told how far a download has come: bytes so far, and the size when the server gives it (else -1). */
    interface Progress {
        void at(long done, long total);
    }

    /** Posts "dlprogress" events for a download, at most a few times a second, so its PDF button can fill up. */
    static Progress progress(final Library lib, final String token) {
        return new Progress() {
            long last = 0;
            @Override
            public void at(long done, long total) {
                long now = System.currentTimeMillis();
                if (now - last < 250 && (total <= 0 || done < total)) return;
                last = now;
                try {
                    lib.post(Library.event("dlprogress").put("token", token).put("done", done).put("total", total));
                } catch (Exception ignored) {
                    // progress is only a nicety
                }
            }
        };
    }

    /** Counts the bytes read through it. */
    static final class Counting extends java.io.FilterInputStream {
        private final Progress progress;
        private final long total;
        private long done = 0;

        Counting(InputStream in, Progress progress, long total) {
            super(in);
            this.progress = progress;
            this.total = total;
        }

        @Override
        public int read() throws IOException {
            int b = super.read();
            if (b >= 0) tick(1);
            return b;
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            int n = super.read(b, off, len);
            if (n > 0) tick(n);
            return n;
        }

        private void tick(long n) {
            done += n;
            if (progress != null) progress.at(done, total);
        }
    }

    static int get(String address, File out, String userAgent, java.util.Map<String, String> cookies, Progress progress) throws IOException {
        String url = address;
        for (int hop = 0; hop < 8; hop++) {
            if (url.startsWith("http://")) url = "https://" + url.substring(7);
            URL u = new URL(url);
            if (!"https".equals(u.getProtocol())) return GOT_PAGE;
            HttpURLConnection c = (HttpURLConnection) u.openConnection();
            InputStream in = null;
            try {
                c.setInstanceFollowRedirects(false);
                c.setConnectTimeout(15000);
                c.setReadTimeout(30000);
                c.setRequestProperty("User-Agent", userAgent);
                c.setRequestProperty("Accept", "application/pdf,*/*;q=0.8");
                if (cookies != null) {
                    String ck = android.webkit.CookieManager.getInstance().getCookie(url);
                    if (ck != null && !ck.isEmpty()) c.setRequestProperty("Cookie", ck);
                }
                int status = c.getResponseCode();
                if (status >= 300 && status < 400) {
                    String loc = c.getHeaderField("Location");
                    if (loc == null) return GOT_PAGE;
                    url = new URL(u, loc).toString();
                    continue;
                }
                if (status != 200) {
                    boolean check = "challenge".equalsIgnoreCase(String.valueOf(c.getHeaderField("cf-mitigated")))
                            || ((status == 403 || status == 503) && String.valueOf(c.getHeaderField("Server")).toLowerCase(java.util.Locale.ROOT).contains("cloudflare"));
                    return check ? GOT_CHECK : GOT_PAGE;
                }
                in = new BufferedInputStream(c.getInputStream(), 1 << 16);
                in.mark(2048);
                byte[] head = new byte[1024];
                int n = 0, r;
                while (n < head.length && (r = in.read(head, n, head.length - n)) > 0) n += r;
                in.reset();
                boolean pdf = false;
                for (int i = 0; i + 4 < n && !pdf; i++) {
                    pdf = head[i] == '%' && head[i + 1] == 'P' && head[i + 2] == 'D' && head[i + 3] == 'F' && head[i + 4] == '-';
                }
                if (!pdf) return GOT_PAGE;
                InputStream body = progress == null ? in : new Counting(in, progress, c.getContentLengthLong());
                return Ingest.copy(body, out, MAX_BYTES) > 0 ? GOT_PDF : GOT_PAGE;
            } finally {
                Ingest.close(in);
                c.disconnect();
            }
        }
        return GOT_PAGE;
    }
}
