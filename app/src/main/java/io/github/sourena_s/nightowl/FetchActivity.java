package io.github.sourena_s.nightowl;

import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.ViewGroup;
import android.webkit.CookieManager;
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

/**
 * Some sites (bioRxiv, medRxiv) put a Cloudflare bot check in front of their PDFs, which a plain download cannot
 * pass. This screen opens the PDF address in a real browser view, which passes the check (or lets the user tick
 * it), catches the PDF when the site hands it over, and closes itself. The result is a "download" event.
 */
public class FetchActivity extends Activity {

    static final String EXTRA_URL = "url", EXTRA_TOKEN = "token", EXTRA_NAME = "name";
    private static final long GIVE_UP = 120000;

    private WebView web;
    private String token, name;
    private boolean finished;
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
        String host = Uri.parse(url).getHost();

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
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String scheme = request.getUrl().getScheme();
                return !"https".equals(scheme) && !"http".equals(scheme);
            }
        });
        web.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(final String target, final String userAgent, String disposition, String mime, long length) {
                fetch(target, userAgent);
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

    /** The site released the PDF: download it with the browser's cookies and identity. */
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
