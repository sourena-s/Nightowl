package io.github.sourena_s.tesseract;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.zip.Deflater;

/** PdfHints against hand-made PDF fragments shaped like what publishers produce. */
public class PdfHintsTest {

    private static byte[] latin(String s) {
        return s.getBytes(StandardCharsets.ISO_8859_1);
    }

    private static byte[] deflate(String s) {
        Deflater d = new Deflater();
        d.setInput(latin(s));
        d.finish();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[4096];
        while (!d.finished()) out.write(buf, 0, d.deflate(buf));
        d.end();
        return out.toByteArray();
    }

    /** A file made of the given parts: Strings are written as Latin-1, byte arrays as they are. */
    private static File pdf(Object... parts) throws Exception {
        File f = File.createTempFile("tesseract-test", ".pdf");
        f.deleteOnExit();
        FileOutputStream os = new FileOutputStream(f);
        os.write(latin("%PDF-1.7\n%âãÏÓ\n"));
        for (Object p : parts) os.write(p instanceof byte[] ? (byte[]) p : latin((String) p));
        os.write(latin("\n%%EOF\n"));
        os.close();
        return f;
    }

    private static String flateObject(int number, String dictExtra, String content) {
        byte[] z = deflate(content);
        return number + " 0 obj\n<< /Length " + z.length + " /Filter /FlateDecode " + dictExtra + ">>\nstream\n"
                + new String(z, StandardCharsets.ISO_8859_1) + "\nendstream\nendobj\n";
    }

    @Test
    public void doiInXmpMetadataIsTrusted() throws Exception {
        File f = pdf("1 0 obj\n<< /Type /Metadata /Subtype /XML /Length 300 >>\nstream\n<x:xmpmeta xmlns:x=\"adobe:ns:meta/\"><rdf:RDF>"
                + "<rdf:Description xmlns:prism=\"http://prismstandard.org/namespaces/basic/2.0/\">"
                + "<prism:doi>10.1038/s41586-021-03819-2</prism:doi><dc:title><rdf:Alt><rdf:li xml:lang=\"x-default\">"
                + "Highly accurate protein structure prediction with AlphaFold</rdf:li></rdf:Alt></dc:title>"
                + "</rdf:Description></rdf:RDF></x:xmpmeta>\nendstream\nendobj\n");
        PdfHints.Result r = PdfHints.scan(f);
        assertEquals("10.1038/s41586-021-03819-2", r.doi);
        assertEquals(PdfHints.RANK_METADATA, r.rank);
        assertEquals("Highly accurate protein structure prediction with AlphaFold", r.title);
    }

    @Test
    public void doiInDocumentInformation() throws Exception {
        File f = pdf("5 0 obj\n<< /Title (Deep learning \\(a review\\)) /Subject (Nature 521 \\(2015\\) 436-444. doi:10.1038/nature14539) "
                + "/Creator (Springer) >>\nendobj\n");
        PdfHints.Result r = PdfHints.scan(f);
        assertEquals("10.1038/nature14539", r.doi);
        assertEquals(PdfHints.RANK_METADATA, r.rank);
        assertEquals("Deep learning (a review)", r.title);
    }

    @Test
    public void wileyStyleInfoKeyAndIdentifierWithPrefix() throws Exception {
        assertEquals("10.1002/anie.202100001", PdfHints.scan(pdf("3 0 obj\n<< /WPS-ARTICLEDOI (10.1002/anie.202100001) >>\nendobj\n")).doi);
        PdfHints.Result r = PdfHints.scan(pdf("<dc:identifier>doi:10.1016/j.cell.2020.01.001</dc:identifier>"));
        assertEquals("10.1016/j.cell.2020.01.001", r.doi);
        assertEquals(PdfHints.RANK_METADATA, r.rank);
        r = PdfHints.scan(pdf("<rdf:Description prism:doi=\"10.1126/science.abc1234\" prism:url=\"https://doi.org/10.1126/science.abc1234\"/>"));
        assertEquals("10.1126/science.abc1234", r.doi);
    }

    @Test
    public void linkInsideCompressedObjectStream() throws Exception {
        File f = pdf(flateObject(7, "/Type /ObjStm /N 2 /First 10 ",
                "8 0 9 80 << /Type /Annot /Subtype /Link /A << /S /URI /URI (https://doi.org/10.1101/2023.01.01.522000) >> >> << /X 1 >>"));
        PdfHints.Result r = PdfHints.scan(f);
        assertEquals("10.1101/2023.01.01.522000", r.doi);
        assertEquals(PdfHints.RANK_LINK, r.rank);
    }

    @Test
    public void labelledDoiInKernedPageText() throws Exception {
        File f = pdf(flateObject(4, "", "BT /F1 9 Tf 72 720 Td [(https://doi.or)15(g/10.1038/na)-5(tur)3.5(e14539)] TJ ET\n"
                + "BT 72 700 Td (Received: 25 October 2014) Tj ET"));
        PdfHints.Result r = PdfHints.scan(f);
        assertEquals("10.1038/nature14539", r.doi);
        assertEquals(PdfHints.RANK_LINK, r.rank);

        f = pdf(flateObject(4, "", "BT (DOI: 10.1016/S0092-8674\\(00\\)81683-9) Tj ET"));
        r = PdfHints.scan(f);
        assertEquals("10.1016/S0092-8674(00)81683-9", r.doi);
        assertEquals(PdfHints.RANK_TEXT, r.rank);
    }

    @Test
    public void arxivStampBecomesItsDoi() throws Exception {
        File f = pdf(flateObject(4, "", "BT /F1 20 Tf (arXiv:1412.6980v9  [cs.LG]  30 Jan 2017) Tj ET"));
        PdfHints.Result r = PdfHints.scan(f);
        assertEquals("10.48550/arXiv.1412.6980", r.doi);
        assertEquals("10.48550/arXiv.2101.00001", PdfHints.scan(pdf("<< /S /URI /URI (https://arxiv.org/abs/2101.00001v2) >>")).doi);
    }

    @Test
    public void metadataBeatsLinksAndTextWhereverTheyAre() throws Exception {
        File f = pdf(flateObject(4, "", "BT (doi:10.9999/cited.paper.1) Tj ET"),
                "<< /S /URI /URI (https://doi.org/10.9999/cited.paper.2) >>\n",
                "<prism:doi>10.5555/the.real.one</prism:doi>");
        assertEquals("10.5555/the.real.one", PdfHints.scan(f).doi);
    }

    @Test
    public void unlabelledDoisAreNotGuessed() throws Exception {
        File f = pdf(flateObject(4, "", "BT (12. Smith J. A cited paper. J Test 2001; 10.1234/cited.only.in.refs) Tj ET"));
        PdfHints.Result r = PdfHints.scan(f);
        assertEquals("", r.doi);
        assertEquals(PdfHints.RANK_NONE, r.rank);
    }

    @Test
    public void imagesAndFontsAreSkippedAndDamageIsHarmless() throws Exception {
        File f = pdf(flateObject(9, "/Subtype /Image /Width 10 ", "doi:10.1111/inside.image"),
                "10 0 obj\n<< /Length 20 /Filter /FlateDecode >>\nstream\nthis is not deflate data\nendstream\nendobj\n",
                flateObject(11, "", "BT (doi: 10.2222/after.damage) Tj ET"));
        assertEquals("10.2222/after.damage", PdfHints.scan(f).doi);
        assertEquals("", PdfHints.scan(new File("/nonexistent/file.pdf")).doi);
    }

    @Test
    public void titlesAreDecodedAndJunkIsRejected() throws Exception {
        // UTF-16BE hex string with a byte-order mark: "Über Zellen und Gewebe"
        StringBuilder hex = new StringBuilder("FEFF");
        for (char c : "Über Zellen und Gewebe".toCharArray()) hex.append(String.format("%04X", (int) c));
        assertEquals("Über Zellen und Gewebe", PdfHints.scan(pdf("<< /Title <" + hex + "> >>")).title);
        assertEquals("", PdfHints.scan(pdf("<< /Title (Microsoft Word - manuscript_v3_final.docx) >>")).title);
        assertEquals("", PdfHints.scan(pdf("<< /Title (untitled) >>")).title);
        assertEquals("", PdfHints.scan(pdf("<< /Title (nature14539 436..444) >>")).title.isEmpty() ? "" : "kept");
        assertEquals("A second, real title", PdfHints.scan(pdf("<< /Title (Untitled) >>\n<< /Title (A second, real title) >>")).title);
    }

    @Test
    public void tidyCutsBackToTheDoi() {
        assertEquals("10.1038/nature14539", PdfHints.tidy("10.1038/nature14539)Tj"));
        assertEquals("10.1038/nature14539", PdfHints.tidy("10.1038/nature14539."));
        assertEquals("10.1002/(SICI)1097-4571(199205)43:4", PdfHints.tidy("10.1002/(SICI)1097-4571(199205)43:4"));
        assertEquals("10.1016/j.cell.2020.01.001", PdfHints.tidy("10.1016/j.cell.2020.01.001]/Border"));
        assertEquals("", PdfHints.tidy("10.1038/"));
        assertTrue(PdfHints.tidy("10.1234/abc&amp;def").startsWith("10.1234/abc"));
        assertFalse(PdfHints.tidy("10.1234/abc def").contains(" "));
    }
}
