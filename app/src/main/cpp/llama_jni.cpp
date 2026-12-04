// JNI bridge for llama.cpp: load a GGUF model, answer one prompt at a time (each in a fresh context state), free it.
#include <jni.h>
#include <string>
#include <vector>
#include <cstring>
#include <atomic>
#include "llama.h"
#if defined(__aarch64__) && defined(__ANDROID__)
#include <sys/auxv.h>
#include <asm/hwcap.h>
#endif

namespace {

struct Handle {
    llama_model * model = nullptr;
    llama_context * ctx = nullptr;
    llama_batch_ext * batch = nullptr;
    std::string tmpl;
};

std::atomic<bool> g_stop(false);

void throwJava(JNIEnv * env, const std::string & msg) {
    jclass cls = env->FindClass("java/lang/RuntimeException");
    if (cls) env->ThrowNew(cls, msg.c_str());
}

std::string str(JNIEnv * env, jstring s) {
    if (!s) return std::string();
    const char * c = env->GetStringUTFChars(s, nullptr);
    std::string out(c ? c : "");
    if (c) env->ReleaseStringUTFChars(s, c);
    return out;
}

// Java's NewStringUTF wants modified UTF-8 and rejects broken sequences: keep only whole, valid characters.
jstring toJava(JNIEnv * env, const std::string & s) {
    std::u16string u;
    size_t i = 0;
    while (i < s.size()) {
        unsigned char c = s[i];
        uint32_t cp; int n;
        if (c < 0x80) { cp = c; n = 1; }
        else if ((c >> 5) == 6) { cp = c & 0x1f; n = 2; }
        else if ((c >> 4) == 14) { cp = c & 0x0f; n = 3; }
        else if ((c >> 3) == 30) { cp = c & 0x07; n = 4; }
        else { i++; continue; }
        if (i + n > s.size()) break;
        bool ok = true;
        for (int k = 1; k < n; k++) {
            unsigned char d = s[i + k];
            if ((d >> 6) != 2) { ok = false; break; }
            cp = (cp << 6) | (d & 0x3f);
        }
        if (!ok) { i++; continue; }
        i += n;
        if (cp >= 0x10000) { cp -= 0x10000; u.push_back((char16_t)(0xD800 + (cp >> 10))); u.push_back((char16_t)(0xDC00 + (cp & 0x3ff))); }
        else u.push_back((char16_t)cp);
    }
    return env->NewString(reinterpret_cast<const jchar *>(u.data()), (jsize)u.size());
}

void batchSet(llama_batch_ext * batch, const llama_token * tokens, int32_t n, llama_pos pos0) {
    llama_batch_ext_clear(batch);
    for (int32_t i = 0; i < n; ++i) {
        const int32_t idx = llama_batch_ext_add_token(batch, 0, tokens[i]);
        const llama_pos pos = pos0 + i;
        llama_batch_ext_set_pos(batch, idx, &pos);
    }
    llama_batch_ext_set_output_logits(batch, n - 1, true);
}

}  // namespace

extern "C" {

JNIEXPORT jboolean JNICALL Java_io_github_sourena_1s_nightowl_Llama_cpuOk(JNIEnv *, jclass) {
#if defined(__aarch64__) && defined(__ANDROID__)
    return (getauxval(AT_HWCAP) & HWCAP_ASIMDDP) ? JNI_TRUE : JNI_FALSE;
#else
    return JNI_TRUE;
#endif
}

JNIEXPORT jlong JNICALL Java_io_github_sourena_1s_nightowl_Llama_load(JNIEnv * env, jclass, jstring jpath, jint nCtx, jint nThreads) {
    static bool started = false;
    if (!started) {
        llama_log_set([](enum ggml_log_level, const char *, void *) {}, nullptr);
        llama_backend_init();
        started = true;
    }
    std::string path = str(env, jpath);
    llama_model_params mp = llama_model_default_params();
    mp.n_gpu_layers = 0;
    llama_model * model = llama_model_load_from_file(path.c_str(), mp);
    if (!model) { throwJava(env, "This GGUF file could not be loaded (unsupported model type or a broken download)."); return 0; }
    llama_context_params cp = llama_context_default_params();
    cp.n_ctx = nCtx;
    cp.n_batch = 512;
    cp.n_ubatch = 512;
    if (nThreads > 0) { cp.n_threads = nThreads; cp.n_threads_batch = nThreads; }
    llama_context * ctx = llama_init_from_model(model, cp);
    if (!ctx) { llama_model_free(model); throwJava(env, "Not enough memory to run this model."); return 0; }
    Handle * h = new Handle();
    h->model = model;
    h->ctx = ctx;
    h->batch = llama_batch_ext_init(ctx);
    const char * t = llama_model_chat_template(model, nullptr);
    h->tmpl = t ? t : "";
    return reinterpret_cast<jlong>(h);
}

JNIEXPORT jstring JNICALL Java_io_github_sourena_1s_nightowl_Llama_generate(JNIEnv * env, jclass, jlong ptr, jstring jprompt, jint maxTokens) {
    Handle * h = reinterpret_cast<Handle *>(ptr);
    if (!h) { throwJava(env, "The model is not loaded."); return nullptr; }
    g_stop = false;
    std::string user = str(env, jprompt);
    const llama_vocab * vocab = llama_model_get_vocab(h->model);

    // the model's own chat format; thinking is skipped where the format has it
    llama_chat_message msg = { "user", user.c_str() };
    std::vector<char> buf(user.size() * 2 + 1024);
    const char * tmpl = h->tmpl.empty() ? nullptr : h->tmpl.c_str();
    int n = llama_chat_apply_template(tmpl, &msg, 1, true, buf.data(), (int32_t)buf.size());
    if (n > (int)buf.size()) { buf.resize(n + 1); n = llama_chat_apply_template(tmpl, &msg, 1, true, buf.data(), (int32_t)buf.size()); }
    std::string prompt = n > 0 ? std::string(buf.data(), n) : user;
    if (h->tmpl.find("<think>") != std::string::npos) prompt += "<think>\n\n</think>\n\n";

    int need = -llama_tokenize(vocab, prompt.c_str(), (int32_t)prompt.size(), nullptr, 0, true, true);
    std::vector<llama_token> toks(need > 0 ? need : 1);
    if (llama_tokenize(vocab, prompt.c_str(), (int32_t)prompt.size(), toks.data(), (int32_t)toks.size(), true, true) < 0) {
        throwJava(env, "The text could not be prepared for the model."); return nullptr;
    }
    const int nCtx = (int)llama_n_ctx(h->ctx);
    if ((int)toks.size() + maxTokens > nCtx) {
        // keep the start (instructions) and the end (the question), drop the middle
        int keep = nCtx - maxTokens - 8;
        if (keep < 64) { throwJava(env, "The text is too long for this model."); return nullptr; }
        std::vector<llama_token> cut(toks.begin(), toks.begin() + keep / 2);
        cut.insert(cut.end(), toks.end() - (keep - keep / 2), toks.end());
        toks.swap(cut);
    }

    llama_memory_clear(llama_get_memory(h->ctx), true);
    llama_sampler * smpl = llama_sampler_chain_init(llama_sampler_chain_default_params());
    llama_sampler_chain_add(smpl, llama_sampler_init_top_k(40));
    llama_sampler_chain_add(smpl, llama_sampler_init_min_p(0.05f, 1));
    llama_sampler_chain_add(smpl, llama_sampler_init_temp(0.3f));
    llama_sampler_chain_add(smpl, llama_sampler_init_dist(LLAMA_DEFAULT_SEED));

    std::string out;
    llama_pos pos = 0;
    // the prompt, a batch at a time
    for (size_t i = 0; i < toks.size(); i += 512) {
        int32_t k = (int32_t)std::min<size_t>(512, toks.size() - i);
        batchSet(h->batch, toks.data() + i, k, pos);
        if (llama_process(h->ctx, LLAMA_PROCESS_TYPE_DECODE, h->batch) != 0) {
            llama_sampler_free(smpl); throwJava(env, "The model could not read the text."); return nullptr;
        }
        pos += k;
        if (g_stop) break;
    }
    for (int i = 0; i < maxTokens && !g_stop; i++) {
        llama_token t = llama_sampler_sample(smpl, h->ctx, -1);
        if (llama_vocab_is_eog(vocab, t)) break;
        char piece[256];
        int m = llama_token_to_piece(vocab, t, piece, sizeof(piece), 0, false);
        if (m > 0) out.append(piece, m);
        batchSet(h->batch, &t, 1, pos);
        if (llama_process(h->ctx, LLAMA_PROCESS_TYPE_DECODE, h->batch) != 0) break;
        pos++;
    }
    llama_sampler_free(smpl);
    return toJava(env, out);
}

JNIEXPORT void JNICALL Java_io_github_sourena_1s_nightowl_Llama_stop(JNIEnv *, jclass) { g_stop = true; }

JNIEXPORT void JNICALL Java_io_github_sourena_1s_nightowl_Llama_free(JNIEnv *, jclass, jlong ptr) {
    Handle * h = reinterpret_cast<Handle *>(ptr);
    if (!h) return;
    if (h->batch) llama_batch_ext_free(h->batch);
    if (h->ctx) llama_free(h->ctx);
    if (h->model) llama_model_free(h->model);
    delete h;
}

}  // extern "C"
