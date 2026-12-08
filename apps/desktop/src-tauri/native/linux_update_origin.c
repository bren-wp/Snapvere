// Snapvere by Brendigo - Linux fixed-origin read-only update verification.
// The public endpoints are compiled in. No IPC-supplied URL or credentials.
#include <curl/curl.h>
#include <pthread.h>
#include <stdint.h>
#include <string.h>

struct bounded_response {
    unsigned char *data;
    size_t capacity;
    size_t used;
};

static size_t receive_bytes(char *data, size_t size, size_t count, void *opaque) {
    struct bounded_response *response = opaque;
    if (size != 0 && count > SIZE_MAX / size) return 0;
    size_t bytes = size * count;
    if (bytes > response->capacity - response->used) return 0;
    if (bytes) memcpy(response->data + response->used, data, bytes);
    response->used += bytes;
    return bytes;
}

static pthread_once_t init_once = PTHREAD_ONCE_INIT;
static CURLcode init_result = CURLE_FAILED_INIT;
static void init_curl(void) {
    init_result = curl_global_init(CURL_GLOBAL_DEFAULT);
}

uint32_t snapvere_linux_release_metadata(uint32_t source, unsigned char *buffer, uint32_t capacity) {
    const char *url;
    const char *accept;
    if (!buffer) return 0;
    if (source == 0 && capacity == 8192) {
        url = "https://update.snapvere.com/release-assets.json";
        accept = "Accept: application/json";
    } else if (source == 1 && capacity == 131072) {
        url = "https://api.github.com/repos/bren-wp/Snapvere/releases/latest";
        accept = "Accept: application/vnd.github+json";
    } else {
        return 0;
    }
    if (pthread_once(&init_once, init_curl) || init_result != CURLE_OK) return 0;
    CURL *handle = curl_easy_init();
    if (!handle) return 0;
    struct curl_slist *headers = curl_slist_append(NULL, accept);
    if (!headers) {
        curl_easy_cleanup(handle);
        return 0;
    }
    struct bounded_response response = {buffer, capacity, 0};
    long status = 0;
    uint32_t result = 0;
    if (curl_easy_setopt(handle, CURLOPT_URL, url) != CURLE_OK ||
        curl_easy_setopt(handle, CURLOPT_PROTOCOLS_STR, "https") != CURLE_OK ||
        curl_easy_setopt(handle, CURLOPT_FOLLOWLOCATION, 0L) != CURLE_OK ||
        curl_easy_setopt(handle, CURLOPT_PROXY, "") != CURLE_OK ||
        curl_easy_setopt(handle, CURLOPT_NETRC, CURL_NETRC_IGNORED) != CURLE_OK ||
        curl_easy_setopt(handle, CURLOPT_SSL_VERIFYPEER, 1L) != CURLE_OK ||
        curl_easy_setopt(handle, CURLOPT_SSL_VERIFYHOST, 2L) != CURLE_OK ||
        curl_easy_setopt(handle, CURLOPT_SSLVERSION, CURL_SSLVERSION_TLSv1_2) != CURLE_OK ||
        curl_easy_setopt(handle, CURLOPT_NOSIGNAL, 1L) != CURLE_OK ||
        curl_easy_setopt(handle, CURLOPT_CONNECTTIMEOUT_MS, 5000L) != CURLE_OK ||
        curl_easy_setopt(handle, CURLOPT_TIMEOUT_MS, 15000L) != CURLE_OK ||
        curl_easy_setopt(handle, CURLOPT_USERAGENT, "Snapvere-Update/1") != CURLE_OK ||
        curl_easy_setopt(handle, CURLOPT_HTTPHEADER, headers) != CURLE_OK ||
        curl_easy_setopt(handle, CURLOPT_WRITEFUNCTION, receive_bytes) != CURLE_OK ||
        curl_easy_setopt(handle, CURLOPT_WRITEDATA, &response) != CURLE_OK) goto done;
    if (curl_easy_perform(handle) != CURLE_OK ||
        curl_easy_getinfo(handle, CURLINFO_RESPONSE_CODE, &status) != CURLE_OK ||
        status != 200 || response.used == 0) goto done;
    result = (uint32_t)response.used;
done:
    curl_slist_free_all(headers);
    curl_easy_cleanup(handle);
    return result;
}

#ifdef SNAPVERE_UPDATE_ORIGIN_TEST
#include <assert.h>
int main(void) {
    unsigned char output[4] = {0};
    struct bounded_response response = {output, sizeof(output), 0};
    assert(receive_bytes("ab", 1, 2, &response) == 2);
    assert(receive_bytes("xyz", 1, 3, &response) == 0);
    assert(response.used == 2);
    assert(receive_bytes("cd", 1, 2, &response) == 2);
    assert(receive_bytes("e", 1, 1, &response) == 0);
    assert(receive_bytes("e", SIZE_MAX, 2, &response) == 0);
    assert(memcmp(output, "abcd", 4) == 0);
    assert(snapvere_linux_release_metadata(2, output, 4) == 0);
    assert(snapvere_linux_release_metadata(0, output, 4) == 0);
    assert(snapvere_linux_release_metadata(1, NULL, 131072) == 0);
    return 0;
}
#endif
