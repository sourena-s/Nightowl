package io.github.sourena_s.tesseract;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.media.ExifInterface;
import android.net.Uri;
import android.util.Base64;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;

/** A picked profile photo, upright and at most 1280 px on its longer side, handed to the page for cropping. */
final class Photo {

    private static final int MAX_SIDE = 1280;

    private Photo() { }

    static void load(Context context, Uri uri) {
        JSONObject ev = Library.event("photo");
        Bitmap bmp = null;
        Bitmap upright = null;
        InputStream in = null;
        try {
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            in = context.getContentResolver().openInputStream(uri);
            BitmapFactory.decodeStream(in, null, bounds);
            Ingest.close(in);
            int sample = 1;
            while (Math.max(bounds.outWidth, bounds.outHeight) / sample > MAX_SIDE * 2) sample *= 2;
            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inSampleSize = sample;
            in = context.getContentResolver().openInputStream(uri);
            bmp = BitmapFactory.decodeStream(in, null, opts);
            Ingest.close(in);
            in = null;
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
            float scale = Math.min(1f, (float) MAX_SIDE / Math.max(bmp.getWidth(), bmp.getHeight()));
            Matrix m = new Matrix();
            m.postScale(scale, scale);
            m.postRotate(rotation);
            upright = Bitmap.createBitmap(bmp, 0, 0, bmp.getWidth(), bmp.getHeight(), m, true);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            upright.compress(Bitmap.CompressFormat.JPEG, 88, out);
            ev.put("ok", true);
            ev.put("data", "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
        } catch (Throwable t) {
            try {
                ev.put("ok", false).put("message", "That picture could not be opened.");
            } catch (Exception ignored) {
                // constant keys
            }
        } finally {
            if (upright != null && upright != bmp) upright.recycle();
            if (bmp != null) bmp.recycle();
        }
        Library.get(context).post(ev);
    }
}
