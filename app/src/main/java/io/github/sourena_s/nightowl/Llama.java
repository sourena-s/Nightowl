package io.github.sourena_s.nightowl;

/** llama.cpp (native) for GGUF models. One model at a time; calls are made from one thread at a time by LocalAi. */
final class Llama {

    private static boolean loaded = false;
    private static String loadError = null;

    private Llama() { }

    /** Loads the native library once; false (with why()) when this phone cannot. */
    static synchronized boolean available() {
        if (loaded) return true;
        if (loadError != null) return false;
        try {
            System.loadLibrary("nightowl_llama");
            if (!cpuOk()) { loadError = "This phone's processor is too old for GGUF models (it lacks dot-product instructions)."; return false; }
            loaded = true;
        } catch (Throwable t) {
            loadError = "GGUF models cannot run on this phone.";
        }
        return loaded;
    }

    static String why() { return loadError; }

    static native boolean cpuOk();

    /** A handle for the loaded model; throws RuntimeException with a readable message. */
    static native long load(String path, int nCtx, int nThreads);

    static native String generate(long handle, String prompt, int maxTokens);

    static native void stop();

    static native void free(long handle);
}
