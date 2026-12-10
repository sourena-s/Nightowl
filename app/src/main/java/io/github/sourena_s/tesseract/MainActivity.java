package io.github.sourena_s.tesseract;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Parcelable;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.view.Window;
import android.webkit.ConsoleMessage;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * The one screen. It hosts the web layer (assets/www), hands it the bridge, and does what only the
 * platform can: receive shared and opened files, show file pickers, open PDFs in the viewer app.
 */
public class MainActivity extends Activity {

    static final int REQ_IMPORT = 11, REQ_PDF = 12, REQ_RESTORE = 13, REQ_SAVE_TEXT = 14, REQ_SAVE_BACKUP = 15, REQ_FOLDER = 16, REQ_STORAGE = 17,
            REQ_CAMERA = 18, REQ_IMAGE = 19, REQ_NOTIFY = 20, REQ_PHOTO = 21, REQ_PDF_FOLDER = 24, REQ_DATA_FOLDER = 25, REQ_PDFS_BACK = 26,
            REQ_SAVE_PROFILE = 27;
    static final String EXTRA_OPEN = "tesseract.open";

    private static final String TAG = "Tesseract";
    private static final String PAGE = "file:///android_asset/www/index.html";
    private static final int NIGHT = 0xFF000000, DAY = 0xFFF3F4F9;

    private WebView web;
    private Library lib;
    private Bridge bridge;
    private boolean pageReady;
    private String pdfToken;
    private String saveName = "";
    private String versionName = "";
    private long versionCode;
    private final ExecutorService io = Executors.newSingleThreadExecutor();

    /** Tells the page that events are waiting. Must run on the main thread. */
    private final Runnable pokeOnMain = new Runnable() {
        @Override
        public void run() {
            if (web != null && pageReady) web.evaluateJavascript("window.__tessPoke&&window.__tessPoke()", null);
        }
    };
    private final Runnable poke = new Runnable() {
        @Override
        public void run() {
            runOnUiThread(pokeOnMain);
        }
    };

    // ------------------------------------------------------------------ life cycle

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        lib = Library.get(this);
        if (state != null) {
            pdfToken = state.getString("pdfToken");
            saveName = state.getString("saveName", "");
        }
        try {
            PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
            versionName = pi.versionName == null ? "" : pi.versionName;
            versionCode = Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : legacyVersionCode(pi);
        } catch (PackageManager.NameNotFoundException impossible) {
            // our own package is always found
        }
        web = new WebView(this);
        setContentView(web, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        bridge = new Bridge(this);
        configure();
        lib.setPoke(poke);
        web.loadUrl(PAGE);
        if (state == null) handleIntent(getIntent());
    }

    @SuppressWarnings("deprecation")
    private static long legacyVersionCode(PackageInfo pi) {
        return pi.versionCode;
    }

    private boolean nightMode() {
        return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }

    private boolean debuggable() {
        return (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
    }

    private void configure() {
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);          // the bundled page still loads: assets are exempt
        s.setAllowContentAccess(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setGeolocationEnabled(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);
        web.setBackgroundColor(nightMode() ? NIGHT : DAY);
        web.addJavascriptInterface(bridge, "Android");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage m) {
                Log.d(TAG, m.message() + " (" + m.sourceId() + ":" + m.lineNumber() + ")");
                return true;
            }
        });
        if (debuggable()) WebView.setWebContentsDebuggingEnabled(true);
    }

    private final class Client extends WebViewClient {
        @Override
        public void onPageFinished(WebView view, String url) {
            pageReady = true;
            pokeOnMain.run();
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return leavesApp(request.getUrl());
        }

        @SuppressWarnings("deprecation")
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            return leavesApp(url == null ? null : Uri.parse(url));
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            // The system killed the page's process (low memory). Start the screen afresh instead of crashing.
            if (view == web) {
                dropWebView();
                recreate();
            }
            return true;
        }
    }

    /** Only the bundled pages load inside the app; any other address opens in the browser. */
    private boolean leavesApp(Uri u) {
        if (u == null) return true;
        if ("file".equals(u.getScheme()) && String.valueOf(u.getPath()).startsWith("/android_asset/")) return false;
        openUrl(u.toString());
        return true;
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        out.putString("pdfToken", pdfToken);
        out.putString("saveName", saveName);
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        lib.post(Library.event("config"));      // e.g. the phone switched between light and dark
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
        pokeOnMain.run();
    }

    @Override
    protected void onPause() {
        // whatever changed in the last seconds goes to the account copy and Download/Tesseract before the app is put away
        if (web != null) web.evaluateJavascript("try { TESS.views.keepNow(false, true); } catch (e) {}", null);
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (lib.getPoke() == poke) lib.setPoke(null);
        dropWebView();
        if (bridge != null) bridge.shutdown();
        io.shutdown();
        super.onDestroy();
    }

    private void dropWebView() {
        if (web == null) return;
        WebView w = web;
        web = null;
        pageReady = false;
        ViewParent parent = w.getParent();
        if (parent instanceof ViewGroup) ((ViewGroup) parent).removeView(w);
        w.removeJavascriptInterface("Android");
        w.stopLoading();
        w.destroy();
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (web == null || !pageReady) {
            super.onBackPressed();
            return;
        }
        // The page closes its own sheets and screens first; when it has nothing left to close, the app closes.
        web.evaluateJavascript("(function(){try{return !!(window.__tessBack&&window.__tessBack());}catch(e){return false;}})()",
                new ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String handled) {
                        if (!"true".equals(handled)) leave();
                    }
                });
    }

    @SuppressWarnings("deprecation")
    private void leave() {
        super.onBackPressed();
    }

    // ------------------------------------------------------------------ things arriving from other apps

    @SuppressWarnings("deprecation")
    private void handleIntent(Intent intent) {
        if (intent == null) return;
        // Re-opened from the recents list: the share that started it must not be imported a second time.
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        String open = intent.getStringExtra(EXTRA_OPEN);
        if (open != null) {
            try {
                lib.post(Library.event("open").put("what", open));
            } catch (Exception ignored) {
                // constant keys
            }
            intent.removeExtra(EXTRA_OPEN);
            return;
        }
        String action = intent.getAction();
        ArrayList<Uri> uris = new ArrayList<Uri>();
        try {
            if (Intent.ACTION_SEND.equals(action)) {
                Parcelable stream = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                if (stream instanceof Uri) {
                    uris.add((Uri) stream);
                } else {
                    CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
                    if (text != null && text.length() > 0) {
                        String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
                        JSONObject ev = Library.event("text");
                        ev.put("name", "");
                        ev.put("subject", subject == null ? "" : subject);
                        ev.put("text", text.toString());
                        lib.post(ev);
                    }
                }
            } else if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
                ArrayList<Parcelable> list = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if (list != null) {
                    for (Parcelable p : list) {
                        if (p instanceof Uri) uris.add((Uri) p);
                    }
                }
            } else if (Intent.ACTION_VIEW.equals(action)) {
                if (intent.getData() != null) uris.add(intent.getData());
            } else {
                return;
            }
            if (uris.isEmpty() && !Intent.ACTION_VIEW.equals(action)) addClipUris(intent.getClipData(), uris);
        } catch (Throwable t) {
            lib.post(Library.error("What was shared could not be read."));
            return;
        }
        for (int i = uris.size() - 1; i >= 0; i--) {
            if (ownPrivateFile(uris.get(i))) uris.remove(i);
        }
        if (!uris.isEmpty()) ingest(uris, null);
    }

    /**
     * A file:// address inside this app's own storage (its database, settings, kept keys): another app could send one
     * to make Tesseract read its private files as an import, so such addresses are refused. Files elsewhere still open.
     */
    private boolean ownPrivateFile(Uri u) {
        if (u == null || !"file".equalsIgnoreCase(u.getScheme())) return false;
        try {
            String path = new File(String.valueOf(u.getPath())).getCanonicalPath();
            String own = new File(getApplicationInfo().dataDir).getCanonicalPath();
            return path.equals(own) || path.startsWith(own + File.separator)
                    || path.startsWith("/data/data/") || path.startsWith("/data/user/") || path.startsWith("/data/user_de/");
        } catch (IOException e) {
            return true;
        }
    }

    private static void addClipUris(ClipData clip, List<Uri> into) {
        if (clip == null) return;
        for (int i = 0; i < clip.getItemCount(); i++) {
            Uri u = clip.getItemAt(i).getUri();
            if (u != null) into.add(u);
        }
    }

    private void ingest(final List<Uri> uris, final String token) {
        final Context app = getApplicationContext();
        io.execute(new Runnable() {
            @Override
            public void run() {
                for (Uri u : uris) Ingest.read(app, u, token);
            }
        });
    }

    // ------------------------------------------------------------------ file pickers

    /** Import papers from a folder: the person picks a folder; its PDFs are read in the background (FolderScan). */
    void pickPdfFolder() {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), REQ_PDF_FOLDER);
                } catch (ActivityNotFoundException e) {
                    toast("This phone has no folder picker.");
                }
            }
        });
    }

    private String pdfsWanted = "[]";

    /** Bringing back PDFs: the person picks the folder holding them (opening at the restored file's pdf folder). */
    void pickPdfsBack(final String itemsJson) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                pdfsWanted = itemsJson == null ? "[]" : itemsJson;
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                if (Build.VERSION.SDK_INT >= 26) i.putExtra(android.provider.DocumentsContract.EXTRA_INITIAL_URI, DataFolder.pdfInitialUri(MainActivity.this));
                try {
                    startActivityForResult(i, REQ_PDFS_BACK);
                } catch (ActivityNotFoundException e) {
                    toast("This phone has no folder picker.");
                }
            }
        });
    }

    /** Asks the person to allow Download/Tesseract once: the library file and its PDFs are kept there. */
    void pickDataFolder() {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
                if (Build.VERSION.SDK_INT >= 26) i.putExtra(android.provider.DocumentsContract.EXTRA_INITIAL_URI, DataFolder.initialUri());
                try {
                    startActivityForResult(i, REQ_DATA_FOLDER);
                } catch (ActivityNotFoundException e) {
                    toast("This phone has no folder picker.");
                }
            }
        });
    }

    void pick(final int request, final String token) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                if (request == REQ_IMAGE || request == REQ_PHOTO) {
                    i.setType("image/*");
                } else if (request == REQ_PDF) {
                    pdfToken = token;
                    i.putExtra(Intent.EXTRA_MIME_TYPES, new String[] { "application/pdf", "application/octet-stream" });
                } else if (request == REQ_RESTORE) {
                    // a backup .zip or a library .json (tesseract-library.json, or one under an earlier name from before), from any folder;
                    // the picker opens at Download/Tesseract
                    i.putExtra(Intent.EXTRA_MIME_TYPES, new String[] { "application/zip", "application/x-zip-compressed", "application/json",
                            "text/json", "text/plain", "application/octet-stream" });
                    if (Build.VERSION.SDK_INT >= 26) i.putExtra(android.provider.DocumentsContract.EXTRA_INITIAL_URI, DataFolder.initialUri());
                } else {
                    i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                }
                try {
                    startActivityForResult(i, request);
                } catch (ActivityNotFoundException e) {
                    toast("This phone has no file picker.");
                }
            }
        });
    }

    /** Called on the bridge thread: park the content in a file, then let the user choose where it goes. */
    void saveAs(final int request, final String suggestedName, final String mime, String content) {
        final File parked = parkedFile(request);
        OutputStream os = null;
        try {
            os = new FileOutputStream(parked);
            os.write((content == null ? "" : content).getBytes(StandardCharsets.UTF_8));
        } catch (Throwable t) {
            postSaved(request, false, suggestedName);
            return;
        } finally {
            Ingest.close(os);
        }
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                saveName = suggestedName == null ? "" : suggestedName;
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType(mime == null || mime.isEmpty() ? "application/octet-stream" : mime);
                i.putExtra(Intent.EXTRA_TITLE, saveName);
                try {
                    startActivityForResult(i, request);
                } catch (ActivityNotFoundException e) {
                    parked.delete();
                    toast("This phone has no file picker.");
                }
            }
        });
    }

    private File parkedFile(int request) {
        return new File(getCacheDir(), request == REQ_SAVE_BACKUP ? "pending-backup.json" : request == REQ_SAVE_PROFILE ? "pending-profile.json" : "pending-export.txt");
    }

    private void postSaved(int request, boolean ok, String name) {
        try {
            JSONObject ev = Library.event("saved");
            ev.put("what", request == REQ_SAVE_BACKUP ? "backup" : request == REQ_SAVE_PROFILE ? "profile" : "text");
            ev.put("ok", ok);
            ev.put("name", name == null ? "" : name);
            if (!ok) ev.put("message", "The file could not be saved.");
            lib.post(ev);
        } catch (Exception ignored) {
            // constant keys
        }
    }

    @Override
    protected void onActivityResult(final int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        final Context app = getApplicationContext();
        boolean ok = result == RESULT_OK && data != null;
        switch (request) {
            case REQ_IMPORT: {
                if (!ok) return;
                ArrayList<Uri> uris = new ArrayList<Uri>();
                addClipUris(data.getClipData(), uris);
                if (uris.isEmpty() && data.getData() != null) uris.add(data.getData());
                if (!uris.isEmpty()) ingest(uris, null);
                return;
            }
            case REQ_PDF: {
                String token = pdfToken;
                pdfToken = null;
                if (!ok || data.getData() == null || token == null) return;
                ArrayList<Uri> one = new ArrayList<Uri>();
                one.add(data.getData());
                ingest(one, token);
                return;
            }
            case REQ_DATA_FOLDER: {
                org.json.JSONObject ev = Library.event("datafolder");
                if (ok && data.getData() != null) {
                    Uri tree = data.getData();
                    try {
                        getContentResolver().takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                        DataFolder.setTree(this, tree);
                    } catch (SecurityException e) {
                        toast("Tesseract could not get access to that folder.");
                    }
                }
                try {
                    org.json.JSONObject info = DataFolder.info(this);
                    ev.put("granted", info.optBoolean("granted")).put("found", info.optBoolean("found"));
                } catch (org.json.JSONException ignored) {
                    // constant keys
                }
                lib.post(ev);
                return;
            }
            case REQ_PDF_FOLDER: {
                if (!ok || data.getData() == null) return;
                final Uri folder = data.getData();
                io.execute(new Runnable() {
                    @Override
                    public void run() {
                        FolderScan.scan(app, folder);
                    }
                });
                return;
            }
            case REQ_PDFS_BACK: {
                if (!ok || data.getData() == null) return;
                final Uri tree = data.getData();
                final String wanted = pdfsWanted;
                io.execute(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            DataFolder.takePdfsFrom(app, tree, new org.json.JSONArray(wanted));
                        } catch (org.json.JSONException ignored) {
                            // nothing wanted
                        }
                    }
                });
                return;
            }
            case REQ_RESTORE: {
                if (!ok || data.getData() == null) return;
                final Uri source = data.getData();
                DataFolder.rememberRestoreFile(this, source);
                io.execute(new Runnable() {
                    @Override
                    public void run() {
                        Backup.read(app, source);
                    }
                });
                return;
            }
            case REQ_CAMERA: {
                final File photo = PdfProvider.captureFile(this);
                if (result != RESULT_OK || !photo.isFile() || photo.length() == 0) return;
                io.execute(new Runnable() {
                    @Override
                    public void run() {
                        Ocr.read(app, Uri.fromFile(photo));
                        photo.delete();
                    }
                });
                return;
            }
            case REQ_PHOTO: {
                if (!ok || data.getData() == null) return;
                final Uri picked = data.getData();
                io.execute(new Runnable() {
                    @Override
                    public void run() {
                        Photo.load(app, picked);
                    }
                });
                return;
            }
            case REQ_IMAGE: {
                if (!ok || data.getData() == null) return;
                final Uri image = data.getData();
                io.execute(new Runnable() {
                    @Override
                    public void run() {
                        Ocr.read(app, image);
                    }
                });
                return;
            }
            case REQ_FOLDER: {
                if (!ok || data.getData() == null) return;
                Uri tree = data.getData();
                try {
                    getContentResolver().takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                    Downloads.resetFolder(this);
                    Downloads.setFolder(this, tree);
                } catch (SecurityException e) {
                    toast("Tesseract could not get access to that folder.");
                }
                lib.post(Library.event("folder"));
                return;
            }
            case REQ_SAVE_TEXT:
            case REQ_SAVE_BACKUP:
            case REQ_SAVE_PROFILE: {
                final File parked = parkedFile(request);
                if (!ok || data.getData() == null) {
                    parked.delete();
                    return;
                }
                final Uri target = data.getData();
                final String name = saveName;
                io.execute(new Runnable() {
                    @Override
                    public void run() {
                        if (request == REQ_SAVE_BACKUP || request == REQ_SAVE_PROFILE) {
                            // a profile: the same zip, without the PDFs
                            Backup.write(app, target, parked, name, request == REQ_SAVE_BACKUP);
                            return;
                        }
                        boolean written = false;
                        InputStream in = null;
                        OutputStream out = null;
                        try {
                            in = new FileInputStream(parked);
                            out = app.getContentResolver().openOutputStream(target);
                            if (out != null) {
                                byte[] buf = new byte[1 << 16];
                                int n;
                                while ((n = in.read(buf)) >= 0) out.write(buf, 0, n);
                                out.flush();
                                written = true;
                            }
                        } catch (Throwable t) {
                            written = false;
                        } finally {
                            Ingest.close(in);
                            Ingest.close(out);
                            parked.delete();
                        }
                        postSaved(request, written, name);
                    }
                });
                return;
            }
            default:
        }
    }

    void pickFolder() {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
                try {
                    startActivityForResult(i, REQ_FOLDER);
                } catch (ActivityNotFoundException e) {
                    toast("This phone cannot choose folders.");
                }
            }
        });
    }

    void takePhoto() {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                PdfProvider.captureFile(MainActivity.this).delete();
                Uri out = PdfProvider.captureUri(authority());
                Intent i = new Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE);
                i.putExtra(android.provider.MediaStore.EXTRA_OUTPUT, out);
                i.setClipData(ClipData.newRawUri("photo", out));
                i.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                try {
                    startActivityForResult(i, REQ_CAMERA);
                } catch (ActivityNotFoundException e) {
                    toast("This phone has no camera app.");
                }
            }
        });
    }

    void requestNotifications() {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (Build.VERSION.SDK_INT >= 33
                        && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[] { "android.permission.POST_NOTIFICATIONS" }, REQ_NOTIFY);
                }
            }
        });
    }

    void requestStorage() {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (Build.VERSION.SDK_INT < 29 && Downloads.needsPermission(MainActivity.this)) {
                    requestPermissions(new String[] { android.Manifest.permission.WRITE_EXTERNAL_STORAGE }, REQ_STORAGE);
                }
            }
        });
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        if (request == REQ_STORAGE) lib.post(Library.event("folder"));
    }

    // ------------------------------------------------------------------ handing things to other apps

    String authority() {
        return getPackageName() + ".files";
    }

    String versionName() {
        return versionName;
    }

    private Intent chooser(Intent target, String title) {
        Intent ch = Intent.createChooser(target, title);
        // Tesseract itself accepts PDFs and text; offering it as a target for its own content would be a loop.
        ch.putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, new ComponentName[] { getComponentName() });
        return ch;
    }

    void viewPdf(final Uri uri) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                Intent view = new Intent(Intent.ACTION_VIEW);
                view.setDataAndType(uri, "application/pdf");
                view.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                boolean hasDefaultViewer = false;
                try {
                    ResolveInfo def = getPackageManager().resolveActivity(view, PackageManager.MATCH_DEFAULT_ONLY);
                    if (def != null && def.activityInfo != null) {
                        String pkg = String.valueOf(def.activityInfo.packageName);
                        String cls = String.valueOf(def.activityInfo.name);
                        hasDefaultViewer = !pkg.equals(getPackageName()) && !"android".equals(pkg)
                                && !cls.contains("Resolver") && !cls.contains("Chooser");
                    }
                } catch (Throwable ignored) {
                    // fall through to the chooser
                }
                try {
                    startActivity(hasDefaultViewer ? view : chooser(view, "Open PDF with"));
                } catch (ActivityNotFoundException e) {
                    toast("No app on this phone can open PDFs.");
                } catch (SecurityException e) {
                    toast("The PDF viewer could not be started.");
                }
            }
        });
    }

    void sharePdf(final Uri uri) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType("application/pdf");
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.setClipData(ClipData.newRawUri("PDF", uri));
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                try {
                    startActivity(chooser(send, "Share PDF"));
                } catch (ActivityNotFoundException e) {
                    toast("No app can receive this.");
                }
            }
        });
    }

    void shareText(final String subject, final String text) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType("text/plain");
                send.putExtra(Intent.EXTRA_TEXT, text == null ? "" : text);
                if (subject != null && !subject.isEmpty()) send.putExtra(Intent.EXTRA_SUBJECT, subject);
                try {
                    startActivity(chooser(send, "Share"));
                } catch (ActivityNotFoundException e) {
                    toast("No app can receive this.");
                } catch (RuntimeException e) {
                    toast("That is too much text to share at once.");
                }
            }
        });
    }

    void copyText(final String text) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("Citation", text == null ? "" : text));
            }
        });
    }

    void openUrl(final String url) {
        if (!Bridge.isWebUrl(url)) return;
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (ActivityNotFoundException e) {
                    toast("No browser is installed.");
                }
            }
        });
    }

    void toast(final String message) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                Toast.makeText(MainActivity.this, message, Toast.LENGTH_LONG).show();
            }
        });
    }

    // ------------------------------------------------------------------ state the page asks for

    String info() {
        try {
            JSONObject o = new JSONObject();
            o.put("version", versionName);
            o.put("versionCode", versionCode);
            o.put("sdk", Build.VERSION.SDK_INT);
            o.put("night", nightMode());
            o.put("debug", debuggable());
            return o.toString();
        } catch (Exception e) {
            return "{}";
        }
    }

    /** Colours the status and navigation bars to match the page's theme. */
    @SuppressWarnings("deprecation")
    void setChrome(final String colour, final boolean dark) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                int c;
                try {
                    c = Color.parseColor(colour);
                } catch (RuntimeException e) {
                    return;
                }
                Window w = getWindow();
                w.setStatusBarColor(c);
                // before Android 8 the navigation bar cannot show dark icons, so it stays dark on a light page
                w.setNavigationBarColor(!dark && Build.VERSION.SDK_INT < 26 ? Color.BLACK : c);
                View decor = w.getDecorView();
                int flags = decor.getSystemUiVisibility();
                int light = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | (Build.VERSION.SDK_INT >= 26 ? View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : 0);
                decor.setSystemUiVisibility(dark ? (flags & ~light) : (flags | light));
                w.setBackgroundDrawable(new ColorDrawable(c));
                if (web != null) web.setBackgroundColor(c);
            }
        });
    }
}
