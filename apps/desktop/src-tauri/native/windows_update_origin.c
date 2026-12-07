// Snapvere by Brendigo - fixed native HTTPS release metadata request.
// No renderer URL, request body, credentials, proxy, redirects or TLS override.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <winhttp.h>

DWORD snapvere_fetch_release(unsigned char *buffer, DWORD capacity) {
    HINTERNET session = NULL, connection = NULL, request = NULL;
    DWORD status = 0, status_size = sizeof(status), used = 0, count = 0;
    DWORD disabled = WINHTTP_DISABLE_REDIRECTS | WINHTTP_DISABLE_COOKIES | WINHTTP_DISABLE_AUTHENTICATION;
    DWORD policy = WINHTTP_AUTOLOGON_SECURITY_LEVEL_HIGH;
    DWORD protocols = WINHTTP_FLAG_SECURE_PROTOCOL_TLS1_2;
    ULONGLONG started = GetTickCount64();
    DWORD result = 0;
    if (!buffer || capacity != 131072) return 0;
    session = WinHttpOpen(L"Snapvere-Update/1", WINHTTP_ACCESS_TYPE_NO_PROXY,
        WINHTTP_NO_PROXY_NAME, WINHTTP_NO_PROXY_BYPASS, 0);
    if (!session || !WinHttpSetTimeouts(session, 5000, 5000, 5000, 5000) ||
        !WinHttpSetOption(session, WINHTTP_OPTION_SECURE_PROTOCOLS, &protocols, sizeof(protocols))) goto done;
    connection = WinHttpConnect(session, L"api.github.com", INTERNET_DEFAULT_HTTPS_PORT, 0);
    if (!connection) goto done;
    request = WinHttpOpenRequest(connection, L"GET", L"/repos/bren-wp/Snapvere/releases/latest",
        NULL, WINHTTP_NO_REFERER, WINHTTP_DEFAULT_ACCEPT_TYPES, WINHTTP_FLAG_SECURE);
    if (!request ||
        !WinHttpSetOption(request, WINHTTP_OPTION_DISABLE_FEATURE, &disabled, sizeof(disabled)) ||
        !WinHttpSetOption(request, WINHTTP_OPTION_AUTOLOGON_POLICY, &policy, sizeof(policy))) goto done;
    if (!WinHttpSendRequest(request, L"Accept: application/vnd.github+json\r\nCache-Control: no-cache\r\n",
        (DWORD)-1, WINHTTP_NO_REQUEST_DATA, 0, 0, 0) ||
        !WinHttpReceiveResponse(request, NULL) ||
        !WinHttpQueryHeaders(request, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
        WINHTTP_HEADER_NAME_BY_INDEX, &status, &status_size, WINHTTP_NO_HEADER_INDEX) ||
        status != 200) goto done;
    for (;;) {
        if (GetTickCount64() - started > 20000 || used == capacity) goto done;
        if (!WinHttpReadData(request, buffer + used, capacity - used, &count)) goto done;
        if (GetTickCount64() - started > 20000) goto done;
        if (!count) break;
        used += count;
    }
    result = used;
done:
    if (request) WinHttpCloseHandle(request);
    if (connection) WinHttpCloseHandle(connection);
    if (session) WinHttpCloseHandle(session);
    return result;
}
