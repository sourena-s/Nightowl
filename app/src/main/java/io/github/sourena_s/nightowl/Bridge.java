package io.github.sourena_s.nightowl;

import android.database.Cursor;
import android.database.sqlite.SQLiteCursor;
import android.database.sqlite.SQLiteCursorDriver;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteProgram;
import android.database.sqlite.SQLiteQuery;
import android.database.sqlite.SQLiteStatement;
import android.net.Uri;
import android.webkit.JavascriptInterface;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * The methods the web layer can call (window.Android). Everything is strings and JSON.
 * These run on the WebView's bridge thread, never the main thread; anything that touches the
 * screen is handed to the activity. web-tests/mock-bridge.js mirrors this class for testing.
 */
final class Bridge {

    private static final String[] LOOKUP_HOSTS = { "doi.org", "dx.doi.org", "api.crossref.org", "api.datacite.org", "eutils.ncbi.nlm.nih.gov",
        "www.ebi.ac.uk", "export.arxiv.org", "api.unpaywall.org", "api.biorxiv.org", "api.openalex.org" };
    private static final long MAX_AI_PDF = 15L * 1024 * 1024;
    private static final String AI_HOST = "googleapis.com";
    private static final int MAX_RESPONSE_BYTES = 8 * 1024 * 1024;

    private final MainActivity activity;
    private final Library lib;
    private final ExecutorService network = Executors.newFixedThreadPool(2);
    private final ExecutorService io = Executors.newSingleThreadExecutor();   // the library file, one write at a time

    Bridge(MainActivity activity) {
        this.activity = activity;
        this.lib = Library.get(activity);
    }

    void shutdown() {
        network.shutdown();
        io.shutdown();
    }

    private static String fail(Throwable t) {
        String message = t.getMessage();
        if (message == null || message.isEmpty()) message = t.getClass().getSimpleName();
        try {
            return new JSONObject().put("error", message).toString();
        } catch (JSONException e) {
            return "{\"error\":\"failed\"}";
        }
    }

    private static final String OK = "{\"ok\":true}";

    // ------------------------------------------------------------------ database

    private static JSONArray parseArgs(String json) throws JSONException {
        return json == null || json.isEmpty() ? new JSONArray() : new JSONArray(json);
    }

    /** Binds with the JSON value's own type, so numbers stay numbers. */
    private static void bind(SQLiteProgram program, JSONArray args) throws JSONException {
        for (int i = 0; i < args.length(); i++) {
            Object v = args.get(i);
            int at = i + 1;
            if (v == null || v == JSONObject.NULL) {
                program.bindNull(at);
            } else if (v instanceof Boolean) {
                program.bindLong(at, ((Boolean) v).booleanValue() ? 1 : 0);
            } else if (v instanceof Integer || v instanceof Long) {
                program.bindLong(at, ((Number) v).longValue());
            } else if (v instanceof Number) {
                double d = ((Number) v).doubleValue();
                if (d == Math.rint(d) && Math.abs(d) < 9.0e15) program.bindLong(at, (long) d);
                else program.bindDouble(at, d);
            } else {
                program.bindString(at, v.toString());
            }
        }
    }

    @JavascriptInterface
    public String dbQuery(String sql, String argsJson) {
        Cursor c = null;
        try {
            final JSONArray args = parseArgs(argsJson);
            c = lib.db().rawQueryWithFactory(new SQLiteDatabase.CursorFactory() {
                @Override
                public Cursor newCursor(SQLiteDatabase db, SQLiteCursorDriver driver, String editTable, SQLiteQuery query) {
                    try {
                        bind(query, args);
                    } catch (JSONException e) {
                        throw new IllegalArgumentException(e.getMessage());
                    }
                    return new SQLiteCursor(driver, editTable, query);
                }
            }, sql, null, null);
            JSONArray rows = new JSONArray();
            String[] names = c.getColumnNames();
            while (c.moveToNext()) {
                JSONObject row = new JSONObject();
                for (int i = 0; i < names.length; i++) {
                    switch (c.getType(i)) {
                        case Cursor.FIELD_TYPE_INTEGER:
                            row.put(names[i], c.getLong(i));
                            break;
                        case Cursor.FIELD_TYPE_FLOAT:
                            row.put(names[i], c.getDouble(i));
                            break;
                        case Cursor.FIELD_TYPE_STRING:
                            row.put(names[i], c.getString(i));
                            break;
                        case Cursor.FIELD_TYPE_NULL:
                            row.put(names[i], JSONObject.NULL);
                            break;
                        default:
                            break;
                    }
                }
                rows.put(row);
            }
            return new JSONObject().put("rows", rows).toString();
        } catch (Throwable t) {
            return fail(t);
        } finally {
            if (c != null) c.close();
        }
    }

    private static JSONObject run(SQLiteDatabase db, String sql, JSONArray args) throws JSONException {
        String head = sql.trim();
        head = (head.length() > 7 ? head.substring(0, 7) : head).toUpperCase(Locale.ROOT);
        JSONObject out = new JSONObject();
        SQLiteStatement st = db.compileStatement(sql);
        try {
            bind(st, args);
            if (head.startsWith("INSERT") || head.startsWith("REPLACE")) {
                long id = st.executeInsert();
                out.put("changes", id == -1 ? 0 : 1);
                out.put("lastId", id);
            } else if (head.startsWith("UPDATE") || head.startsWith("DELETE")) {
                out.put("changes", st.executeUpdateDelete());
                out.put("lastId", 0);
            } else {
                st.execute();
                out.put("changes", 0);
                out.put("lastId", 0);
            }
        } finally {
            st.close();
        }
        return out;
    }

    @JavascriptInterface
    public String dbExec(String sql, String argsJson) {
        try {
            return run(lib.db(), sql, parseArgs(argsJson)).toString();
        } catch (Throwable t) {
            return fail(t);
        }
    }

    /** [{ sql, args }] in one transaction: all of it happens or none of it. */
    @JavascriptInterface
    public String dbBatch(String statementsJson) {
        SQLiteDatabase db = lib.db();
        boolean begun = false;
        try {
            JSONArray stmts = new JSONArray(statementsJson);
            JSONArray results = new JSONArray();
            db.beginTransaction();
            begun = true;
            for (int i = 0; i < stmts.length(); i++) {
                JSONObject s = stmts.getJSONObject(i);
                JSONArray args = s.optJSONArray("args");
                results.put(run(db, s.getString("sql"), args == null ? new JSONArray() : args));
            }
            db.setTransactionSuccessful();
            return new JSONObject().put("results", results).toString();
        } catch (Throwable t) {
            return fail(t);
        } finally {
            if (begun) {
                try {
                    db.endTransaction();
                } catch (Throwable ignored) {
                    // the failure above is what gets reported
                }
            }
        }
    }

    // ------------------------------------------------------------------ events and state

    @JavascriptInterface
    public String takeEvents() {
        return lib.takeEvents();
    }

    @JavascriptInterface
    public String info() {
        return activity.info();
    }

    @JavascriptInterface
    public void setChrome(String colour, boolean dark) {
        activity.setChrome(colour, dark);
    }

    @JavascriptInterface
    public void toast(String message) {
        activity.toast(message);
    }

    // ------------------------------------------------------------------ files

    @JavascriptInterface
    public void pickImport() {
        activity.pick(MainActivity.REQ_IMPORT, null);
    }

    @JavascriptInterface
    public void pickPdf(String token) {
        activity.pick(MainActivity.REQ_PDF, token);
    }

    @JavascriptInterface
    public void localAiFindFolder() {
        activity.pickModelFolder();
    }

    /** Import papers from a folder of PDFs; answers with "folderscan" and "folderpdfs" events (see FolderScan). */
    @JavascriptInterface
    public void pickPdfFolder() {
        activity.pickPdfFolder();
    }

    @JavascriptInterface
    public void pickLibraryCopy() {
        activity.pick(MainActivity.REQ_KEEPER, null);
    }

    @JavascriptInterface
    public void pickRestore() {
        activity.pick(MainActivity.REQ_RESTORE, null);
    }

    @JavascriptInterface
    public String openPdf(String file, String displayName) {
        File f = lib.pdfFile(file);
        if (f == null || !f.isFile()) return fail(new IOException("The PDF file is missing."));
        activity.viewPdf(PdfProvider.uriFor(activity.authority(), f.getName(), displayName));
        return OK;
    }

    @JavascriptInterface
    public String sharePdf(String file, String displayName) {
        File f = lib.pdfFile(file);
        if (f == null || !f.isFile()) return fail(new IOException("The PDF file is missing."));
        activity.sharePdf(PdfProvider.uriFor(activity.authority(), f.getName(), displayName));
        return OK;
    }

    @JavascriptInterface
    public String deleteFile(String file) {
        File f = lib.pdfFile(file);
        if (f != null && f.isFile()) f.delete();
        return OK;
    }

    @JavascriptInterface
    public String listFiles() {
        try {
            JSONArray list = new JSONArray();
            File[] files = lib.pdfDir().listFiles();
            if (files != null) {
                for (File f : files) {
                    if (!f.isFile()) continue;
                    list.put(new JSONObject().put("name", f.getName()).put("size", f.length()).put("modified", f.lastModified()));
                }
            }
            return new JSONObject().put("files", list).toString();
        } catch (Throwable t) {
            return fail(t);
        }
    }

    // ------------------------------------------------------------------ sharing and saving

    @JavascriptInterface
    public void shareText(String subject, String text) {
        activity.shareText(subject, text);
    }

    @JavascriptInterface
    public void copyText(String text) {
        activity.copyText(text);
    }

    @JavascriptInterface
    public void saveText(String suggestedName, String mime, String text) {
        activity.saveAs(MainActivity.REQ_SAVE_TEXT, suggestedName, mime, text);
    }

    @JavascriptInterface
    public void backup(String suggestedName, String libraryJson) {
        activity.saveAs(MainActivity.REQ_SAVE_BACKUP, suggestedName, "application/zip", libraryJson);
    }

    @JavascriptInterface
    public void openUrl(String url) {
        activity.openUrl(url);
    }

    // ------------------------------------------------------------------ online lookup

    private static boolean lookupHost(String host) {
        if (host == null) return false;
        for (String h : LOOKUP_HOSTS) {
            if (h.equalsIgnoreCase(host)) return true;
        }
        return false;
    }

    /** GET a lookup service; the answer arrives later as an "http" event carrying the same id. */
    @JavascriptInterface
    public void httpGet(String id, String url, String accept) {
        request(id, "GET", url, accept, null, null, false);
    }

    /** POST to the Gemini API with the owner's key (tag suggestions). Answer: an "http" event with the same id. */
    @JavascriptInterface
    public void aiPost(String id, String url, String key, String body) {
        request(id, "POST", url, "application/json", key, body == null ? "" : body, true);
    }

    @JavascriptInterface
    public void aiGet(String id, String url, String key) {
        request(id, "GET", url, "application/json", key, null, true);
    }

    /**
     * Small secrets (the Gemini API key) in app-private preferences. Unlike the database these are left
     * out of every backup (see res/xml/*_rules.xml), so the key never leaves the phone.
     */
    @JavascriptInterface
    public String secretGet(String name) {
        try {
            String v = activity.getSharedPreferences("secrets", android.content.Context.MODE_PRIVATE).getString("s_" + name, "");
            return new JSONObject().put("value", v == null ? "" : v).toString();
        } catch (Throwable t) {
            return fail(t);
        }
    }

    @JavascriptInterface
    public void secretSet(String name, String value) {
        android.content.SharedPreferences.Editor e = activity.getSharedPreferences("secrets", android.content.Context.MODE_PRIVATE).edit();
        if (value == null || value.isEmpty()) e.remove("s_" + name); else e.putString("s_" + name, value);
        e.apply();
    }

    /**
     * Sends a stored PDF itself to Gemini with a prompt (summaries). Returns an error at once if the file is too
     * large to send, so the page can fall back to the abstract; otherwise the answer arrives as an "http" event.
     */
    @JavascriptInterface
    public String aiPostPdf(String id, String url, String key, String prompt, String file) {
        try {
            File f = lib.pdfFile(file);
            if (f == null || !f.isFile()) return fail(new IOException("missing"));
            if (f.length() > MAX_AI_PDF) return fail(new IOException("too large"));
            byte[] data = new byte[(int) f.length()];
            java.io.DataInputStream in = new java.io.DataInputStream(new java.io.FileInputStream(f));
            try {
                in.readFully(data);
            } finally {
                Ingest.close(in);
            }
            String b64 = android.util.Base64.encodeToString(data, android.util.Base64.NO_WRAP);
            JSONObject pdf = new JSONObject().put("inlineData", new JSONObject().put("mimeType", "application/pdf").put("data", b64));
            JSONObject text = new JSONObject().put("text", prompt);
            String body = new JSONObject().put("contents", new JSONArray().put(new JSONObject().put("parts", new JSONArray().put(pdf).put(text)))).toString();
            request(id, "POST", url, "application/json", key, body, true);
            return OK;
        } catch (Throwable t) {
            return fail(t);
        }
    }

    // ------------------------------------------------------------------ following, scanning

    @JavascriptInterface
    public void checkFeed(final boolean force) {
        final String agent = "Nightowl/" + activity.versionName() + " (Android reference manager)";
        network.execute(new Runnable() {
            @Override
            public void run() {
                JSONObject ev = Library.event("feed");
                try {
                    ev.put("added", Feed.check(activity.getApplicationContext(), force, agent));
                    if (Feed.quota) ev.put("quota", true);
                } catch (Throwable t) {
                    try {
                        ev.put("added", 0).put("error", true);
                    } catch (JSONException ignored) {
                        // constant keys
                    }
                }
                lib.post(ev);
            }
        });
    }

    // ------------------------------------------------------------------ the library kept in Download/Nightowl

    @JavascriptInterface
    public String dataFolderInfo() {
        return DataFolder.info(activity.getApplicationContext()).toString();
    }

    @JavascriptInterface
    public void pickDataFolder() {
        activity.pickDataFolder();
    }

    /** Writes nightowl-library.json (in the background) and copies PDFs not there yet into pdf/. */
    @JavascriptInterface
    public void saveData(final String json, final String pdfsJson) {
        io.execute(new Runnable() {
            @Override
            public void run() {
                android.content.Context c = activity.getApplicationContext();
                String problem = DataFolder.save(c, json);
                try {
                    if (pdfsJson != null && !pdfsJson.isEmpty()) DataFolder.keepPdfs(c, new JSONArray(pdfsJson));
                } catch (JSONException ignored) {
                    // no PDFs to keep
                }
                JSONObject ev = Library.event("datasaved");
                try {
                    ev.put("ok", problem == null);
                    if (problem != null) ev.put("message", problem);
                } catch (JSONException ignored) {
                    // constant keys
                }
                lib.post(ev);
            }
        });
    }

    @JavascriptInterface
    public void loadData() {
        io.execute(new Runnable() {
            @Override
            public void run() { DataFolder.load(activity.getApplicationContext()); }
        });
    }

    @JavascriptInterface
    public void takePdfs(final String itemsJson) {
        io.execute(new Runnable() {
            @Override
            public void run() {
                try {
                    DataFolder.takePdfs(activity.getApplicationContext(), new JSONArray(itemsJson));
                } catch (JSONException ignored) {
                    // nothing to take
                }
            }
        });
    }

    /** Scrolling back in the Public library: the next 100 papers before the oldest found, for every follow. */
    @JavascriptInterface
    public void feedMore() {
        final String agent = "Nightowl/" + activity.versionName() + " (Android reference manager)";
        network.execute(new Runnable() {
            @Override
            public void run() {
                JSONObject ev = Library.event("feedmore");
                try {
                    ev.put("added", Feed.more(activity.getApplicationContext(), agent));
                    if (Feed.quota) ev.put("quota", true);
                } catch (Throwable t) {
                    try {
                        ev.put("added", 0).put("error", true);
                    } catch (JSONException ignored) {
                        // constant keys
                    }
                }
                lib.post(ev);
            }
        });
    }

    @JavascriptInterface
    public void scheduleFeed(boolean on) {
        FeedJob.schedule(activity.getApplicationContext(), on);
        if (on) activity.requestNotifications();
    }

    @JavascriptInterface
    public void takePhoto() {
        activity.takePhoto();
    }

    /** A profile photo; arrives as a "photo" event with a JPEG data URL for the page to crop. */
    @JavascriptInterface
    public void pickPhoto() {
        activity.pick(MainActivity.REQ_PHOTO, null);
    }

    @JavascriptInterface
    public void pickImage() {
        activity.pick(MainActivity.REQ_IMAGE, null);
    }

    /** Text of a stored PDF's first pages, where the phone can provide it (see PdfPages); otherwise empty. */
    @JavascriptInterface
    public String pdfText(String file) {
        try {
            String text = "";
            File f = lib.pdfFile(file);
            if (f != null && f.isFile() && android.os.Build.VERSION.SDK_INT >= 31) {
                text = PdfPages.firstPages(f, 3, false);
                if (text.length() > 12000) text = text.substring(0, 12000);
            }
            return new JSONObject().put("text", text).toString();
        } catch (Throwable t) {
            return "{\"text\":\"\"}";
        }
    }

    private void request(final String id, final String method, final String url, final String accept,
                         final String apiKey, final String body, final boolean ai) {
        network.execute(new Runnable() {
            @Override
            public void run() {
                JSONObject ev = Library.event("http");
                HttpURLConnection c = null;
                InputStream in = null;
                try {
                    ev.put("id", id);
                    URL u = new URL(url);
                    // AI requests go to whichever service the owner configured with their own key
                    boolean allowed = ai || lookupHost(u.getHost());
                    if (!"https".equals(u.getProtocol()) || !allowed) throw new IOException("Address not allowed");
                    c = (HttpURLConnection) u.openConnection();
                    c.setConnectTimeout(15000);
                    c.setReadTimeout(ai ? 75000 : 25000);
                    c.setInstanceFollowRedirects(!ai);
                    c.setRequestProperty("User-Agent", "Nightowl/" + activity.versionName() + " (Android reference manager)");
                    if (accept != null && !accept.isEmpty()) c.setRequestProperty("Accept", accept);
                    if (ai && apiKey != null && !apiKey.isEmpty()) {
                        if (u.getHost().toLowerCase(java.util.Locale.ROOT).endsWith(AI_HOST)) c.setRequestProperty("x-goog-api-key", apiKey);
                        else c.setRequestProperty("Authorization", "Bearer " + apiKey);
                    }
                    if ("POST".equals(method)) {
                        byte[] payload = body.getBytes(StandardCharsets.UTF_8);
                        c.setRequestMethod("POST");
                        c.setDoOutput(true);
                        c.setFixedLengthStreamingMode(payload.length);
                        c.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                        OutputStream out = c.getOutputStream();
                        try {
                            out.write(payload);
                        } finally {
                            Ingest.close(out);
                        }
                    }
                    int status = c.getResponseCode();
                    in = status >= 400 ? c.getErrorStream() : c.getInputStream();
                    String text = "";
                    if (in != null) {
                        byte[] data = Ingest.readAll(in, MAX_RESPONSE_BYTES);
                        if (data != null) text = new String(data, StandardCharsets.UTF_8);
                    }
                    ev.put("status", status);
                    ev.put("body", text);
                } catch (Throwable t) {
                    try {
                        ev.put("status", 0);
                        ev.put("error", String.valueOf(t.getMessage()));
                    } catch (JSONException ignored) {
                        // constant keys
                    }
                } finally {
                    Ingest.close(in);
                    if (c != null) c.disconnect();
                }
                lib.post(ev);
            }
        });
    }

    // ------------------------------------------------------------------ language models on the phone (see LocalAi)

    @JavascriptInterface
    public String localAiStatus() {
        try {
            return LocalAi.status(activity.getApplicationContext()).toString();
        } catch (Throwable t) {
            return fail(t);
        }
    }

    /** Progress, then "done" or "failed", arrive as "localai" events. */
    @JavascriptInterface
    public void localAiDownload(final String id) {
        new Thread(new Runnable() {
            @Override
            public void run() {
                LocalAi.download(activity.getApplicationContext(), id);
            }
        }, "model-download").start();
    }

    /** Adds a GGUF model from a link; the result arrives as a "localai" event of kind "added" or "failed". */
    @JavascriptInterface
    public void localAiAdd(final String link) {
        new Thread(new Runnable() {
            @Override
            public void run() {
                JSONObject ev = Library.event("localai");
                try {
                    JSONObject m = LocalAi.addCustom(activity.getApplicationContext(), link);
                    ev.put("kind", "added").put("model", m.optString("id")).put("name", m.optString("name"));
                } catch (Throwable t) {
                    try { ev.put("kind", "failed").put("model", "").put("message", t.getMessage() == null ? "Could not add that model." : t.getMessage()); } catch (Exception ignored) { /* constant keys */ }
                }
                Library.get(activity.getApplicationContext()).post(ev);
            }
        }, "model-add").start();
    }

    @JavascriptInterface
    public void localAiCancel() {
        LocalAi.cancel();
    }

    @JavascriptInterface
    public boolean localAiDelete(String id) {
        return LocalAi.delete(activity.getApplicationContext(), id);
    }

    /** The answer arrives as a "localai" event of kind "result" with the same id. */
    @JavascriptInterface
    public void localAiRun(final String reqId, final String model, final String prompt) {
        new Thread(new Runnable() {
            @Override
            public void run() {
                JSONObject ev = Library.event("localai");
                try {
                    ev.put("kind", "result").put("id", reqId);
                    String text = LocalAi.run(activity.getApplicationContext(), model, prompt);
                    ev.put("ok", true).put("text", text == null ? "" : text);
                } catch (Throwable t) {
                    try {
                        ev.put("ok", false).put("message", t.getMessage() == null ? t.getClass().getSimpleName() : t.getMessage());
                    } catch (JSONException ignored) {
                        // constant keys
                    }
                }
                lib.post(ev);
            }
        }, "model-run").start();
    }

    // ------------------------------------------------------------------ the Nightowl network (see Cloud)

    @JavascriptInterface
    public String cloudState() {
        try {
            return Cloud.state(activity.getApplicationContext()).toString();
        } catch (Throwable t) {
            return fail(t);
        }
    }

    /** A call to the network; the answer arrives as a "cloud" event with the same id, status and body. */
    @JavascriptInterface
    public void cloudCall(final String id, final String method, final String path, final String body, final boolean auth) {
        network.execute(new Runnable() {
            @Override
            public void run() {
                postCloud(id, Cloud.call(activity.getApplicationContext(), method, path, body == null || body.isEmpty() ? null : body, auth));
            }
        });
    }

    @JavascriptInterface
    public void cloudVerify(final String id, final String email, final String code) {
        network.execute(new Runnable() {
            @Override
            public void run() {
                postCloud(id, Cloud.verify(activity.getApplicationContext(), email, code));
            }
        });
    }

    @JavascriptInterface
    public void cloudSignOut(final String id) {
        CloudJob.schedule(activity.getApplicationContext(), false);
        network.execute(new Runnable() {
            @Override
            public void run() {
                Cloud.signOut(activity.getApplicationContext());
                postCloud(id, new Cloud.Reply(200, "{}"));
            }
        });
    }

    /** Background checks for followers and messages, while signed in as a member. */
    @JavascriptInterface
    public void cloudSchedule(boolean on) {
        CloudJob.schedule(activity.getApplicationContext(), on);
        if (on) activity.requestNotifications();
    }

    @JavascriptInterface
    public void cloudSeen(String serverTime) {
        Cloud.seen(activity.getApplicationContext(), serverTime);
    }

    @JavascriptInterface
    public void cloudConfig(String url, String key) {
        CloudJob.schedule(activity.getApplicationContext(), false);
        Cloud.setConfig(activity.getApplicationContext(), url, key);
    }

    private void postCloud(String id, Cloud.Reply r) {
        try {
            lib.post(Library.event("cloud").put("id", id).put("status", r.status).put("body", r.body));
        } catch (JSONException ignored) {
            // constant keys
        }
    }

    // ------------------------------------------------------------------ downloading PDFs

    /** Tries the addresses in order; the result arrives as a "download" event carrying the token. */
    @JavascriptInterface
    public void downloadPdf(final String token, String urlsJson, final String displayName) {
        final JSONArray urls;
        try {
            urls = new JSONArray(urlsJson);
        } catch (JSONException e) {
            return;
        }
        final String agent = "Mozilla/5.0 (Linux; Android " + android.os.Build.VERSION.RELEASE + ") Nightowl/" + activity.versionName();
        network.execute(new Runnable() {
            @Override
            public void run() {
                Downloads.fetch(activity.getApplicationContext(), token, urls, displayName, agent);
            }
        });
    }

    /** Fetch a PDF through the in-app browser, for sites that put a bot check in front of downloads. */
    @JavascriptInterface
    public void fetchInBrowser(String token, String url, String displayName) {
        if (!isWebUrl(url)) return;
        activity.startActivity(new android.content.Intent(activity, FetchActivity.class)
                .putExtra(FetchActivity.EXTRA_URL, url).putExtra(FetchActivity.EXTRA_TOKEN, token).putExtra(FetchActivity.EXTRA_NAME, displayName));
    }

    @JavascriptInterface
    public String folderInfo() {
        try {
            return new JSONObject().put("label", Downloads.folderLabel(activity)).put("custom", Downloads.customFolder(activity))
                    .put("needsPermission", Downloads.needsPermission(activity)).toString();
        } catch (JSONException e) {
            return "{}";
        }
    }

    @JavascriptInterface
    public void pickFolder() {
        activity.pickFolder();
    }

    @JavascriptInterface
    public void resetFolder() {
        Downloads.resetFolder(activity);
    }

    @JavascriptInterface
    public void requestStorage() {
        activity.requestStorage();
    }

    /** Used by MainActivity when it parses the address of a link to open. */
    static boolean isWebUrl(String url) {
        if (url == null) return false;
        Uri u = Uri.parse(url);
        String scheme = u.getScheme();
        return ("https".equalsIgnoreCase(scheme) || "http".equalsIgnoreCase(scheme)) && u.getHost() != null;
    }
}
