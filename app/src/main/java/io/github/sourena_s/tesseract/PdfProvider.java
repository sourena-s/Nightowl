package io.github.sourena_s.tesseract;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;
import java.util.List;

/**
 * Lends one stored PDF at a time to another app (a PDF viewer, a share target), read-only.
 * Not exported: other apps only reach a file through the one-off permission attached to the
 * intent that opens or shares it.
 *
 * content://(authority)/pdf/(stored file name)/(name to show).pdf
 */
public final class PdfProvider extends ContentProvider {

    static Uri uriFor(String authority, String storedName, String displayName) {
        String shown = displayName == null || displayName.isEmpty() ? storedName : displayName;
        return new Uri.Builder().scheme("content").authority(authority)
                .appendPath("pdf").appendPath(storedName).appendPath(shown).build();
    }

    /** Where the camera app writes the photo to be read for a reference. */
    static File captureFile(android.content.Context c) {
        File dir = new File(c.getCacheDir(), "capture");
        if (!dir.isDirectory()) dir.mkdirs();
        return new File(dir, "photo.jpg");
    }

    static Uri captureUri(String authority) {
        return new Uri.Builder().scheme("content").authority(authority).appendPath("capture").appendPath("photo.jpg").build();
    }

    private File resolve(Uri uri) {
        List<String> parts = uri.getPathSegments();
        if (parts == null || parts.size() < 2 || !"pdf".equals(parts.get(0)) || getContext() == null) return null;
        File f = Library.get(getContext()).pdfFile(parts.get(1));
        return f != null && f.isFile() ? f : null;
    }

    private static String shownName(Uri uri) {
        List<String> parts = uri.getPathSegments();
        String name = parts.size() >= 3 ? parts.get(2) : parts.get(parts.size() - 1);
        return name.toLowerCase(java.util.Locale.ROOT).endsWith(".pdf") ? name : name + ".pdf";
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public String getType(Uri uri) {
        List<String> parts = uri.getPathSegments();
        if (parts != null && !parts.isEmpty() && "capture".equals(parts.get(0))) return "image/jpeg";
        return "application/pdf";
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        List<String> parts = uri.getPathSegments();
        if (parts != null && parts.size() == 2 && "capture".equals(parts.get(0)) && "photo.jpg".equals(parts.get(1)) && getContext() != null) {
            return ParcelFileDescriptor.open(captureFile(getContext()), ParcelFileDescriptor.parseMode(mode == null ? "r" : mode));
        }
        if (mode != null && !"r".equals(mode)) throw new FileNotFoundException("read-only");
        File f = resolve(uri);
        if (f == null) throw new FileNotFoundException(String.valueOf(uri));
        return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) {
        File f = resolve(uri);
        String[] cols = projection != null ? projection : new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE };
        MatrixCursor cursor = new MatrixCursor(cols, 1);
        if (f == null) return cursor;
        Object[] row = new Object[cols.length];
        for (int i = 0; i < cols.length; i++) {
            if (OpenableColumns.DISPLAY_NAME.equals(cols[i])) row[i] = shownName(uri);
            else if (OpenableColumns.SIZE.equals(cols[i])) row[i] = f.length();
            else row[i] = null;
        }
        cursor.addRow(row);
        return cursor;
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        throw new UnsupportedOperationException("read-only");
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
        throw new UnsupportedOperationException("read-only");
    }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) {
        throw new UnsupportedOperationException("read-only");
    }
}
