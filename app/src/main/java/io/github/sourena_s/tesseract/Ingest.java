package io.github.sourena_s.tesseract;

import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.OpenableColumns;

import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.Closeable;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Takes in a file that was shared to the app, opened with it, or picked in it. A PDF is copied into
 * the app's own storage and examined for a DOI; anything else is read as the text of a citation export.
 * Runs on a background thread and reports through the event queue.
 */
final class Ingest {

    private static final int MAX_TEXT_BYTES = 24 * 1024 * 1024;
    private static final long MAX_PDF_BYTES = 400L * 1024 * 1024;

    private Ingest() { }

    /** token: when the user picked a PDF for one particular reference, that reference's id; otherwise null. */
    static void read(Context context, Uri uri, String token) {
        Library lib = Library.get(context);
        InputStream raw = null;
        File stored = null;
        try {
            String name = displayName(context, uri);
            raw = context.getContentResolver().openInputStream(uri);
            if (raw == null) throw new IOException("no stream");
            BufferedInputStream in = new BufferedInputStream(raw, 1 << 16);
            in.mark(4096);
            byte[] head = new byte[1024];
            int n = fill(in, head);
            in.reset();

            if (isPdf(head, n)) {
                stored = lib.newPdfFile();
                long size = copy(in, stored, MAX_PDF_BYTES);
                if (size < 0) {
                    stored.delete();
                    lib.post(Library.error("That PDF is larger than 400 MB, too large to keep."));
                    return;
                }
                PdfHints.Result hint = PdfHints.scan(stored);
                if (hint.rank < PdfHints.RANK_METADATA && Build.VERSION.SDK_INT >= 31) {
                    // the platform can read the first pages properly: trust that over guesses from raw bytes
                    PdfHints.Result fromPages = new PdfHints.Result();
                    PdfHints.consider(fromPages, PdfPages.firstPages(stored, 2, true));
                    if (fromPages.rank > PdfHints.RANK_NONE) {
                        hint.doi = fromPages.doi;
                        hint.rank = fromPages.rank;
                    }
                }
                JSONObject ev = Library.event("pdf");
                ev.put("file", stored.getName());
                ev.put("name", name.isEmpty() ? "document.pdf" : name);
                ev.put("size", size);
                ev.put("doi", hint.doi);
                ev.put("title", hint.title);
                ev.put("sure", hint.rank == PdfHints.RANK_METADATA);
                if (token != null) ev.put("token", token);
                lib.post(ev);
                return;
            }

            if (token != null) {
                lib.post(Library.error("That file is not a PDF."));
                return;
            }
            if (isImage(head, n)) {
                // a screenshot or photo of a reference: read its text on the phone
                File img = new File(context.getCacheDir(), "shared-image");
                if (copy(in, img, 40L * 1024 * 1024) > 0) Ocr.read(context, Uri.fromFile(img));
                img.delete();
                return;
            }
            byte[] data = readAll(in, MAX_TEXT_BYTES);
            if (data == null) {
                lib.post(Library.error("That file is too large to be a citation export."));
                return;
            }
            String text = TextDecode.decode(data);
            if (TextDecode.looksBinary(text)) {
                lib.post(Library.error("Tesseract cannot read this kind of file. It takes citation exports and PDFs."));
                return;
            }
            JSONObject ev = Library.event("text");
            ev.put("name", name);
            ev.put("text", text);
            lib.post(ev);
        } catch (Throwable t) {
            if (stored != null) stored.delete();
            lib.post(Library.error("The file could not be read."));
        } finally {
            close(raw);
        }
    }

    static String displayName(Context context, Uri uri) {
        String name = null;
        if ("content".equals(uri.getScheme())) {
            Cursor c = null;
            try {
                c = context.getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null);
                if (c != null && c.moveToFirst()) {
                    int col = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                    if (col >= 0) name = c.getString(col);
                }
            } catch (Exception ignored) {
                // some providers refuse queries; fall back to the path
            } finally {
                if (c != null) c.close();
            }
        }
        if (name == null || name.isEmpty()) name = uri.getLastPathSegment();
        if (name == null) return "";
        int slash = name.lastIndexOf('/');
        return slash >= 0 ? name.substring(slash + 1) : name;
    }

    private static boolean isPdf(byte[] head, int n) {
        for (int i = 0; i + 4 < n; i++) {
            if (head[i] == '%' && head[i + 1] == 'P' && head[i + 2] == 'D' && head[i + 3] == 'F' && head[i + 4] == '-') return true;
        }
        return false;
    }

    private static boolean isImage(byte[] h, int n) {
        if (n >= 3 && (h[0] & 0xFF) == 0xFF && (h[1] & 0xFF) == 0xD8 && (h[2] & 0xFF) == 0xFF) return true;
        if (n >= 4 && (h[0] & 0xFF) == 0x89 && h[1] == 'P' && h[2] == 'N' && h[3] == 'G') return true;
        return n >= 12 && h[0] == 'R' && h[1] == 'I' && h[2] == 'F' && h[3] == 'F' && h[8] == 'W' && h[9] == 'E' && h[10] == 'B' && h[11] == 'P';
    }

    private static int fill(InputStream in, byte[] buf) throws IOException {
        int total = 0;
        while (total < buf.length) {
            int n = in.read(buf, total, buf.length - total);
            if (n < 0) break;
            total += n;
        }
        return total;
    }

    /** Copies the stream to a file. Returns the size, or -1 (and stops) if it exceeds max. */
    static long copy(InputStream in, File out, long max) throws IOException {
        OutputStream os = new FileOutputStream(out);
        try {
            byte[] buf = new byte[1 << 16];
            long total = 0;
            int n;
            while ((n = in.read(buf)) >= 0) {
                total += n;
                if (total > max) return -1;
                os.write(buf, 0, n);
            }
            return total;
        } finally {
            close(os);
        }
    }

    /** Reads the whole stream, or returns null if it exceeds max. */
    static byte[] readAll(InputStream in, int max) throws IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream(1 << 16);
        byte[] buf = new byte[1 << 16];
        int n;
        while ((n = in.read(buf)) >= 0) {
            if (bos.size() + n > max) return null;
            bos.write(buf, 0, n);
        }
        return bos.toByteArray();
    }

    static void close(Closeable c) {
        if (c == null) return;
        try {
            c.close();
        } catch (IOException ignored) {
            // nothing useful to do
        }
    }
}
