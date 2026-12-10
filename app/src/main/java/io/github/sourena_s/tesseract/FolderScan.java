package io.github.sourena_s.tesseract;

import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.DocumentsContract;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Locale;

/**
 * Import papers from a folder: finds the PDFs in a folder the person picked (and its subfolders, a few levels deep),
 * copies each one under the size limit into the library's PDF store and reads which article it is (PdfHints, then the
 * first pages where the phone can read them). The page then looks each one up and asks which to add; it deletes the
 * copies it does not keep. Events: "folderscan" { done, total } while working, then "folderpdfs" { items, skipped }.
 */
final class FolderScan {

    static final long MAX_BYTES = 100L * 1024 * 1024;
    private static final int MAX_FILES = 300;
    private static final int MAX_DEPTH = 4;

    private FolderScan() { }

    private static final class Found {
        Uri uri;
        String name;
        long size;
    }

    static void scan(Context c, Uri tree) {
        Library lib = Library.get(c);
        ArrayList<Found> pdfs = new ArrayList<Found>();
        int[] skipped = { 0 };
        try {
            walk(c, tree, DocumentsContract.getTreeDocumentId(tree), 0, pdfs, skipped);
        } catch (RuntimeException e) {
            lib.post(Library.error("That folder could not be read."));
            return;
        }
        JSONArray items = new JSONArray();
        for (int i = 0; i < pdfs.size(); i++) {
            Found f = pdfs.get(i);
            try {
                lib.post(Library.event("folderscan").put("done", i).put("total", pdfs.size()).put("name", f.name));
            } catch (JSONException ignored) {
                // constant keys
            }
            File stored = null;
            InputStream in = null;
            try {
                in = c.getContentResolver().openInputStream(f.uri);
                if (in == null) continue;
                stored = lib.newPdfFile();
                long size = Ingest.copy(in, stored, MAX_BYTES);
                if (size <= 0) { stored.delete(); skipped[0]++; continue; }
                PdfHints.Result hint = PdfHints.scan(stored);
                if (hint.rank < PdfHints.RANK_METADATA && Build.VERSION.SDK_INT >= 31) {
                    PdfHints.Result fromPages = new PdfHints.Result();
                    PdfHints.consider(fromPages, PdfPages.firstPages(stored, 2, true));
                    if (fromPages.rank > PdfHints.RANK_NONE) {
                        hint.doi = fromPages.doi;
                        hint.rank = fromPages.rank;
                    }
                }
                items.put(new JSONObject().put("file", stored.getName()).put("name", f.name).put("size", size)
                        .put("doi", hint.doi).put("title", hint.title));
            } catch (Throwable t) {
                if (stored != null) stored.delete();
                skipped[0]++;
            } finally {
                Ingest.close(in);
            }
        }
        try {
            lib.post(Library.event("folderpdfs").put("items", items).put("skipped", skipped[0]));
        } catch (JSONException ignored) {
            // constant keys
        }
    }

    private static void walk(Context c, Uri tree, String docId, int depth, ArrayList<Found> out, int[] skipped) {
        if (depth > MAX_DEPTH || out.size() >= MAX_FILES) return;
        Uri kids = DocumentsContract.buildChildDocumentsUriUsingTree(tree, docId);
        Cursor cur = c.getContentResolver().query(kids, new String[] { DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_SIZE,
                DocumentsContract.Document.COLUMN_MIME_TYPE }, null, null, null);
        if (cur == null) return;
        ArrayList<String> folders = new ArrayList<String>();
        try {
            while (cur.moveToNext() && out.size() < MAX_FILES) {
                String id = cur.getString(0), name = cur.getString(1), mime = cur.getString(3);
                long size = cur.isNull(2) ? 0 : cur.getLong(2);
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) { folders.add(id); continue; }
                boolean pdf = "application/pdf".equals(mime) || (name != null && name.toLowerCase(Locale.ROOT).endsWith(".pdf"));
                if (!pdf) continue;
                if (size > MAX_BYTES) { skipped[0]++; continue; }
                Found f = new Found();
                f.uri = DocumentsContract.buildDocumentUriUsingTree(tree, id);
                f.name = name == null ? "document.pdf" : name;
                f.size = size;
                out.add(f);
            }
        } finally {
            cur.close();
        }
        for (String id : folders) walk(c, tree, id, depth + 1, out, skipped);
    }
}
