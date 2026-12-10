package io.github.sourena_s.tesseract;

import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.DownloadListener;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.io.File;
import java.io.IOException;

/**
 * Some sites (bioRxiv, medRxiv) put a Cloudflare bot check in front of their PDFs, which a plain download cannot
 * pass. This screen opens the PDF address in a real browser view, which passes the check (or lets the user tick
 * it), and then downloads the PDF from inside that browser view: Cloudflare ties its pass to the browser that earned
 * it, so a download by the app's own networking would be stopped again. The PDF reaches the app in pieces through a
 * small JavaScript bridge, and the screen closes itself. The result is a "download" event.
 */
public class FetchActivity extends Activity {

    static final String EXTRA_URL = "url", EXTRA_TOKEN = "token", EXTRA_NAME = "name";
    private static final long GIVE_UP = 120000;

    private WebView web;
    private String token, name, pdfUrl, host, ua;
    private boolean finished, fetching;
    private int tries;
    private java.io.FileOutputStream sink;
    private File part;
    private long expected, written;
    private final Handler main = new Handler(Looper.getMainLooper());

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        token = getIntent().getStringExtra(EXTRA_TOKEN);
        name = getIntent().getStringExtra(EXTRA_NAME);
        final String url = getIntent().getStringExtra(EXTRA_URL);
        if (token == null || url == null || !Bridge.isWebUrl(url)) {
            finish();
            return;
        }
        pdfUrl = url;
        host = Uri.parse(url).getHost();

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setBackgroundColor(Color.BLACK);
        LinearLayout bar = new LinearLayout(this);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        int pad = (int) (12 * getResources().getDisplayMetrics().density);
        bar.setPadding(pad, pad, pad / 2, pad);
        TextView text = new TextView(this);
        text.setTextColor(0xFFECECF0);
        text.setTextSize(14);
        text.setText("Getting the PDF from " + host + ". If the site shows a check, complete it.");
        bar.addView(text, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        Button cancel = new Button(this);
        cancel.setText("Cancel");
        cancel.setOnClickListener(new android.view.View.OnClickListener() {
            @Override
            public void onClick(android.view.View v) {
                fail("Cancelled.");
            }
        });
        bar.addView(cancel);
        box.addView(bar);

        web = new WebView(this);
        box.addView(web, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        setContentView(box);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        // look like the phone's Chrome: Cloudflare's check can refuse an app's browser view outright
        s.setUserAgentString(s.getUserAgentString().replace("; wv)", ")").replaceAll(" Version/\\d+(\\.\\d+)*", ""));
        ua = s.getUserAgentString();
        if (androidx.webkit.WebViewFeature.isFeatureSupported(androidx.webkit.WebViewFeature.REQUESTED_WITH_HEADER_ALLOW_LIST)) {
            androidx.webkit.WebSettingsCompat.setRequestedWithHeaderOriginAllowList(s, java.util.Collections.<String>emptySet());
        }
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);
        web.addJavascriptInterface(new Sink(), "TesseractFetch");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String scheme = request.getUrl().getScheme();
                return !"https".equals(scheme) && !"http".equals(scheme);
            }

            @Override
            public void onPageFinished(WebView view, String loaded) {
                // past the check (or never shown one): fetch the PDF from this page, which is on the site's own address
                if (finished || fetching || loaded == null) return;
                String h = Uri.parse(loaded).getHost();
                if (h == null || !h.equalsIgnoreCase(host)) return;
                view.evaluateJavascript("document.title", new android.webkit.ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String title) {
                        String t = title == null ? "" : title.toLowerCase(java.util.Locale.ROOT);
                        if (t.contains("just a moment") || t.contains("attention required") || t.contains("checking")) return;   // the check is still on show
                        inPage();
                    }
                });
            }
        });
        web.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(final String target, final String userAgent, String disposition, String mime, long length) {
                // the site handed over the PDF as a download: fetch it from a page on the same site, with the same pass
                if (target != null && Bridge.isWebUrl(target)) pdfUrl = target;
                String current = web == null ? null : web.getUrl();
                String h = current == null ? null : Uri.parse(current).getHost();
                if (h != null && h.equalsIgnoreCase(host)) inPage();
                else {
                    web.loadUrl("https://" + host + "/robots.txt");
                }
            }
        });
        web.loadUrl(url);
        main.postDelayed(new Runnable() {
            @Override
            public void run() {
                fail("The site did not hand over the PDF.");
            }
        }, GIVE_UP);
    }

    /** Fetches the PDF inside the page (the browser's own connection and pass) and streams it to the app. */
    private void inPage() {
        if (finished || fetching || web == null) return;
        if (++tries > 6) { fail("The site did not hand over the PDF."); return; }
        fetching = true;
        String js = "(function(u){fetch(u,{credentials:'include',redirect:'follow'}).then(function(r){"
                + "if(!r.ok)throw new Error('The site answered '+r.status);return r.arrayBuffer();}).then(function(b){"
                + "var a=new Uint8Array(b);"
                + "if(a.length<5||a[0]!==37||a[1]!==80||a[2]!==68||a[3]!==70){TesseractFetch.notPdf();return;}"
                + "TesseractFetch.begin(a.length);var C=393216;"
                + "for(var i=0;i<a.length;i+=C){var p=a.subarray(i,Math.min(i+C,a.length)),s='';"
                + "for(var j=0;j<p.length;j+=32768){s+=String.fromCharCode.apply(null,p.subarray(j,Math.min(j+32768,p.length)));}"
                + "if(!TesseractFetch.chunk(btoa(s)))return;}"
                + "TesseractFetch.end();}).catch(function(e){TesseractFetch.error(String(e&&e.message||e));});})("
                + org.json.JSONObject.quote(pdfUrl) + ");";
        web.evaluateJavascript(js, null);
    }

    /** Receives the PDF from the page, in base64 pieces. */
    private final class Sink {
        @JavascriptInterface
        public void begin(long size) {
            try {
                closeSink();
                expected = size;
                written = 0;
                part = Library.get(FetchActivity.this).newPdfFile();
                sink = new java.io.FileOutputStream(part);
            } catch (Exception e) {
                fail("The PDF could not be saved.");
            }
        }

        @JavascriptInterface
        public boolean chunk(String b64) {
            if (sink == null || finished) return false;
            try {
                byte[] bytes = android.util.Base64.decode(b64, android.util.Base64.DEFAULT);
                written += bytes.length;
                if (written > 200L * 1024 * 1024) { fail("The PDF is too large."); return false; }
                sink.write(bytes);
                return true;
            } catch (Exception e) {
                fail("The PDF could not be saved.");
                return false;
            }
        }

        @JavascriptInterface
        public void end() {
            try {
                closeSink();
                if (part == null || part.length() != expected || expected <= 0) { if (part != null) part.delete(); fail("The PDF arrived incomplete."); return; }
                // every page shown here can call this bridge, so what arrived is checked to be a PDF before it is kept
                if (!startsAsPdf(part)) { part.delete(); fail("The site sent a web page, not a PDF."); return; }
                JSONObject ev = Library.event("download");
                ev.put("token", token);
                Downloads.succeed(getApplicationContext(), ev, part, name == null ? part.getName() : name, host);
                done(ev);
            } catch (Throwable t) {
                if (part != null) part.delete();
                fail("The download failed.");
            }
        }

        @JavascriptInterface
        public void notPdf() {
            // most likely the check again: let the person finish it; the next page load tries again
            fetching = false;
        }

        @JavascriptInterface
        public void error(String message) {
            fetching = false;
            closeSink();
            if (part != null) { part.delete(); part = null; }
            // a network error inside the page: try the app's own download once, in case the site allows it
            fetch(pdfUrl, ua);
        }
    }

    /** Whether the file begins as a PDF does ("%PDF-" in its first kilobyte). */
    static boolean startsAsPdf(File f) {
        java.io.FileInputStream in = null;
        try {
            in = new java.io.FileInputStream(f);
            byte[] head = new byte[1024];
            int n = 0, r;
            while (n < head.length && (r = in.read(head, n, head.length - n)) > 0) n += r;
            for (int i = 0; i + 4 < n; i++) {
                if (head[i] == '%' && head[i + 1] == 'P' && head[i + 2] == 'D' && head[i + 3] == 'F' && head[i + 4] == '-') return true;
            }
            return false;
        } catch (IOException e) {
            return false;
        } finally {
            Ingest.close(in);
        }
    }

    private void closeSink() {
        if (sink != null) {
            try { sink.close(); } catch (IOException ignored) { /* closing */ }
            sink = null;
        }
    }

    /** The app's own download with the browser's cookies: works where the site checks cookies only. */
    private void fetch(final String target, final String userAgent) {
        if (finished) return;
        new Thread(new Runnable() {
            @Override
            public void run() {
                Library lib = Library.get(FetchActivity.this);
                File part = lib.newPdfFile();
                try {
                    CookieManager.getInstance().flush();
                    int got = Downloads.get(target, part, userAgent, new java.util.HashMap<String, String>());
                    if (got != Downloads.GOT_PDF) {
                        part.delete();
                        fail("The site sent a web page, not a PDF.");
                        return;
                    }
                    JSONObject ev = Library.event("download");
                    ev.put("token", token);
                    Downloads.succeed(getApplicationContext(), ev, part, name == null ? part.getName() : name, Uri.parse(target).getHost());
                    done(ev);
                } catch (Throwable t) {
                    part.delete();
                    fail("The download failed.");
                }
            }
        }).start();
    }

    private void fail(String message) {
        closeSink();
        try {
            JSONObject ev = Library.event("download");
            ev.put("token", token);
            ev.put("ok", false);
            ev.put("message", message);
            done(ev);
        } catch (Exception ignored) {
            // constant keys
        }
    }

    private synchronized void done(JSONObject ev) {
        if (finished) return;
        finished = true;
        Library.get(this).post(ev);
        main.post(new Runnable() {
            @Override
            public void run() {
                finish();
            }
        });
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        fail("Cancelled.");
    }

    @Override
    protected void onDestroy() {
        main.removeCallbacksAndMessages(null);
        if (!finished) fail("Cancelled.");
        if (web != null) {
            web.stopLoading();
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
