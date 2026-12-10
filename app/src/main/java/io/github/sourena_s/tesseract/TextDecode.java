package io.github.sourena_s.tesseract;

import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.Charset;
import java.nio.charset.CharsetDecoder;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;

/**
 * Turns the bytes of a citation export into text. Exports are UTF-8 today, but older tools still write
 * Windows-1252 or UTF-16, so the encoding is detected instead of assumed. No Android dependencies.
 */
final class TextDecode {

    private TextDecode() { }

    static String decode(byte[] data) {
        return decode(data, data.length);
    }

    static String decode(byte[] data, int length) {
        if (length >= 3 && (data[0] & 0xFF) == 0xEF && (data[1] & 0xFF) == 0xBB && (data[2] & 0xFF) == 0xBF) {
            return new String(data, 3, length - 3, StandardCharsets.UTF_8);
        }
        if (length >= 2 && (data[0] & 0xFF) == 0xFF && (data[1] & 0xFF) == 0xFE) {
            return new String(data, 2, length - 2, StandardCharsets.UTF_16LE);
        }
        if (length >= 2 && (data[0] & 0xFF) == 0xFE && (data[1] & 0xFF) == 0xFF) {
            return new String(data, 2, length - 2, StandardCharsets.UTF_16BE);
        }
        try {
            CharsetDecoder strict = StandardCharsets.UTF_8.newDecoder()
                    .onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT);
            return strict.decode(ByteBuffer.wrap(data, 0, length)).toString();
        } catch (CharacterCodingException notUtf8) {
            Charset fallback;
            try {
                fallback = Charset.forName("windows-1252");
            } catch (Exception e) {
                fallback = StandardCharsets.ISO_8859_1;
            }
            return new String(data, 0, length, fallback);
        }
    }

    /** True when the decoded text is evidently not text (an image, an archive, ...). */
    static boolean looksBinary(String text) {
        int n = Math.min(text.length(), 4000);
        if (n == 0) return false;
        int odd = 0;
        for (int i = 0; i < n; i++) {
            char c = text.charAt(i);
            if (c == 0 || (c < 32 && c != '\n' && c != '\r' && c != '\t' && c != '\f') || c == 0xFFFD) odd++;
        }
        return odd * 20 > n;
    }
}
