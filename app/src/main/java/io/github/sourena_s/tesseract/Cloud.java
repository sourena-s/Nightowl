package io.github.sourena_s.tesseract;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * The Tesseract network (a Supabase project): signing in with an emailed code, calls on behalf of the signed-in
 * member, and the background check for new followers and messages. The session tokens stay here, in app-private
 * preferences left out of backups; the web layer only sees results.
 */
final class Cloud {

    private static final String PREFS = "secrets";
    private static final String CHANNEL = "people";
    private static final int MAX_BYTES = 2 * 1024 * 1024;
    // Only these parts of the project can be reached from the app.
    private static final String[] PATHS = { "auth/v1/otp", "rest/v1/rpc/", "rest/v1/follows", "rest/v1/blocks", "functions/v1/tesseract", "functions/v1/endorse" };

    private Cloud() {
    }

    static final class Reply {
        final int status;
        final String body;

        Reply(int status, String body) {
            this.status = status;
            this.body = body;
        }

        JSONObject toJson() throws JSONException {
            return new JSONObject().put("status", status).put("body", body);
        }
    }

    private static SharedPreferences prefs(Context c) {
        SharedPreferences p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        // after a reinstall, Android's backup brings back the account copy (also when the backup of secrets is older or missing): use it once
        if (p.getString("s_cloud_refresh", "").isEmpty() && !p.getBoolean("s_cloud_restored", false)) {
            SharedPreferences a = Keeper.account(c);
            String refresh = a.getString("refresh", "");
            SharedPreferences.Editor e = p.edit().putBoolean("s_cloud_restored", true);
            if (!refresh.isEmpty()) {
                e.putString("s_cloud_refresh", refresh).putString("s_cloud_email", a.getString("email", "")).putString("s_cloud_user", a.getString("user", ""))
                        .putString("s_cloud_access", "").putLong("s_cloud_expires", 0);
            }
            e.commit();
        }
        return p;
    }

    /** Project address and public key: a setting on this phone, else the one built into the app (assets/www/cloud.json). */
    static String[] config(Context c) {
        SharedPreferences p = prefs(c);
        String url = p.getString("s_cloud_url", "");
        String key = p.getString("s_cloud_key", "");
        if (url.isEmpty() || key.isEmpty()) {
            InputStream in = null;
            try {
                in = c.getAssets().open("www/cloud.json");
                JSONObject j = new JSONObject(new String(Ingest.readAll(in, 64 * 1024), StandardCharsets.UTF_8));
                url = j.optString("url", "");
                key = j.optString("key", "");
            } catch (Exception e) {
                url = "";
                key = "";
            } finally {
                Ingest.close(in);
            }
        }
        url = url.trim().replaceAll("/+$", "");
        if (!url.matches("https://[a-z0-9-]+\\.supabase\\.co") && !url.matches("https://[a-z0-9.-]+\\.[a-z]{2,}")) url = "";
        return new String[] { url, key.trim() };
    }

    static boolean configured(Context c) {
        String[] cfg = config(c);
        return !cfg[0].isEmpty() && !cfg[1].isEmpty();
    }

    static void setConfig(Context c, String url, String key) {
        SharedPreferences.Editor e = prefs(c).edit();
        if (url == null || url.trim().isEmpty()) e.remove("s_cloud_url").remove("s_cloud_key");
        else e.putString("s_cloud_url", url.trim()).putString("s_cloud_key", key == null ? "" : key.trim());
        e.apply();
        clearSession(c);
    }

    static JSONObject state(Context c) throws JSONException {
        SharedPreferences p = prefs(c);
        return new JSONObject().put("configured", configured(c)).put("signedIn", !p.getString("s_cloud_refresh", "").isEmpty())
                .put("email", p.getString("s_cloud_email", "")).put("user", p.getString("s_cloud_user", ""))
                .put("lastEmail", Keeper.account(c).getString("email", ""));
    }

    static void clearSession(Context c) {
        prefs(c).edit().remove("s_cloud_access").remove("s_cloud_refresh").remove("s_cloud_expires").remove("s_cloud_email")
                .remove("s_cloud_user").remove("s_cloud_since").apply();
        Keeper.account(c).edit().remove("refresh").remove("user").apply();   // the email stays, to fill in next time
    }

    private static Reply http(String method, String url, String apiKey, String bearer, String body) {
        return http(method, url, apiKey, bearer, body, null);
    }

    private static Reply http(String method, String url, String apiKey, String bearer, String body, String prefer) {
        HttpURLConnection conn = null;
        InputStream in = null;
        try {
            conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(30000);
            conn.setRequestMethod(method);
            conn.setRequestProperty("apikey", apiKey);
            conn.setRequestProperty("Authorization", "Bearer " + (bearer != null ? bearer : apiKey));
            conn.setRequestProperty("Accept", "application/json");
            if (prefer != null) conn.setRequestProperty("Prefer", prefer);
            if (body != null) {
                byte[] payload = body.getBytes(StandardCharsets.UTF_8);
                conn.setDoOutput(true);
                conn.setFixedLengthStreamingMode(payload.length);
                conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                OutputStream out = conn.getOutputStream();
                try {
                    out.write(payload);
                } finally {
                    Ingest.close(out);
                }
            }
            int status = conn.getResponseCode();
            in = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
            byte[] data = in == null ? null : Ingest.readAll(in, MAX_BYTES);
            return new Reply(status, data == null ? "" : new String(data, StandardCharsets.UTF_8));
        } catch (IOException e) {
            return new Reply(0, "{\"error\":\"network\",\"message\":\"The Tesseract network could not be reached.\"}");
        } finally {
            Ingest.close(in);
            if (conn != null) conn.disconnect();
        }
    }

    private static void storeSession(Context c, JSONObject s) {
        long expiresIn = s.optLong("expires_in", 3600);
        JSONObject user = s.optJSONObject("user");
        SharedPreferences.Editor e = prefs(c).edit()
                .putString("s_cloud_access", s.optString("access_token", ""))
                .putString("s_cloud_refresh", s.optString("refresh_token", ""))
                .putLong("s_cloud_expires", System.currentTimeMillis() + expiresIn * 1000L);
        if (user != null) e.putString("s_cloud_email", user.optString("email", "")).putString("s_cloud_user", user.optString("id", ""));
        e.apply();
        SharedPreferences.Editor a = Keeper.account(c).edit().putString("refresh", s.optString("refresh_token", ""));
        if (user != null) a.putString("email", user.optString("email", "")).putString("user", user.optString("id", ""));
        a.apply();
    }

    /** A valid access token, refreshed when it is about to run out; null when signed out. */
    static synchronized String accessToken(Context c, boolean forceRefresh) {
        SharedPreferences p = prefs(c);
        String refresh = p.getString("s_cloud_refresh", "");
        if (refresh.isEmpty()) return null;
        String access = p.getString("s_cloud_access", "");
        if (!forceRefresh && !access.isEmpty() && p.getLong("s_cloud_expires", 0) - 60000 > System.currentTimeMillis()) return access;
        String[] cfg = config(c);
        if (cfg[0].isEmpty()) return null;
        String body;
        try {
            body = new JSONObject().put("refresh_token", refresh).toString();
        } catch (JSONException e) {
            return null;
        }
        Reply r = http("POST", cfg[0] + "/auth/v1/token?grant_type=refresh_token", cfg[1], null, body);
        if (r.status == 200) {
            try {
                storeSession(c, new JSONObject(r.body));
                return prefs(c).getString("s_cloud_access", "");
            } catch (JSONException e) {
                return null;
            }
        }
        if (r.status == 400 || r.status == 401 || r.status == 403) clearSession(c);   // the session was ended or revoked
        return null;
    }

    private static boolean allowedPath(String path) {
        if (path == null || path.contains("..") || path.startsWith("/")) return false;
        for (String p : PATHS) {
            if (path.startsWith(p)) return true;
        }
        return false;
    }

    /** One call to the project. auth: as the signed-in member (refreshing the session when needed). */
    static Reply call(Context c, String method, String path, String body, boolean auth) {
        String[] cfg = config(c);
        if (cfg[0].isEmpty()) return new Reply(0, "{\"error\":\"setup\",\"message\":\"The Tesseract network is not set up in this version.\"}");
        if (!allowedPath(path)) return new Reply(0, "{\"error\":\"path\",\"message\":\"Not allowed\"}");
        if (!"GET".equals(method) && !"POST".equals(method) && !"DELETE".equals(method)) method = "POST";
        String token = null;
        if (auth) {
            token = accessToken(c, false);
            if (token == null) return new Reply(401, "{\"error\":\"signin\",\"message\":\"Sign in again.\"}");
        }
        // following or blocking twice is not an error
        String prefer = "POST".equals(method) && path.startsWith("rest/v1/") && !path.startsWith("rest/v1/rpc/")
                ? "resolution=ignore-duplicates,return=minimal" : null;
        Reply r = http(method, cfg[0] + "/" + path, cfg[1], token, body, prefer);
        if (auth && r.status == 401) {
            token = accessToken(c, true);
            if (token == null) return new Reply(401, "{\"error\":\"signin\",\"message\":\"Sign in again.\"}");
            r = http(method, cfg[0] + "/" + path, cfg[1], token, body, prefer);
        }
        return r;
    }

    /** Checks the emailed code; on success the session is kept here and only the user's id and email are returned. */
    static Reply verify(Context c, String email, String code) {
        String[] cfg = config(c);
        if (cfg[0].isEmpty()) return new Reply(0, "{\"error\":\"setup\"}");
        try {
            String body = new JSONObject().put("type", "email").put("email", email).put("token", code).toString();
            Reply r = http("POST", cfg[0] + "/auth/v1/verify", cfg[1], null, body);
            if (r.status != 200) return r;
            JSONObject s = new JSONObject(r.body);
            if (s.optString("refresh_token", "").isEmpty()) return new Reply(500, "{\"error\":\"session\"}");
            storeSession(c, s);
            prefs(c).edit().remove("s_cloud_since").apply();
            return new Reply(200, state(c).toString());
        } catch (JSONException e) {
            return new Reply(500, "{\"error\":\"session\"}");
        }
    }

    /** Signs in with email and password (set after the first sign-in by code); on success as verify. */
    static Reply signInPassword(Context c, String email, String password) {
        String[] cfg = config(c);
        if (cfg[0].isEmpty()) return new Reply(0, "{\"error\":\"setup\"}");
        try {
            String body = new JSONObject().put("email", email).put("password", password).toString();
            Reply r = http("POST", cfg[0] + "/auth/v1/token?grant_type=password", cfg[1], null, body);
            if (r.status != 200) return r;
            JSONObject s = new JSONObject(r.body);
            if (s.optString("refresh_token", "").isEmpty()) return new Reply(500, "{\"error\":\"session\"}");
            storeSession(c, s);
            prefs(c).edit().remove("s_cloud_since").apply();
            return new Reply(200, state(c).toString());
        } catch (JSONException e) {
            return new Reply(500, "{\"error\":\"session\"}");
        }
    }

    /** Sets (or changes) the signed-in member's password. */
    static Reply setPassword(Context c, String password) {
        String[] cfg = config(c);
        if (cfg[0].isEmpty()) return new Reply(0, "{\"error\":\"setup\"}");
        String token = accessToken(c, false);
        if (token == null) return new Reply(401, "{\"error\":\"signin\",\"message\":\"Sign in again.\"}");
        try {
            String body = new JSONObject().put("password", password).toString();
            Reply r = http("PUT", cfg[0] + "/auth/v1/user", cfg[1], token, body);
            if (r.status == 401) {
                token = accessToken(c, true);
                if (token == null) return new Reply(401, "{\"error\":\"signin\",\"message\":\"Sign in again.\"}");
                r = http("PUT", cfg[0] + "/auth/v1/user", cfg[1], token, body);
            }
            return r.status == 200 ? new Reply(200, "{}") : r;
        } catch (JSONException e) {
            return new Reply(500, "{\"error\":\"session\"}");
        }
    }

    static void signOut(Context c) {
        String[] cfg = config(c);
        String token = prefs(c).getString("s_cloud_access", "");
        if (!cfg[0].isEmpty() && !token.isEmpty()) http("POST", cfg[0] + "/auth/v1/logout", cfg[1], token, "{}");
        clearSession(c);
        Keeper.account(c).edit().remove("email").apply();   // signing out on purpose forgets the address too
    }

    /** Marks everything up to the given server time as seen, so it is not notified again. */
    static void seen(Context c, String serverTime) {
        if (serverTime != null && !serverTime.isEmpty()) prefs(c).edit().putString("s_cloud_since", serverTime).apply();
    }

    /** Background check: notifies about new followers and messages that arrived since the last check. */
    static void check(Context c) throws JSONException {
        if (prefs(c).getString("s_cloud_refresh", "").isEmpty()) return;
        String since = prefs(c).getString("s_cloud_since", "");
        String body = new JSONObject().put("since", since.isEmpty() ? JSONObject.NULL : since).toString();
        Reply r = call(c, "POST", "rest/v1/rpc/inbox", body, true);
        if (r.status != 200 || r.body.trim().equals("null")) return;
        JSONObject inbox = new JSONObject(r.body);
        if (since.isEmpty()) {   // first check after signing in: start from now, without notifying the past
            int sent = inbox.optInt("sent", 0);
            if (sent > 0) notify(c, 5, sent == 1 ? "A paper was sent to you" : sent + " papers were sent to you", "Open the Public library", sent);
            seen(c, inbox.optString("now", ""));
            return;
        }
        JSONArray followers = inbox.optJSONArray("followers");
        JSONArray messages = inbox.optJSONArray("messages");
        if (followers != null && followers.length() > 0) {
            JSONObject f = followers.getJSONObject(followers.length() - 1);
            String text = followers.length() == 1
                    ? f.optString("name") + (f.optBoolean("i_follow") ? " followed you back" : " followed you")
                    : followers.length() + " new followers";
            notify(c, 2, text, null, followers.length());
        }
        if (messages != null && messages.length() > 0) {
            JSONObject m = messages.getJSONObject(messages.length() - 1);
            if (messages.length() == 1) notify(c, 3, m.optString("name"), m.optString("body"), 1);
            else notify(c, 3, messages.length() + " new messages", "Latest from " + m.optString("name") + ": " + m.optString("body"), messages.length());
        }
        int shared = inbox.optInt("shared", 0);
        if (shared > 0) notify(c, 4, shared == 1 ? "A paper was shared with you" : shared + " papers were shared with you", "From authors you follow", shared);
        seen(c, inbox.optString("now", ""));
    }

    private static void notify(Context c, int id, String title, String text, int count) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= 24 && !nm.areNotificationsEnabled()) return;
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Followers and messages", NotificationManager.IMPORTANCE_DEFAULT));
        }
        // shared and sent papers are in the Public library; followers and messages in My network
        Intent open = new Intent(c, MainActivity.class).putExtra(MainActivity.EXTRA_OPEN, id == 4 || id == 5 ? "feed" : "people").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getActivity(c, 10 + id, open, flags);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CHANNEL) : legacy(c);
        b.setSmallIcon(R.drawable.ic_launcher_monochrome).setContentTitle(title).setContentIntent(pi).setAutoCancel(true).setNumber(count);
        if (text != null && !text.isEmpty()) b.setContentText(text).setStyle(new Notification.BigTextStyle().bigText(text));
        nm.notify(id, b.build());
    }

    @SuppressWarnings("deprecation")
    private static Notification.Builder legacy(Context c) {
        return new Notification.Builder(c);
    }
}
