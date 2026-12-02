#include <jni.h>
#include <string>
#include <algorithm>
#include <memory>
#include "whisper.h"

extern "C" JNIEXPORT jobjectArray JNICALL
Java_com_retium_field_WhisperTranscriber_transcribeNative(
        JNIEnv *env, jclass, jstring model, jfloatArray samples, jstring language, jint threads) {
    const char *path = env->GetStringUTFChars(model, nullptr);
    if (!path) return nullptr;
    auto options = whisper_context_default_params();
    options.use_gpu = false;
    std::unique_ptr<whisper_context, decltype(&whisper_free)> ctx(
        whisper_init_from_file_with_params(path, options), whisper_free);
    env->ReleaseStringUTFChars(model, path);
    if (!ctx) {
        env->ThrowNew(env->FindClass("java/lang/IllegalStateException"), "Bundled Whisper model could not be loaded");
        return nullptr;
    }
    auto params = whisper_full_default_params(WHISPER_SAMPLING_BEAM_SEARCH);
    params.beam_search.beam_size = 3;
    params.suppress_nst = true;
    const char *lang = env->GetStringUTFChars(language, nullptr);
    if (!lang) return nullptr;
    params.language = lang;
    params.n_threads = std::clamp((int) threads, 1, 4);
    params.no_context = true;
    params.no_timestamps = true;
    params.print_realtime = false;
    params.print_progress = false;
    params.print_timestamps = false;
    params.print_special = false;
    float *pcm = env->GetFloatArrayElements(samples, nullptr);
    if (!pcm) {
        env->ReleaseStringUTFChars(language, lang);
        return nullptr;
    }
    int result = whisper_full(ctx.get(), params, pcm, env->GetArrayLength(samples));
    env->ReleaseFloatArrayElements(samples, pcm, JNI_ABORT);
    env->ReleaseStringUTFChars(language, lang);
    std::string text;
    int detected_language = -1;
    if (result == 0) {
        detected_language = whisper_full_lang_id(ctx.get());
        for (int i = 0; i < whisper_full_n_segments(ctx.get()); ++i)
            text += whisper_full_get_segment_text(ctx.get(), i);
    }
    if (result != 0) {
        env->ThrowNew(env->FindClass("java/lang/IllegalStateException"), "Whisper inference failed");
        return nullptr;
    }
    // JNI's modified UTF-8 is unsuitable for arbitrary transcript text.
    jbyteArray bytes = env->NewByteArray(text.size());
    if (!bytes) return nullptr;
    env->SetByteArrayRegion(bytes, 0, text.size(), reinterpret_cast<const jbyte *>(text.data()));
    jclass stringClass = env->FindClass("java/lang/String");
    auto transcript = env->NewObject(stringClass,
        env->GetMethodID(stringClass, "<init>", "([BLjava/lang/String;)V"), bytes, env->NewStringUTF("UTF-8"));
    if (env->ExceptionCheck()) return nullptr;
    jobjectArray output = env->NewObjectArray(2, stringClass, nullptr);
    if (!output) return nullptr;
    env->SetObjectArrayElement(output, 0, transcript);
    const char *code = detected_language >= 0 ? whisper_lang_str(detected_language) : nullptr;
    env->SetObjectArrayElement(output, 1, env->NewStringUTF(code ? code : ""));
    return output;
}
