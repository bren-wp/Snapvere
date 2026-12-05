/* Snapvere by Brendigo — optional system Tesseract 5 C ABI. */
#include <pthread.h>
#include <dlfcn.h>
#include <stdbool.h>
#include <stddef.h>
#include <string.h>
#include <ctype.h>

typedef bool (*Cancel)(void *, int);
static struct {
    const char *(*version)(void);
    void *(*create)(void);
    void (*destroy)(void *);
    int (*init)(void *, const char *, const char *);
    int (*variable)(void *, const char *, const char *);
    void (*image)(void *, const unsigned char *, int, int, int, int);
    int (*recognize)(void *, void *);
    char *(*text)(void *);
    int (*mean_confidence)(void *);
    void (*free_text)(const char *);
    void *(*monitor)(void);
    void (*free_monitor)(void *);
    void (*cancel)(void *, Cancel);
    void (*context)(void *, void *);
    void (*deadline)(void *, int);
} api;
static pthread_once_t once = PTHREAD_ONCE_INIT;
static bool available;
static void initialize(void) {
        void *handle = dlopen("libtesseract.so.5", RTLD_NOW | RTLD_LOCAL);
        bool ok = handle != NULL;
#define LOAD(field, name) do { \
    if (ok) { \
        void *symbol = dlsym(handle, name); \
        _Static_assert(sizeof(api.field) == sizeof(symbol), "Unsupported ABI"); \
        memcpy(&api.field, &symbol, sizeof(symbol)); \
        if (symbol == NULL) ok = false; \
    } \
} while (0)
        LOAD(version, "TessVersion");
        LOAD(create, "TessBaseAPICreate");
        LOAD(destroy, "TessBaseAPIDelete");
        LOAD(init, "TessBaseAPIInit3");
        LOAD(variable, "TessBaseAPISetVariable");
        LOAD(image, "TessBaseAPISetImage");
        LOAD(recognize, "TessBaseAPIRecognize");
        LOAD(text, "TessBaseAPIGetUTF8Text");
        LOAD(mean_confidence, "TessBaseAPIMeanTextConf");
        LOAD(free_text, "TessDeleteText");
        LOAD(monitor, "TessMonitorCreate");
        LOAD(free_monitor, "TessMonitorDelete");
        LOAD(cancel, "TessMonitorSetCancelFunc");
        LOAD(context, "TessMonitorSetCancelThis");
        LOAD(deadline, "TessMonitorSetDeadlineMSecs");
#undef LOAD
        if (ok) { const char *v = api.version(); ok = v != NULL && v[0] == '5' && v[1] == '.'; }
        if (!ok && handle != NULL) dlclose(handle);
        available = ok;
}
static bool load_api(void) {
    return pthread_once(&once, initialize) == 0 && available;
}
static bool supported_language(const char *language) {
    if (!language) return false;
    const char *languages[] = {"eng", "hrv", "deu", "fra", "ita", "spa"};
    for (size_t i = 0; i < sizeof(languages) / sizeof(languages[0]); ++i) {
        if (strcmp(language, languages[i]) == 0) return true;
    }
    return false;
}
int snapvere_ocr_available(void) { return load_api() ? 1 : 0; }
int snapvere_ocr_model_available(const char *language) {
    if (!supported_language(language) || !load_api()) return 0;
    void *engine = api.create();
    if (!engine) return 0;
    int result = api.init(engine, NULL, language) == 0;
    api.destroy(engine);
    return result;
}
int snapvere_ocr(const unsigned char *pixels, int width, int height, const char *language,
                 Cancel cancel, void *context, char *out, size_t capacity, int *confidence) {
    if (confidence) *confidence = -1;
    if (out && capacity) out[0] = '\0';
    if (!pixels || width < 1 || height < 1 || (long long)width * height > 12000000 ||
        !supported_language(language) || !cancel || !out || capacity < 2 || !confidence) return 4;
    if (!load_api()) return 1;
    if (cancel(context, 0)) return 3;
    void *engine = api.create();
    if (!engine) return 4;
    int result = 4;
    void *monitor = NULL;
    char *text = NULL;
    if (api.init(engine, NULL, language) != 0) { result = 2; goto done; }
    if (!api.variable(engine, "debug_file", "/dev/null")) goto done;
    if (cancel(context, 0)) { result = 3; goto done; }
    monitor = api.monitor();
    if (!monitor) goto done;
    api.cancel(monitor, cancel);
    api.context(monitor, context);
    api.deadline(monitor, 60000);
    api.image(engine, pixels, width, height, 1, width);
    if (api.recognize(engine, monitor) != 0) { result = 3; goto done; }
    if (cancel(context, 0)) { result = 3; goto done; }
    text = api.text(engine);
    if (!text) goto done;
    size_t length = strnlen(text, capacity);
    if (length == capacity) goto done;
    bool has_text = false;
    for (size_t i = 0; i < length; ++i) {
        if (!isspace((unsigned char)text[i])) { has_text = true; break; }
    }
    if (has_text) {
        int score = api.mean_confidence(engine);
        if (score < 0 || score > 100) goto done;
        *confidence = score;
    }
    memcpy(out, text, length + 1);
    result = 0;
done:
    if (text) api.free_text(text);
    if (monitor) api.free_monitor(monitor);
    api.destroy(engine);
    return result;
}
