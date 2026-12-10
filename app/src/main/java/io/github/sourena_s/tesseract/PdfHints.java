package io.github.sourena_s.tesseract;

import java.io.File;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.DataFormatException;
import java.util.zip.Inflater;

/**
 * Finds which article a PDF is, without a PDF library: looks for a DOI or arXiv number in the embedded
 * metadata (XMP, document information), in link targets and in the page text of uncompressed and
 * Flate-compressed streams. The result is a hint that the app confirms online. No Android dependencies.
 */
final class PdfHints {

    /** Where the identifier was found, strongest first. */
    static final int RANK_METADATA = 3, RANK_LINK = 2, RANK_TEXT = 1, RANK_NONE = 0;

    static final class Result {
        String doi = "";
        String title = "";
        int rank = RANK_NONE;
    }

    private static final int HEAD_BYTES = 3 * 1024 * 1024;
    private static final int TAIL_BYTES = 1024 * 1024;
    private static final int MAX_INFLATED_CHARS = 6000000;
    private static final int MAX_STREAM_CHARS = 1500000;

    private static final Pattern DOI = Pattern.compile("10\\.\\d{4,9}/[^\\s\"<>]+");
    private static final Pattern ARXIV = Pattern.compile("(?i)arxiv(?::\\s?|\\.org/(?:abs|pdf)/)(\\d{4}\\.\\d{4,5})");
    private static final String DOI_PREFIX = "(?:doi:?\\s*|https?://(?:dx\\.)?doi\\.org/)?$";
    private static final Pattern BEFORE_METADATA = Pattern.compile(
            "(?:(?:prism:doi|pdfx:doi|crossmark:doi|pdfx:wps-articledoi|prism:url|pdfaid:doi)\\s*(?:>|=\\s*[\"'])"
                    + "|dc:identifier\\s*>[\\s\\S]{0,60}"
                    + "|/doi\\s*\\(|/wps-articledoi\\s*\\("
                    + "|/subject\\s*\\([\\s\\S]{0,80})" + DOI_PREFIX);
    private static final Pattern BEFORE_LINK = Pattern.compile("(?:/uri\\s*\\(\\s*https?://[^\\s)]{0,80}|doi\\.org/)$");
    private static final Pattern BEFORE_LABEL = Pattern.compile("doi\\s*[:=]?\\s*$");
    private static final Pattern TJ_GLUE = Pattern.compile("\\)\\s*-?\\d+(?:\\.\\d+)?\\s*\\(");
    private static final Pattern XMP_TITLE = Pattern.compile("<dc:title>[\\s\\S]{0,200}?<rdf:li[^>]*>([^<]{4,400})</rdf:li>");
    private static final Pattern INFO_TITLE = Pattern.compile("/Title\\s*\\(");
    private static final Pattern INFO_TITLE_HEX = Pattern.compile("/Title\\s*<([0-9A-Fa-f\\s]{8,2000})>");
    private static final Pattern JUNK_TITLE = Pattern.compile(
            "(?i)^(?:untitled.*|title|microsoft word.*|powerpoint.*|doi:.*|10\\.\\d{4,9}/.*|pii:.*|.*\\.(?:pdf|docx?|tex|dvi|indd|qxd|ps|rtf|fm)|[\\w.-]+)$");

    private PdfHints() { }

    static Result scan(File file) {
        Result r = new Result();
        try {
            byte[] bytes = readEnds(file);
            String raw = new String(bytes, StandardCharsets.ISO_8859_1);
            consider(r, raw);
            r.title = title(raw);
            if (r.rank < RANK_METADATA || r.title.isEmpty()) {
                String inflated = TJ_GLUE.matcher(inflateStreams(bytes, raw)).replaceAll("");
                consider(r, inflated);
                if (r.title.isEmpty()) r.title = title(inflated);
            }
        } catch (Throwable ignored) {
            // a hint is optional; the user can still attach the file by hand
        }
        return r;
    }

    /** Looks for identifiers in text and keeps the best-placed one in r. */
    static void consider(Result r, String text) {
        if (text == null || text.isEmpty() || r.rank == RANK_METADATA) return;
        Matcher m = DOI.matcher(text);
        int seen = 0;
        while (m.find() && seen < 2000) {
            seen++;
            String before = text.substring(Math.max(0, m.start() - 110), m.start()).toLowerCase(Locale.ROOT);
            int rank;
            if (BEFORE_METADATA.matcher(before).find()) rank = RANK_METADATA;
            else if (BEFORE_LINK.matcher(before).find()) rank = RANK_LINK;
            else if (BEFORE_LABEL.matcher(before).find()) rank = RANK_TEXT;
            else continue;
            if (rank <= r.rank) continue;
            String doi = tidy(m.group());
            if (doi.isEmpty()) continue;
            r.doi = doi;
            r.rank = rank;
            if (rank == RANK_METADATA) return;
        }
        if (r.rank < RANK_LINK) {
            Matcher a = ARXIV.matcher(text);
            if (a.find()) {
                r.doi = "10.48550/arXiv." + a.group(1);
                r.rank = RANK_LINK;
            }
        }
    }

    /** Cuts a raw match back to the DOI itself. */
    static String tidy(String s) {
        s = s.replace("\\(", "(").replace("\\)", ")").replace("\\/", "/").replace("&amp;", "&");
        int depth = 0, end = s.length();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '(') depth++;
            else if (c == ')') {
                if (depth == 0) { end = i; break; }
                depth--;
            } else if (c == ']' || c == '}' || c == '\\' || c == '\'' || c == '&' || c == '|' || c == '^' || c > 126 || c < 33) {
                end = i;
                break;
            }
        }
        s = s.substring(0, end);
        while (!s.isEmpty() && ".,;:-_/".indexOf(s.charAt(s.length() - 1)) >= 0) s = s.substring(0, s.length() - 1);
        int slash = s.indexOf('/');
        if (slash < 0 || s.length() - slash < 3 || s.length() > 200) return "";
        return s;
    }

    // ------------------------------------------------------------------ title

    static String title(String text) {
        Matcher hex = INFO_TITLE_HEX.matcher(text);
        if (hex.find()) {
            String t = clean(decodeHex(hex.group(1)));
            if (!t.isEmpty()) return t;
        }
        Matcher info = INFO_TITLE.matcher(text);
        int guard = 0;
        while (info.find() && guard++ < 20) {
            String t = clean(literal(text, info.end()));
            if (!t.isEmpty()) return t;
        }
        Matcher xmp = XMP_TITLE.matcher(text);
        if (xmp.find()) {
            String t = xmp.group(1);
            try {
                t = new String(t.getBytes(StandardCharsets.ISO_8859_1), StandardCharsets.UTF_8);
            } catch (Exception ignored) {
                // keep as read
            }
            return clean(t.replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'"));
        }
        return "";
    }

    private static String clean(String t) {
        if (t == null) return "";
        t = t.replaceAll("[\\x00-\\x1F]+", " ").replaceAll("\\s+", " ").trim();
        if (t.length() < 8 || t.length() > 300 || t.indexOf(' ') < 0) return "";
        if (JUNK_TITLE.matcher(t).matches()) return "";
        // a real title has words; production codes such as "nature14539 436..444" do not
        int words = 0;
        for (String token : t.split(" ")) {
            int a = 0, b = token.length();
            while (a < b && !Character.isLetter(token.charAt(a))) a++;
            while (b > a && !Character.isLetter(token.charAt(b - 1))) b--;
            if (b - a < 2) continue;
            boolean wordLike = true;
            for (int i = a; i < b && wordLike; i++) {
                char c = token.charAt(i);
                wordLike = Character.isLetter(c) || c == '-' || c == '\'';
            }
            if (wordLike) words++;
        }
        return words >= 3 ? t : "";
    }

    /** Reads a PDF literal string that starts right after its opening parenthesis. */
    private static String literal(String text, int start) {
        StringBuilder sb = new StringBuilder();
        int depth = 1;
        int limit = Math.min(text.length(), start + 2000);
        for (int i = start; i < limit; i++) {
            char c = text.charAt(i);
            if (c == '\\' && i + 1 < limit) {
                char n = text.charAt(++i);
                if (n == 'n' || n == 'r' || n == 't') sb.append(' ');
                else if (n >= '0' && n <= '7') {
                    int v = n - '0', digits = 1;
                    while (digits < 3 && i + 1 < limit && text.charAt(i + 1) >= '0' && text.charAt(i + 1) <= '7') {
                        v = v * 8 + (text.charAt(++i) - '0');
                        digits++;
                    }
                    sb.append((char) (v & 0xFF));
                } else if (n == '\n' || n == '\r') {
                    // line continuation
                } else sb.append(n);
            } else if (c == '(') {
                depth++;
                sb.append(c);
            } else if (c == ')') {
                depth--;
                if (depth == 0) return decodeText(sb.toString());
                sb.append(c);
            } else sb.append(c);
        }
        return "";
    }

    /** PDF text strings are UTF-16BE when they start with the byte-order mark, otherwise (near enough) Latin-1. */
    private static String decodeText(String latin1) {
        if (latin1.length() >= 2 && latin1.charAt(0) == 0xFE && latin1.charAt(1) == 0xFF) {
            byte[] b = latin1.substring(2).getBytes(StandardCharsets.ISO_8859_1);
            return new String(b, 0, b.length - (b.length % 2), StandardCharsets.UTF_16BE);
        }
        if (latin1.length() >= 3 && latin1.charAt(0) == 0xEF && latin1.charAt(1) == 0xBB && latin1.charAt(2) == 0xBF) {
            return new String(latin1.substring(3).getBytes(StandardCharsets.ISO_8859_1), StandardCharsets.UTF_8);
        }
        return latin1;
    }

    private static String decodeHex(String hex) {
        hex = hex.replaceAll("\\s+", "");
        if (hex.length() % 2 == 1) hex = hex + "0";
        StringBuilder sb = new StringBuilder(hex.length() / 2);
        for (int i = 0; i + 1 < hex.length(); i += 2) {
            sb.append((char) Integer.parseInt(hex.substring(i, i + 2), 16));
        }
        return decodeText(sb.toString());
    }

    // ------------------------------------------------------------------ bytes

    private static byte[] readEnds(File file) throws IOException {
        RandomAccessFile in = new RandomAccessFile(file, "r");
        try {
            long len = in.length();
            if (len <= HEAD_BYTES + TAIL_BYTES) {
                byte[] all = new byte[(int) len];
                in.readFully(all);
                return all;
            }
            byte[] both = new byte[HEAD_BYTES + 1 + TAIL_BYTES];
            in.readFully(both, 0, HEAD_BYTES);
            both[HEAD_BYTES] = '\n';
            in.seek(len - TAIL_BYTES);
            in.readFully(both, HEAD_BYTES + 1, TAIL_BYTES);
            return both;
        } finally {
            in.close();
        }
    }

    /** Inflates the Flate streams that can hold text, annotations or object streams; skips images and fonts. */
    private static String inflateStreams(byte[] bytes, String raw) {
        StringBuilder out = new StringBuilder();
        Inflater inflater = new Inflater();
        byte[] buf = new byte[65536];
        long deadline = System.currentTimeMillis() + 2500;
        int pos = 0, streams = 0;
        try {
            while (streams < 600 && out.length() < MAX_INFLATED_CHARS && System.currentTimeMillis() < deadline) {
                int s = raw.indexOf("stream", pos);
                if (s < 0) break;
                pos = s + 6;
                if (s >= 3 && raw.startsWith("end", s - 3)) continue;
                int obj = raw.lastIndexOf(" obj", s);
                String dict = raw.substring(Math.max(Math.max(0, s - 1500), obj < 0 ? 0 : obj), s);
                if (!dict.contains("FlateDecode")) continue;
                if (dict.contains("/Image") || dict.contains("DCTDecode") || dict.contains("JPXDecode") || dict.contains("CCITTFax")
                        || dict.contains("JBIG2") || dict.contains("/FontFile") || dict.contains("/Length1") || dict.contains("/XRef")) continue;
                int data = pos;
                if (data < bytes.length && bytes[data] == '\r') data++;
                if (data < bytes.length && bytes[data] == '\n') data++;
                if (data >= bytes.length) break;
                inflater.reset();
                inflater.setInput(bytes, data, bytes.length - data);
                int total = 0;
                try {
                    while (!inflater.finished() && total < MAX_STREAM_CHARS) {
                        int n = inflater.inflate(buf);
                        if (n == 0) {
                            if (inflater.needsInput() || inflater.needsDictionary()) break;
                        } else {
                            out.append(new String(buf, 0, n, StandardCharsets.ISO_8859_1));
                            total += n;
                        }
                    }
                } catch (DataFormatException notFlate) {
                    // encrypted or damaged stream
                }
                out.append('\n');
                streams++;
                long used = inflater.getBytesRead();
                if (used > 0 && used < Integer.MAX_VALUE - data) pos = Math.max(pos, data + (int) used);
            }
        } finally {
            inflater.end();
        }
        return out.toString();
    }
}
