package io.github.sourena_s.nightowl;

import android.app.ActivityManager;
import android.content.Context;
import android.os.Build;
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
 * once from Hugging Face into app-private storage (not backed up), then used offline for tags and summaries.
 * Gemma's files are gated behind its licence: the user accepts it on Hugging Face and gives the app an access
 * token, which is sent to huggingface.co only (never to the download servers it redirects to).
 */
final class LocalAi {

    static final class Model {
        final String id, name, file, url, page, size, note;
        final long bytes;
        final int ramGb;

        Model(String id, String name, String repo, String file, long bytes, String size, int ramGb, String note) {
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
    };

    /** Prompt plus answer, in tokens. */
    private static final int MAX_TOKENS = 2048;

    private static volatile String downloading = null;
    private static volatile long done = 0, total = 0;
    private static volatile boolean cancel = false;
    private static LlmInference engine = null;
    private static String engineModel = null;

    private LocalAi() {
    }

    static Model find(String id) {
        for (Model m : MODELS) if (m.id.equals(id)) return m;
        return null;
    }

    private static File dir(Context c) {
        File d = new File(c.getFilesDir(), "models");
        if (!d.isDirectory() && !d.mkdirs()) return c.getFilesDir();
        return d;
    }

    static File file(Context c, Model m) {
        return new File(dir(c), m.file);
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
        JSONArray list = new JSONArray();
        for (Model m : MODELS) {
            File f = file(c, m);
            File part = new File(f.getPath() + ".part");
            list.put(new JSONObject().put("id", m.id).put("name", m.name).put("size", m.size).put("bytes", m.bytes)
                    .put("ramGb", m.ramGb).put("note", m.note).put("page", m.page)
                    .put("downloaded", f.isFile() && f.length() > 0)
                    .put("partial", part.isFile() ? part.length() : 0)
                    .put("downloading", m.id.equals(downloading)));
        }
        return new JSONObject().put("models", list).put("supported", supported())
                .put("ramGb", Math.round(mi.totalMem / (1024.0 * 1024 * 1024) * 10) / 10.0)
                .put("freeBytes", free).put("token", !token(c).isEmpty())
                .put("downloading", downloading == null ? JSONObject.NULL : downloading).put("done", done).put("total", total);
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
        Model m = find(id);
        if (m == null) return false;
        synchronized (LocalAi.class) {
            if (id.equals(engineModel)) close();
        }
        File f = file(c, m);
        new File(f.getPath() + ".part").delete();
        return !f.exists() || f.delete();
    }

    /** Downloads a model, resuming a partial file; reports "progress", then "done" or "failed" events. */
    static void download(Context c, String id) {
        Model m = find(id);
        try {
            if (m == null) throw new IOException("Unknown model");
            if (downloading != null) throw new IOException("Another model is downloading");
            downloading = id;
            cancel = false;
            File target = file(c, m);
            File part = new File(target.getPath() + ".part");
            long have = part.isFile() ? part.length() : 0;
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
                if (!token.isEmpty() && "huggingface.co".equals(new URL(url).getHost())) conn.setRequestProperty("Authorization", "Bearer " + token);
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
            if (!part.renameTo(target)) throw new IOException("The model could not be saved.");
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
        Model m = find(id);
        if (m == null) throw new Exception("Unknown model");
        if (!supported()) throw new Exception("On-phone models need a 64-bit phone.");
        File f = file(c, m);
        if (!f.isFile()) throw new Exception(m.name + " is not downloaded yet.");
        if (engine == null || !id.equals(engineModel)) {
            close();
            LlmInference.LlmInferenceOptions options = LlmInference.LlmInferenceOptions.builder()
                    .setModelPath(f.getAbsolutePath())
                    .setMaxTokens(MAX_TOKENS)
                    .build();
            engine = LlmInference.createFromOptions(c.getApplicationContext(), options);
            engineModel = id;
        }
        return engine.generateResponse(prompt);
    }

    static synchronized void close() {
        if (engine != null) {
            try {
                engine.close();
            } catch (Throwable ignored) {
                // already gone
            }
        }
        engine = null;
        engineModel = null;
    }
}
