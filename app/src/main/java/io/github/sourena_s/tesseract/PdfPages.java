package io.github.sourena_s.tesseract;

import android.graphics.pdf.PdfRenderer;
import android.graphics.pdf.PdfRendererPreV;
import android.graphics.pdf.content.PdfPageLinkContent;
import android.graphics.pdf.content.PdfPageTextContent;
import android.net.Uri;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import android.os.ext.SdkExtensions;

import java.io.File;
import java.util.List;

/**
 * Text and link targets of a PDF's first pages, read with the platform's own PDF engine.
 * Available on Android 15 and later, and on Android 12 to 14 once a system update has delivered the
 * PDF module (SDK extension 13). On older phones this returns nothing and PdfHints works alone.
 * Kept in its own class so that phones without these APIs never load it.
 */
final class PdfPages {

    private PdfPages() { }

    static boolean available() {
        if (Build.VERSION.SDK_INT >= 35) return true;
        if (Build.VERSION.SDK_INT >= 31) {
            try {
                return SdkExtensions.getExtensionVersion(Build.VERSION_CODES.S) >= 13;
            } catch (Throwable t) {
                return false;
            }
        }
        return false;
    }

    /** withLinks: also list link targets, as "/URI (target)" lines so PdfHints ranks them like link annotations. */
    static String firstPages(File file, int maxPages, boolean withLinks) {
        try {
            if (Build.VERSION.SDK_INT >= 35) return modern(file, maxPages, withLinks);
            if (available()) return backported(file, maxPages, withLinks);
        } catch (Throwable t) {
            // protected or damaged file, or the module misbehaves: do without
        }
        return "";
    }

    private static String modern(File file, int maxPages, boolean withLinks) throws Exception {
        StringBuilder sb = new StringBuilder();
        PdfRenderer renderer = new PdfRenderer(ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY));
        try {
            int n = Math.min(maxPages, renderer.getPageCount());
            for (int i = 0; i < n; i++) {
                PdfRenderer.Page page = renderer.openPage(i);
                try {
                    append(sb, withLinks ? page.getLinkContents() : null, page.getTextContents());
                } finally {
                    page.close();
                }
            }
        } finally {
            renderer.close();
        }
        return sb.toString();
    }

    private static String backported(File file, int maxPages, boolean withLinks) throws Exception {
        StringBuilder sb = new StringBuilder();
        PdfRendererPreV renderer = new PdfRendererPreV(ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY));
        try {
            int n = Math.min(maxPages, renderer.getPageCount());
            for (int i = 0; i < n; i++) {
                PdfRendererPreV.Page page = renderer.openPage(i);
                try {
                    append(sb, withLinks ? page.getLinkContents() : null, page.getTextContents());
                } finally {
                    page.close();
                }
            }
        } finally {
            renderer.close();
        }
        return sb.toString();
    }

    private static void append(StringBuilder sb, List<PdfPageLinkContent> links, List<PdfPageTextContent> texts) {
        if (links != null) {
            for (PdfPageLinkContent link : links) {
                Uri uri = link.getUri();
                if (uri != null) sb.append("/URI (").append(uri.toString()).append(")\n");
            }
        }
        if (texts != null) {
            for (PdfPageTextContent text : texts) {
                String t = text.getText();
                if (t != null) sb.append(t).append('\n');
            }
        }
    }
}
