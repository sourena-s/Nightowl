package io.github.sourena_s.tesseract;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;

public class TextDecodeTest {

    private static final String SAMPLE = "AU  - Müller, Jürgen\nTI  - Straße – a café study";

    @Test
    public void utf8WithAndWithoutByteOrderMark() {
        byte[] plain = SAMPLE.getBytes(StandardCharsets.UTF_8);
        assertEquals(SAMPLE, TextDecode.decode(plain));
        byte[] bom = new byte[plain.length + 3];
        bom[0] = (byte) 0xEF; bom[1] = (byte) 0xBB; bom[2] = (byte) 0xBF;
        System.arraycopy(plain, 0, bom, 3, plain.length);
        assertEquals(SAMPLE, TextDecode.decode(bom));
    }

    @Test
    public void utf16BothByteOrders() {
        byte[] le = ("﻿" + SAMPLE).getBytes(StandardCharsets.UTF_16LE);
        byte[] be = ("﻿" + SAMPLE).getBytes(StandardCharsets.UTF_16BE);
        assertEquals(SAMPLE, TextDecode.decode(le));
        assertEquals(SAMPLE, TextDecode.decode(be));
    }

    @Test
    public void legacyWindowsEncodingIsRecognised() {
        byte[] cp1252 = SAMPLE.getBytes(Charset.forName("windows-1252"));
        assertEquals(SAMPLE, TextDecode.decode(cp1252));
    }

    @Test
    public void binaryIsToldApartFromText() {
        assertFalse(TextDecode.looksBinary(SAMPLE));
        assertFalse(TextDecode.looksBinary(""));
        byte[] zipLike = new byte[400];
        for (int i = 0; i < zipLike.length; i++) zipLike[i] = (byte) (i * 37 % 256);
        assertTrue(TextDecode.looksBinary(TextDecode.decode(zipLike)));
    }
}
