package io.github.sourena_s.tesseract;

import android.content.Context;
import android.net.Uri;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.zip.Deflater;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

/**
 * A backup is one zip file: library.json (every record, written by the web layer) and pdfs/ with the
 * attached files. Restoring never overwrites: files that clash are stored under a new name and the
 * web layer is told, so it can point the restored records at them.
 */
final class Backup {

    private static final int MAX_JSON_BYTES = 256 * 1024 * 1024;
    private static final long MAX_PDF_BYTES = 400L * 1024 * 1024;

    private Backup() { }

    /** withPdfs false: a Tesseract profile, library.json alone (the logic, Concepts, keywords and records), packed tight. */
    static void write(Context context, Uri target, File libraryJson, String shownName, boolean withPdfs) {
        Library lib = Library.get(context);
        JSONObject ev = Library.event("saved");
        OutputStream os = null;
        try {
            ev.put("what", withPdfs ? "backup" : "profile");
            ev.put("name", shownName);
            os = context.getContentResolver().openOutputStream(target);
            if (os == null) throw new IOException("no stream");
            ZipOutputStream zip = new ZipOutputStream(new BufferedOutputStream(os, 1 << 16));
            zip.setLevel(withPdfs ? Deflater.BEST_SPEED : Deflater.BEST_COMPRESSION);
            zip.putNextEntry(new ZipEntry("library.json"));
            pour(libraryJson, zip);
            zip.closeEntry();
            int pdfs = 0;
            File[] files = withPdfs ? lib.pdfDir().listFiles() : null;
            if (files != null) {
                for (File f : files) {
                    if (!f.isFile() || lib.pdfFile(f.getName()) == null || f.getName().endsWith(".part")) continue;
                    ZipEntry entry = new ZipEntry("pdfs/" + f.getName());
                    entry.setTime(f.lastModified());
                    zip.putNextEntry(entry);
                    pour(f, zip);
                    zip.closeEntry();
                    pdfs++;
                }
            }
            zip.finish();
            zip.flush();
            zip.close();
            os = null;
            ev.put("ok", true);
            ev.put("pdfs", pdfs);
        } catch (Throwable t) {
            try {
                ev.put("ok", false);
                ev.put("message", "The backup could not be written.");
            } catch (Exception ignored) {
                // constant values
            }
        } finally {
            Ingest.close(os);
            libraryJson.delete();
        }
        lib.post(ev);
    }

    static void read(Context context, Uri source) {
        Library lib = Library.get(context);
        JSONObject ev = Library.event("restore");
        InputStream is = null;
        try {
            is = context.getContentResolver().openInputStream(source);
            if (is == null) throw new IOException("no stream");
            BufferedInputStream buffered = new BufferedInputStream(is, 1 << 16);
            // a library .json (tesseract-library.json or one under an earlier name, or the JSON of a backup) instead of a .zip
            buffered.mark(4096);
            int first = buffered.read();
            while (first == ' ' || first == '\n' || first == '\r' || first == '\t' || first == 0xEF || first == 0xBB || first == 0xBF) first = buffered.read();
            buffered.reset();
            if (first == '{') {
                byte[] data = Ingest.readAll(buffered, MAX_JSON_BYTES);
                if (data == null) {
                    ev.put("ok", false).put("message", "That file is too large to be a library.");
                } else {
                    ev.put("ok", true).put("json", new String(data, StandardCharsets.UTF_8)).put("renamed", new JSONObject()).put("files", new JSONArray());
                }
                lib.post(ev);
                return;
            }
            ZipInputStream zip = new ZipInputStream(buffered);
            String json = null;
            JSONObject renamed = new JSONObject();
            JSONArray present = new JSONArray();
            ZipEntry entry;
            while ((entry = zip.getNextEntry()) != null) {
                String name = entry.getName();
                if (entry.isDirectory() || name == null) continue;
                if ("library.json".equals(name)) {
                    byte[] data = Ingest.readAll(zip, MAX_JSON_BYTES);
                    if (data != null) json = new String(data, StandardCharsets.UTF_8);
                } else if (name.startsWith("pdfs/")) {
                    String base = name.substring(5);
                    File dest = lib.pdfFile(base);
                    if (dest == null) continue;   // not a name this app writes: ignore it
                    File part = new File(lib.pdfDir(), "restore-" + UUID.randomUUID().toString().replace("-", "") + ".part");
                    long size = Ingest.copy(zip, part, MAX_PDF_BYTES);
                    if (size < 0) {
                        part.delete();
                    } else if (!dest.exists()) {
                        if (part.renameTo(dest)) present.put(base); else part.delete();
                    } else if (dest.length() == size) {
                        part.delete();
                        present.put(base);
                    } else {
                        File other = lib.newPdfFile();
                        if (part.renameTo(other)) {
                            renamed.put(base, other.getName());
                            present.put(other.getName());
                        } else {
                            part.delete();
                        }
                    }
                }
            }
            if (json == null) {
                ev.put("ok", false);
                ev.put("message", "That file is not a Tesseract backup.");
            } else {
                ev.put("ok", true);
                ev.put("json", json);
                ev.put("renamed", renamed);
                ev.put("files", present);
            }
        } catch (Throwable t) {
            try {
                ev.put("ok", false);
                ev.put("message", "The backup could not be read.");
            } catch (Exception ignored) {
                // constant values
            }
        } finally {
            Ingest.close(is);
        }
        lib.post(ev);
    }

    private static void pour(File from, OutputStream to) throws IOException {
        InputStream in = new FileInputStream(from);
        try {
            byte[] buf = new byte[1 << 16];
            int n;
            while ((n = in.read(buf)) >= 0) to.write(buf, 0, n);
        } finally {
            Ingest.close(in);
        }
    }
}
