package io.github.sourena_s.tesseract;

import android.content.Context;
import android.content.SharedPreferences;

/**
 * What survives deleting and reinstalling the app through Android's own backup (see res/xml): the "account"
 * preferences, that is the last email and the network session, so signing in again is quick. The library itself is
 * kept in Download/Tesseract (DataFolder) and on the member's account.
 */
final class Keeper {

    static final String ACCOUNT = "account";

    private Keeper() { }

    static SharedPreferences account(Context c) {
        return c.getSharedPreferences(ACCOUNT, Context.MODE_PRIVATE);
    }
}
