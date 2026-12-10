package io.github.sourena_s.tesseract;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.ExifInterface;
import android.net.Uri;

import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

import org.json.JSONObject;

import java.io.InputStream;
import java.util.concurrent.TimeUnit;

/** Reads the text in a photo or screenshot on the phone itself (ML Kit, no network) and hands it to the page. */
final class Ocr {

    private static final int MAX_SIDE = 2200;

    private Ocr() { }

    static void read(Context context, Uri uri) {
        Library lib = Library.get(context);
        JSONObject ev = Library.event("ocr");
        Bitmap bmp = null;
        TextRecognizer recognizer = null;
        try {
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            InputStream in = context.getContentResolver().openInputStream(uri);
            BitmapFactory.decodeStream(in, null, bounds);
            Ingest.close(in);
            int sample = 1;
            while (Math.max(bounds.outWidth, bounds.outHeight) / sample > MAX_SIDE) sample *= 2;
            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inSampleSize = sample;
            in = context.getContentResolver().openInputStream(uri);
            bmp = BitmapFactory.decodeStream(in, null, opts);
            Ingest.close(in);
            if (bmp == null) throw new Exception("not an image");
            int rotation = 0;
            try {
                in = context.getContentResolver().openInputStream(uri);
                int o = new ExifInterface(in).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
                rotation = o == ExifInterface.ORIENTATION_ROTATE_90 ? 90 : o == ExifInterface.ORIENTATION_ROTATE_180 ? 180
                        : o == ExifInterface.ORIENTATION_ROTATE_270 ? 270 : 0;
            } catch (Exception ignored) {
                // no orientation information
            } finally {
                Ingest.close(in);
            }
            recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
            Text text = Tasks.await(recognizer.process(InputImage.fromBitmap(bmp, rotation)), 60, TimeUnit.SECONDS);
            ev.put("ok", true);
            ev.put("text", text.getText());
        } catch (Throwable t) {
            try {
                ev.put("ok", false);
                ev.put("message", "No text could be read from that image. The first time, the phone may still be fetching the text reader; try again in a minute.");
            } catch (Exception ignored) {
                // constant keys
            }
        } finally {
            if (recognizer != null) recognizer.close();
            if (bmp != null) bmp.recycle();
        }
        lib.post(ev);
    }
}
