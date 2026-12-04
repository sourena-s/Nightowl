package io.github.sourena_s.nightowl;

import android.app.ActivityManager;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.database.Cursor;
import android.os.StatFs;

import com.google.mediapipe.tasks.genai.llminference.LlmInference;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Arrays;

/**
 * Language models that run on the phone itself (Gemma, through MediaPipe's LLM Inference). A model is downloaded
 * once from Hugging Face into Download/Nightowl (so it survives deleting the app), then used offline for tags and summaries.
 * Gemma's files are gated behind its licence: the user accepts it on Hugging Face and gives the app an access
 * token, which is sent to huggingface.co only (never to the download servers it redirects to).
 */
final class LocalAi {

    static final class Model {
        final String id, name, file, url, page, size, note;
        final long bytes;
        final int ramGb;
        final boolean gated;    // Hugging Face asks for the licence to be accepted and a token
        final boolean litertlm; // a .litertlm file, run by LiteRT-LM
        final boolean gguf;     // a .gguf file, run by llama.cpp; otherwise a .task file, run by MediaPipe
        boolean custom;         // added by the person from a link

        Model(String id, String name, String repo, String file, long bytes, String size, int ramGb, String note) {
            this.gated = repo.toLowerCase(java.util.Locale.ROOT).contains("gemma");
            this.litertlm = file.endsWith(".litertlm");
            this.gguf = file.toLowerCase(java.util.Locale.ROOT).endsWith(".gguf");
            this.id = id;
            this.name = name;
            this.file = file;
            this.page = "https://huggingface.co/" + repo;
            this.url = this.page + "/resolve/main/" + file;
            this.bytes = bytes;
            this.size = size;
            this.ramGb = ramGb;
            this.note = note;
        }
    }

    static final Model[] MODELS = {
        new Model("gemma3-270m", "Gemma 3 270M", "litert-community/gemma-3-270m-it", "gemma3-270m-it-q8.task",
                304L * 1024 * 1024, "about 300 MB", 3, "Fastest and smallest. Good for tags; summaries are rough."),
        new Model("gemma3-1b", "Gemma 3 1B", "litert-community/Gemma3-1B-IT", "gemma3-1b-it-int4.task",
                555L * 1024 * 1024, "about 550 MB", 4, "Recommended: tags and short summaries of abstracts."),
        new Model("gemma3n-e2b", "Gemma 3n E2B", "google/gemma-3n-E2B-it-litert-preview", "gemma-3n-E2B-it-int4.task",
                3136L * 1024 * 1024, "about 3 GB", 8, "Best quality. Needs a phone with plenty of memory."),
            // Qwen: no licence step and no token
        new Model("qwen25-0.5b", "Qwen 2.5 0.5B", "litert-community/Qwen2.5-0.5B-Instruct", "Qwen2.5-0.5B-Instruct_multi-prefill-seq_q8_ekv1280.task",
                546660344L, "about 550 MB", 3, "Small and quick. Fine for tags."),
        new Model("qwen25-1.5b", "Qwen 2.5 1.5B", "litert-community/Qwen2.5-1.5B-Instruct", "Qwen2.5-1.5B-Instruct_multi-prefill-seq_q8_ekv4096.task",
                1598556720L, "about 1.6 GB", 4, "Better tags and summaries; slower."),
        new Model("qwen3-0.6b", "Qwen 3 0.6B", "litert-community/Qwen3-0.6B", "Qwen3-0.6B.litertlm",
                613722264L, "about 610 MB", 3, "Newer small Qwen. Good for tags."),
        new Model("qwen3-1.7b", "Qwen 3 1.7B", "litert-community/Qwen3-1.7B", "Qwen3-1.7B_dynamic_wi4b32_afp32.litertlm",
                977184032L, "about 980 MB", 4, "Good balance of quality and speed."),
        new Model("qwen35-0.8b", "Qwen 3.5 0.8B", "litert-community/Qwen3.5-0.8B", "Qwen3.5-0.8B_int8.litertlm",
                963184864L, "about 960 MB", 4, "Newest small Qwen."),
        new Model("qwen35-2b", "Qwen 3.5 2B", "litert-community/Qwen3.5-2B", "Qwen3.5-2B_int8.litertlm",
                2116592816L, "about 2.1 GB", 6, "Newest Qwen; strong summaries on a recent phone."),
        new Model("defiant-fable-9b", "Qwen 3.5 9B The Defiant Fable (uncensored)", "mradermacher/Qwen3.5-9B-The-Defiant-Fable-Uncensored-Heretic-NEO-IMATRIX-MAX-MTP-i1-GGUF",
                "Qwen3.5-9B-The-Defiant-Fable-Uncensored-Heretic-NEO-IMATRIX-MAX-MTP.i1-IQ4_XS.gguf",
                5326418624L, "about 5.3 GB", 12, "GGUF, run by llama.cpp. Needs a phone with 12 GB of memory; a few words a second."),
        new Model("qwen3-4b", "Qwen 3 4B Instruct", "litert-community/Qwen3-4B-Instruct-2507", "qwen3_4b_instruct_2507_mixed_int4.litertlm",
                2659057664L, "about 2.7 GB", 8, "Best quality here; needs a phone with 8 GB of memory and is slow."),
    };

    /** Prompt plus answer, in tokens. */
    private static final int MAX_TOKENS = 2048;

    private static volatile String downloading = null;
    private static volatile long done = 0, total = 0;
    private static volatile boolean cancel = false;
    private static LlmInference engine = null;                                    // .task models
    private static com.google.ai.edge.litertlm.Engine lmEngine = null;            // .litertlm models
    private static String engineModel = null;

    private LocalAi() {
    }

    private static volatile java.util.List<Model> custom = null;

    /** Models added from a link (any GGUF file on Hugging Face), kept in preferences. */
    static synchronized java.util.List<Model> custom(Context c) {
        if (custom != null) return custom;
        java.util.List<Model> out = new java.util.ArrayList<>();
        try {
            JSONArray a = new JSONArray(c.getSharedPreferences("localai", Context.MODE_PRIVATE).getString("custom", "[]"));
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.getJSONObject(i);
                Model m = new Model(o.getString("id"), o.getString("name"), o.getString("repo"), o.getString("file"),
                        o.optLong("bytes", 0), size(o.optLong("bytes", 0)), (int) Math.max(3, Math.ceil(o.optLong("bytes", 0) * 1.3 / 1073741824.0) + 1),
                        "Added from a link. GGUF, run by llama.cpp.");
                m.custom = true;
                out.add(m);
            }
        } catch (JSONException e) {
            // nothing stored
        }
        custom = out;
        return out;
    }

    static java.util.List<Model> all(Context c) {
        java.util.List<Model> out = new java.util.ArrayList<>(Arrays.asList(MODELS));
        out.addAll(custom(c));
        return out;
    }

    static Model find(Context c, String id) {
        for (Model m : all(c)) if (m.id.equals(id)) return m;
        return null;
    }

    static String size(long bytes) {
        if (bytes <= 0) return "size unknown";
        return bytes >= 1073741824L ? String.format(java.util.Locale.ROOT, "about %.1f GB", bytes / 1073741824.0) : "about " + Math.round(bytes / 1048576.0) + " MB";
    }

    /**
     * Adds a GGUF model from a Hugging Face link (a file page or a download link). Asks Hugging Face for the size.
     * Returns the model as JSON, or throws with a readable message.
     */
    static JSONObject addCustom(Context c, String link) throws Exception {
        java.util.regex.Matcher mt = java.util.regex.Pattern.compile("^https://huggingface\\.co/([\\w.-]+/[\\w.-]+)/(?:resolve|blob)/([\\w.-]+)/(.+\\.gguf)(?:\\?.*)?$",
                java.util.regex.Pattern.CASE_INSENSITIVE).matcher(link.trim());
        if (!mt.find()) throw new Exception("Paste the link of a .gguf file on huggingface.co (open the file on the model's page and copy its address).");
        String repo = mt.group(1), file = java.net.URLDecoder.decode(mt.group(3), "UTF-8");
        if (!"main".equals(mt.group(2))) throw new Exception("Use a link to the main branch of the model.");
        if (file.contains("/")) throw new Exception("Files inside folders are not supported yet.");
        if (file.toLowerCase(java.util.Locale.ROOT).startsWith("mmproj")) throw new Exception("That is an image add-on, not a model. Pick the main .gguf file.");
        long bytes = 0;
        try {
            HttpURLConnection h = (HttpURLConnection) new URL("https://huggingface.co/api/models/" + repo + "?blobs=true").openConnection();
            h.setConnectTimeout(15000);
            h.setReadTimeout(20000);
            if (h.getResponseCode() == 200) {
                java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream();
                InputStream in = h.getInputStream();
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) > 0) b.write(buf, 0, n);
                in.close();
                JSONArray sib = new JSONObject(b.toString("UTF-8")).optJSONArray("siblings");
                for (int i = 0; sib != null && i < sib.length(); i++) {
                    JSONObject o = sib.getJSONObject(i);
                    if (file.equals(o.optString("rfilename"))) bytes = o.optLong("size", 0);
                }
            }
            h.disconnect();
        } catch (Exception e) {
            // the size stays unknown; the download still works
        }
        String id = "gguf-" + Integer.toHexString((repo + "/" + file).hashCode());
        String name = file.replaceAll("(?i)\\.gguf$", "").replace('_', ' ');
        JSONArray a = new JSONArray(c.getSharedPreferences("localai", Context.MODE_PRIVATE).getString("custom", "[]"));
        for (int i = 0; i < a.length(); i++) if (id.equals(a.getJSONObject(i).optString("id"))) return a.getJSONObject(i);
        JSONObject o = new JSONObject().put("id", id).put("name", name).put("repo", repo).put("file", file).put("bytes", bytes);
        a.put(o);
        c.getSharedPreferences("localai", Context.MODE_PRIVATE).edit().putString("custom", a.toString()).apply();
        synchronized (LocalAi.class) { custom = null; }
        return o;
    }

    static void removeCustom(Context c, String id) {
        try {
            JSONArray a = new JSONArray(c.getSharedPreferences("localai", Context.MODE_PRIVATE).getString("custom", "[]"));
            JSONArray b = new JSONArray();
            for (int i = 0; i < a.length(); i++) if (!id.equals(a.getJSONObject(i).optString("id"))) b.put(a.get(i));
            c.getSharedPreferences("localai", Context.MODE_PRIVATE).edit().putString("custom", b.toString()).apply();
        } catch (JSONException ignored) {
            // nothing stored
        }
        synchronized (LocalAi.class) { custom = null; }
    }

    static final String FOLDER = "Download/Nightowl";
    private static ParcelFileDescriptor openFd = null;   // a model found through the folder the person allowed

    private static File privateDir(Context c) {
        File d = new File(c.getFilesDir(), "models");
        if (!d.isDirectory() && !d.mkdirs()) return c.getFilesDir();
        return d;
    }

    /**
     * Where new models go: Download/Nightowl, so they stay on the phone when the app is deleted (Android 11 and newer
     * let an app write there without a permission). Older Android: the app's own storage.
     */
    private static File dir(Context c) {
        if (Build.VERSION.SDK_INT >= 30) {
            File d = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "Nightowl");
            if (d.isDirectory() || d.mkdirs()) return d;
        }
        return privateDir(c);
    }

    /** The model file: an older download in the app's own storage, else the one in Download/Nightowl. */
    static File file(Context c, Model m) {
        File old = new File(privateDir(c), m.file);
        if (old.isFile() && old.length() > 0) return old;
        return new File(dir(c), m.file);
    }

    private static boolean readable(File f) {
        return f.isFile() && f.length() > 0 && f.canRead();
    }

    // ---- after a reinstall the files in Download/Nightowl belong to the old install; the person allows the folder once

    static String folderGrant(Context c) {
        return c.getSharedPreferences("localai", Context.MODE_PRIVATE).getString("tree", "");
    }

    static void setFolderGrant(Context c, Uri tree) {
        c.getSharedPreferences("localai", Context.MODE_PRIVATE).edit().putString("tree", tree.toString()).apply();
    }

    /** The document for this model in the allowed folder, or null. */
    private static Uri foundDoc(Context c, Model m) {
        String t = folderGrant(c);
        if (t.isEmpty() || Build.VERSION.SDK_INT < 21) return null;
        try {
            Uri tree = Uri.parse(t);
            Uri kids = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
            Cursor cur = c.getContentResolver().query(kids, new String[] { DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                    DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_SIZE }, null, null, null);
            if (cur == null) return null;
            try {
                while (cur.moveToNext()) {
                    if (m.file.equals(cur.getString(1)) && cur.getLong(2) > 0) return DocumentsContract.buildDocumentUriUsingTree(tree, cur.getString(0));
                }
            } finally {
                cur.close();
            }
        } catch (RuntimeException e) {
            // the permission was taken back or the folder is gone
        }
        return null;
    }

    static boolean present(Context c, Model m) {
        return readable(file(c, m)) || foundDoc(c, m) != null;
    }

    /** The engine ships for 64-bit ARM (nearly all phones) and x86_64 (emulators). */
    static boolean supported() {
        String[] abis = Build.SUPPORTED_ABIS == null ? new String[0] : Build.SUPPORTED_ABIS;
        return Arrays.asList(abis).contains("arm64-v8a") || Arrays.asList(abis).contains("x86_64");
    }

    static String token(Context c) {
        return c.getSharedPreferences("secrets", Context.MODE_PRIVATE).getString("s_hf_token", "");
    }

    static JSONObject status(Context c) throws JSONException {
        ActivityManager am = (ActivityManager) c.getSystemService(Context.ACTIVITY_SERVICE);
        ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
        if (am != null) am.getMemoryInfo(mi);
        long free = new StatFs(dir(c).getAbsolutePath()).getAvailableBytes();
        boolean anyMissing = false;
        JSONArray list = new JSONArray();
        for (Model m : all(c)) {
            File f = file(c, m);
            File part = new File(f.getPath() + ".part");
            list.put(new JSONObject().put("id", m.id).put("name", m.name).put("size", m.size).put("bytes", m.bytes)
                    .put("ramGb", m.ramGb).put("note", m.note).put("page", m.page).put("gated", m.gated)
                    .put("family", m.custom ? "Yours" : m.gguf ? "GGUF" : m.id.startsWith("qwen") ? "Qwen" : "Gemma")
                    .put("custom", m.custom).put("engine", m.gguf ? "llama.cpp" : m.litertlm ? "LiteRT-LM" : "MediaPipe")
                    .put("downloaded", present(c, m))
                    .put("partial", part.isFile() ? part.length() : 0)
                    .put("downloading", m.id.equals(downloading)));
            if (!present(c, m)) anyMissing = true;
        }
        return new JSONObject().put("models", list).put("supported", supported())
                .put("ramGb", Math.round(mi.totalMem / (1024.0 * 1024 * 1024) * 10) / 10.0)
                .put("freeBytes", free).put("token", !token(c).isEmpty())
                .put("downloading", downloading == null ? JSONObject.NULL : downloading).put("done", done).put("total", total)
                .put("folder", dir(c).equals(privateDir(c)) ? JSONObject.NULL : FOLDER)
                .put("canFind", Build.VERSION.SDK_INT >= 30 && anyMissing && folderGrant(c).isEmpty());
    }

    private static void post(Context c, JSONObject ev) {
        Library.get(c).post(ev);
    }

    private static JSONObject event(String kind, String model) throws JSONException {
        return Library.event("localai").put("kind", kind).put("model", model);
    }

    static void cancel() {
        cancel = true;
    }

    static boolean delete(Context c, String id) {
        Model m = find(c, id);
        if (m == null) return false;
        synchronized (LocalAi.class) {
            if (id.equals(engineModel)) close();
        }
        File f = file(c, m);
        new File(f.getPath() + ".part").delete();
        if (m.custom && !f.exists() && foundDoc(c, m) == null) { removeCustom(c, id); return true; }
        if (f.exists() && f.delete()) { if (m.custom) removeCustom(c, id); return true; }
        Uri doc = foundDoc(c, m);
        if (doc != null) {
            try { return DocumentsContract.deleteDocument(c.getContentResolver(), doc); } catch (Exception e) { return false; }
        }
        return !f.exists();
    }

    /** Downloads a model, resuming a partial file; reports "progress", then "done" or "failed" events. */
    static void download(Context c, String id) {
        Model m = find(c, id);
        try {
            if (m == null) throw new IOException("Unknown model");
            if (downloading != null) throw new IOException("Another model is downloading");
            downloading = id;
            cancel = false;
            File target = file(c, m);
            File part = new File(target.getPath() + ".part");
            long have = part.isFile() ? part.length() : 0;
            if (part.exists() && !part.canWrite()) {
                throw new IOException(FOLDER + " has an unfinished download from before a reinstall. Delete it with a file manager, then try again.");
            }
            long free = new StatFs(dir(c).getAbsolutePath()).getAvailableBytes();
            if (free < m.bytes - have + 200L * 1024 * 1024) {
                throw new IOException("Not enough free space: " + m.name + " needs " + m.size + ".");
            }
            // ask Hugging Face (with the token) where the file is; fetch it from there without the token
            String token = token(c);
            String url = m.url;
            HttpURLConnection conn = null;
            for (int hop = 0; hop < 6; hop++) {
                conn = (HttpURLConnection) new URL(url).openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(20000);
                conn.setReadTimeout(60000);
                conn.setRequestProperty("User-Agent", "Nightowl (Android)");
                if (m.gated && !token.isEmpty() && "huggingface.co".equals(new URL(url).getHost())) conn.setRequestProperty("Authorization", "Bearer " + token);
                if (have > 0) conn.setRequestProperty("Range", "bytes=" + have + "-");
                int code = conn.getResponseCode();
                if (code >= 300 && code < 400) {
                    String next = conn.getHeaderField("Location");
                    conn.disconnect();
                    if (next == null) throw new IOException("The download was redirected nowhere");
                    url = new URL(new URL(url), next).toString();
                    if (!url.startsWith("https://")) throw new IOException("Refused an insecure download address");
                    continue;
                }
                if (code == 401 || code == 403) {
                    conn.disconnect();
                    throw new IOException(token.isEmpty()
                            ? "Hugging Face needs your access token for Gemma. Add it above, after accepting the licence on the model's page."
                            : "Hugging Face refused the download. Accept the Gemma licence on the model's page with the account of your token, then try again.");
                }
                if (code == 416) {   // already complete
                    conn.disconnect();
                    conn = null;
                    break;
                }
                if (code != 200 && code != 206) {
                    conn.disconnect();
                    throw new IOException("The download failed (HTTP " + code + ").");
                }
                if (code == 200) have = 0;   // server ignored the range: start again
                break;
            }
            if (conn != null) {
                long length = conn.getContentLengthLong();
                total = length > 0 ? have + length : m.bytes;
                done = have;
                InputStream in = conn.getInputStream();
                FileOutputStream out = new FileOutputStream(part, have > 0);
                long lastPost = 0;
                try {
                    byte[] buf = new byte[256 * 1024];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        if (cancel) throw new IOException("Download stopped.");
                        out.write(buf, 0, n);
                        done += n;
                        long now = System.currentTimeMillis();
                        if (now - lastPost > 700) {
                            lastPost = now;
                            post(c, event("progress", id).put("done", done).put("total", total));
                        }
                    }
                } finally {
                    Ingest.close(out);
                    Ingest.close(in);
                    conn.disconnect();
                }
            }
            if (!part.renameTo(target)) {
                throw new IOException("The model could not be saved in " + FOLDER + ". If a copy from before a reinstall is there, tap \u201cFind models you downloaded before\u201d.");
            }
            downloading = null;
            post(c, event("done", id));
        } catch (Throwable t) {
            downloading = null;
            try {
                post(c, event("failed", id).put("message", t.getMessage() == null ? "The download failed." : t.getMessage()));
            } catch (JSONException ignored) {
                // constant keys
            }
        }
    }

    /** Runs one prompt on a downloaded model (kept loaded for the next request). */
    static synchronized String run(Context c, String id, String prompt) throws Exception {
        Model m = find(c, id);
        if (m == null) throw new Exception("Unknown model");
        if (!supported()) throw new Exception("On-phone models need a 64-bit phone.");
        if (m.litertlm) return runLm(c, m, prompt);
        if (m.gguf) return runGguf(c, m, prompt);
        if (engine == null || !id.equals(engineModel)) {
            close();
            File f = file(c, m);
            if (readable(f)) {
                engine = load(c, f.getAbsolutePath());
            } else {
                Uri doc = foundDoc(c, m);
                if (doc == null) throw new Exception(m.name + " is not downloaded yet.");
                // a file from before a reinstall: read it through the folder the person allowed
                openFd = c.getContentResolver().openFileDescriptor(doc, "r");
                try {
                    engine = load(c, "/proc/self/fd/" + openFd.getFd());
                } catch (Throwable notThisWay) {
                    // some phones will not load a model that way: copy it into the app once and use the copy
                    closeFd();
                    File copy = new File(privateDir(c), m.file);
                    InputStream in = c.getContentResolver().openInputStream(doc);
                    if (in == null) throw new Exception("Could not read " + m.name + ".");
                    FileOutputStream out = new FileOutputStream(copy);
                    try {
                        byte[] buf = new byte[1 << 20];
                        int n;
                        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                    } finally {
                        Ingest.close(out);
                        Ingest.close(in);
                    }
                    engine = load(c, copy.getAbsolutePath());
                }
            }
            engineModel = id;
        }
        return stripThinking(engine.generateResponse(prompt));
    }

    /** A path the engines can open: the file itself, or (after a reinstall) a descriptor of it from the allowed folder. */
    private static String pathFor(Context c, Model m) throws Exception {
        File f = file(c, m);
        if (readable(f)) return f.getAbsolutePath();
        Uri doc = foundDoc(c, m);
        if (doc == null) throw new Exception(m.name + " is not downloaded yet.");
        closeFd();
        openFd = c.getContentResolver().openFileDescriptor(doc, "r");
        return "/proc/self/fd/" + openFd.getFd();
    }

    /** Runs a prompt on a .litertlm model with LiteRT-LM (on the CPU, which every phone has), each prompt a fresh conversation. */
    private static String runLm(Context c, Model m, String prompt) throws Exception {
        if (lmEngine == null || !m.id.equals(engineModel)) {
            close();
            String path = pathFor(c, m);
            com.google.ai.edge.litertlm.Engine e = new com.google.ai.edge.litertlm.Engine(new com.google.ai.edge.litertlm.EngineConfig(
                    path, new com.google.ai.edge.litertlm.Backend.CPU(), null, null, MAX_TOKENS, null, c.getCacheDir().getPath()));
            try {
                e.initialize();
            } catch (Throwable notThisWay) {
                try { e.close(); } catch (Throwable ignored) { /* never started */ }
                if (openFd == null) throw notThisWay;
                // could not load through the folder: copy it into the app once and load the copy
                closeFd();
                File copy = copyIn(c, m);
                e = new com.google.ai.edge.litertlm.Engine(new com.google.ai.edge.litertlm.EngineConfig(
                        copy.getAbsolutePath(), new com.google.ai.edge.litertlm.Backend.CPU(), null, null, MAX_TOKENS, null, c.getCacheDir().getPath()));
                e.initialize();
            }
            lmEngine = e;
            engineModel = m.id;
        }
        com.google.ai.edge.litertlm.ConversationConfig cfg = new com.google.ai.edge.litertlm.ConversationConfig(
                null, java.util.Collections.<com.google.ai.edge.litertlm.Message>emptyList(), java.util.Collections.emptyList(), null, true, null,
                java.util.Collections.<String, Object>emptyMap(), null, false, null, new com.google.ai.edge.litertlm.ThinkingConfig(false));
        com.google.ai.edge.litertlm.Conversation conv = lmEngine.createConversation(cfg);
        try {
            String out = conv.sendMessage(com.google.ai.edge.litertlm.Message.Companion.user(prompt)).toString();
            return stripThinking(out);
        } finally {
            conv.close();
        }
    }

    private static long ggufHandle = 0;

    /** Runs a prompt on a GGUF model with llama.cpp on the CPU. */
    private static String runGguf(Context c, Model m, String prompt) throws Exception {
        if (!Llama.available()) throw new Exception(Llama.why());
        if (ggufHandle == 0 || !m.id.equals(engineModel)) {
            close();
            int threads = Math.max(2, Math.min(6, Runtime.getRuntime().availableProcessors() - 2));
            String path = pathFor(c, m);
            try {
                ggufHandle = Llama.load(path, 4096, threads);
            } catch (RuntimeException notThisWay) {
                if (openFd == null) throw new Exception(notThisWay.getMessage());
                closeFd();
                ggufHandle = Llama.load(copyIn(c, m).getAbsolutePath(), 4096, threads);
            }
            engineModel = m.id;
        }
        try {
            return stripThinking(Llama.generate(ggufHandle, prompt, 768));
        } catch (RuntimeException e) {
            throw new Exception(e.getMessage());
        }
    }

    /** Qwen may still write its reasoning in <think> tags: keep only the answer. */
    static String stripThinking(String s) {
        if (s == null) return "";
        String out = s.replaceAll("(?s)<think>.*?</think>", "");
        int open = out.indexOf("<think>");
        if (open >= 0) out = out.substring(0, open);
        return out.trim();
    }

    private static File copyIn(Context c, Model m) throws Exception {
        Uri doc = foundDoc(c, m);
        if (doc == null) throw new Exception(m.name + " is not downloaded yet.");
        File copy = new File(privateDir(c), m.file);
        InputStream in = c.getContentResolver().openInputStream(doc);
        if (in == null) throw new Exception("Could not read " + m.name + ".");
        FileOutputStream out = new FileOutputStream(copy);
        try {
            byte[] buf = new byte[1 << 20];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        } finally {
            Ingest.close(out);
            Ingest.close(in);
        }
        return copy;
    }

    private static LlmInference load(Context c, String path) {
        LlmInference.LlmInferenceOptions options = LlmInference.LlmInferenceOptions.builder()
                .setModelPath(path)
                .setMaxTokens(MAX_TOKENS)
                .build();
        return LlmInference.createFromOptions(c.getApplicationContext(), options);
    }

    private static void closeFd() {
        if (openFd != null) {
            try { openFd.close(); } catch (IOException ignored) { /* closing */ }
        }
        openFd = null;
    }

    static synchronized void close() {
        if (ggufHandle != 0) {
            try { Llama.free(ggufHandle); } catch (Throwable ignored) { /* already gone */ }
            ggufHandle = 0;
        }
        if (lmEngine != null) {
            try {
                lmEngine.close();
            } catch (Throwable ignored) {
                // already gone
            }
            lmEngine = null;
        }
        if (engine != null) {
            try {
                engine.close();
            } catch (Throwable ignored) {
                // already gone
            }
        }
        engine = null;
        engineModel = null;
        closeFd();
    }
}
