/* Snapvere by Brendigo. Optional native Secret Service integration.
 * Use the OS collection, never a plaintext file or shell subprocess.
 * libsecret is loaded at runtime so offline capture does not require a keyring.
 * API contract: https://gnome.pages.gitlab.gnome.org/libsecret/libsecret-simple-api.html
 */
#include <gio/gio.h>
#include <dlfcn.h>
#include <stddef.h>
#include <string.h>

typedef void *(*SchemaNew)(const char *, int, ...);
typedef void (*SchemaUnref)(void *);
typedef gboolean (*Store)(const void *, const char *, const char *, const char *, GCancellable *, GError **, ...);
typedef char *(*Lookup)(const void *, GCancellable *, GError **, ...);
typedef gboolean (*Clear)(const void *, GCancellable *, GError **, ...);
typedef void (*PasswordFree)(char *);
typedef GObject *(*ServiceGet)(int, GCancellable *, GError **);
static struct {
    SchemaNew schema_new;
    SchemaUnref schema_unref;
    Store store;
    Lookup lookup;
    Clear clear;
    PasswordFree password_free;
    ServiceGet service_get;
} api;
static gsize initialized;
static GMutex operation_lock;

static gboolean load_api(void) {
    if (g_once_init_enter(&initialized)) {
        void *handle = dlopen("libsecret-1.so.0", RTLD_NOW | RTLD_LOCAL);
        gboolean ok = handle != NULL;
        /* POSIX dlsym supports function addresses. memcpy avoids an aliasing
         * violation, and the assertions reject incompatible pointer ABIs. */
#define LOAD(field, name) do { \
    if (ok) { \
        void *symbol = dlsym(handle, name); \
        _Static_assert(sizeof(api.field) == sizeof(symbol), "Unsupported function-pointer ABI"); \
        memcpy(&api.field, &symbol, sizeof(symbol)); \
        if (symbol == NULL) ok = FALSE; \
    } \
} while (0)
        LOAD(schema_new, "secret_schema_new");
        LOAD(schema_unref, "secret_schema_unref");
        LOAD(store, "secret_password_store_sync");
        LOAD(lookup, "secret_password_lookup_nonpageable_sync");
        LOAD(clear, "secret_password_clear_sync");
        LOAD(password_free, "secret_password_free");
        LOAD(service_get, "secret_service_get_sync");
#undef LOAD
        if (!ok && handle != NULL) dlclose(handle);
        /* Keep a successful module mapped: GLib may retain registered types. */
        g_once_init_leave(&initialized, ok ? 1 : 2);
    }
    return initialized == 1;
}

typedef struct {
    GCancellable *cancel;
    GMutex mutex;
    GCond cond;
    gboolean done;
    gint64 end;
    GThread *thread;
} Deadline;

static gpointer watchdog(gpointer data) {
    Deadline *deadline = data;
    g_mutex_lock(&deadline->mutex);
    while (!deadline->done) {
        if (!g_cond_wait_until(&deadline->cond, &deadline->mutex, deadline->end)) {
            g_mutex_unlock(&deadline->mutex);
            g_cancellable_cancel(deadline->cancel);
            return NULL;
        }
    }
    g_mutex_unlock(&deadline->mutex);
    return NULL;
}
static void deadline_start(Deadline *deadline) {
    deadline->cancel = g_cancellable_new();
    g_mutex_init(&deadline->mutex);
    g_cond_init(&deadline->cond);
    deadline->done = FALSE;
    deadline->end = g_get_monotonic_time() + 30 * G_TIME_SPAN_SECOND;
    deadline->thread = g_thread_new("snapvere-keyring", watchdog, deadline);
}
static void deadline_finish(Deadline *deadline) {
    g_mutex_lock(&deadline->mutex);
    deadline->done = TRUE;
    g_cond_signal(&deadline->cond);
    g_mutex_unlock(&deadline->mutex);
    g_thread_join(deadline->thread);
    g_object_unref(deadline->cancel);
    g_cond_clear(&deadline->cond);
    g_mutex_clear(&deadline->mutex);
}
static gboolean hex(const char *text, size_t length) {
    if (text == NULL || strlen(text) != length) return FALSE;
    for (size_t i = 0; i < length; ++i)
        if (!((text[i] >= '0' && text[i] <= '9') || (text[i] >= 'a' && text[i] <= 'f')))
            return FALSE;
    return TRUE;
}
static void *schema(void) {
    /* SECRET_SCHEMA_NONE, SECRET_SCHEMA_ATTRIBUTE_STRING; match our name. */
    return api.schema_new("com.brendigo.snapvere.CloudSession", 0, "record", 0, NULL);
}
int snapvere_cloud_keyring_available(void) {
    if (!load_api() || !g_mutex_trylock(&operation_lock)) return 0;
    Deadline deadline;
    deadline_start(&deadline);
    GError *error = NULL;
    GObject *service = api.service_get(0, deadline.cancel, &error);
    gboolean ok = service != NULL && error == NULL;
    if (service != NULL) g_object_unref(service);
    g_clear_error(&error);
    deadline_finish(&deadline);
    g_mutex_unlock(&operation_lock);
    return ok;
}
int snapvere_cloud_keyring_store(const char *record, const char *token) {
    if (!hex(record, 32) || !hex(token, 64) || !load_api() || !g_mutex_trylock(&operation_lock)) return 0;
    Deadline deadline;
    deadline_start(&deadline);
    GError *error = NULL;
    void *s = schema();
    gboolean ok = s != NULL && api.store(s, NULL, "Snapvere by Brendigo — Cloud sign-in", token,
        deadline.cancel, &error, "record", record, NULL) && error == NULL;
    if (s != NULL) api.schema_unref(s);
    g_clear_error(&error);
    deadline_finish(&deadline);
    g_mutex_unlock(&operation_lock);
    return ok;
}
int snapvere_cloud_keyring_lookup(const char *record, char *out, size_t capacity) {
    if (out == NULL || capacity != 65) return 0;
    memset(out, 0, capacity);
    if (!hex(record, 32) || !load_api() || !g_mutex_trylock(&operation_lock)) return 0;
    Deadline deadline;
    deadline_start(&deadline);
    GError *error = NULL;
    void *s = schema();
    char *secret = s != NULL ? api.lookup(s, deadline.cancel, &error, "record", record, NULL) : NULL;
    gboolean ok = error == NULL && hex(secret, 64);
    if (ok) memcpy(out, secret, 64);
    if (secret != NULL) api.password_free(secret);
    if (s != NULL) api.schema_unref(s);
    g_clear_error(&error);
    deadline_finish(&deadline);
    g_mutex_unlock(&operation_lock);
    return ok;
}
int snapvere_cloud_keyring_clear(const char *record) {
    if (!hex(record, 32) || !load_api() || !g_mutex_trylock(&operation_lock)) return 0;
    Deadline deadline;
    deadline_start(&deadline);
    GError *error = NULL;
    void *s = schema();
    /* Lookup may unlock the item's collection. clear alone only removes
     * unlocked matches. Verify absence afterwards, never report a GError as
     * success, and do not expose the recovered secret to the caller. */
    char *secret = s != NULL ? api.lookup(s, deadline.cancel, &error, "record", record, NULL) : NULL;
    gboolean ok = s != NULL && error == NULL;
    if (secret != NULL) {
        api.password_free(secret);
        if (ok) ok = api.clear(s, deadline.cancel, &error, "record", record, NULL) && error == NULL;
        if (ok) {
            secret = api.lookup(s, deadline.cancel, &error, "record", record, NULL);
            ok = secret == NULL && error == NULL;
            if (secret != NULL) api.password_free(secret);
        }
    }
    if (s != NULL) api.schema_unref(s);
    g_clear_error(&error);
    deadline_finish(&deadline);
    g_mutex_unlock(&operation_lock);
    return ok;
}
