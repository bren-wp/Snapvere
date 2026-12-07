// Snapvere by Brendigo - read-only current-user NSIS distribution identity.
// This classification is not package authentication or permission to install.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <wchar.h>

#define PATH_CAP 4096
#define UNINSTALL_KEY L"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Snapvere"
#define PRODUCT_KEY L"Software\\Brendigo\\Snapvere"

static BOOL read_reg(const wchar_t *key, const wchar_t *name, wchar_t *value, DWORD count) {
    DWORD bytes = count * (DWORD)sizeof(wchar_t);
    if (RegGetValueW(HKEY_CURRENT_USER, key, name,
            RRF_RT_REG_SZ | RRF_NOEXPAND, NULL, value, &bytes) != ERROR_SUCCESS ||
        bytes < sizeof(wchar_t) || bytes > count * sizeof(wchar_t) ||
        bytes % sizeof(wchar_t) != 0 ||
        value[bytes / sizeof(wchar_t) - 1] != L'\0') return FALSE;
    return wcslen(value) == bytes / sizeof(wchar_t) - 1;
}

static BOOL regular(const wchar_t *path) {
    DWORD attr = GetFileAttributesW(path);
    return attr != INVALID_FILE_ATTRIBUTES &&
        !(attr & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT));
}

/* Require a canonical fixed local directory, without redirected components. */
static BOOL local_directory(wchar_t *path) {
    wchar_t canonical[PATH_CAP], root[4];
    wchar_t *p;
    DWORD length;
    if (wcslen(path) < 4 || path[1] != L':' || path[2] != L'\\' ||
        wcschr(path, L'"') || wcschr(path + 2, L':')) return FALSE;
    root[0] = path[0]; root[1] = L':'; root[2] = L'\\'; root[3] = 0;
    if (GetDriveTypeW(root) != DRIVE_FIXED) return FALSE;
    length = GetFullPathNameW(path, PATH_CAP, canonical, NULL);
    if (!length || length >= PATH_CAP || _wcsicmp(canonical, path) != 0) return FALSE;
    for (p = path + 3;; p++) {
        if (*p == L'\\' || !*p) {
            wchar_t old = *p;
            DWORD attr;
            *p = 0;
            attr = GetFileAttributesW(path);
            *p = old;
            if (attr == INVALID_FILE_ATTRIBUTES || !(attr & FILE_ATTRIBUTE_DIRECTORY) ||
                (attr & FILE_ATTRIBUTE_REPARSE_POINT)) return FALSE;
            if (!old) break;
        }
    }
    return TRUE;
}

int snapvere_is_current_user_nsis(const wchar_t *version) {
    wchar_t running[PATH_CAP], installed[PATH_CAP], expected[PATH_CAP];
    wchar_t uninstaller[PATH_CAP], value[PATH_CAP], quoted[PATH_CAP];
    DWORD length = GetModuleFileNameW(NULL, running, PATH_CAP);
    if (!version || !length || length >= PATH_CAP ||
        !read_reg(UNINSTALL_KEY, L"DisplayName", value, PATH_CAP) ||
        wcscmp(value, L"Snapvere") ||
        !read_reg(UNINSTALL_KEY, L"Publisher", value, PATH_CAP) ||
        wcscmp(value, L"Brendigo") ||
        !read_reg(UNINSTALL_KEY, L"MainBinaryName", value, PATH_CAP) ||
        _wcsicmp(value, L"snapvere.exe") ||
        !read_reg(UNINSTALL_KEY, L"DisplayVersion", value, PATH_CAP) ||
        wcscmp(value, version) ||
        !read_reg(PRODUCT_KEY, NULL, installed, PATH_CAP) ||
        !local_directory(installed) ||
        swprintf_s(expected, PATH_CAP, L"%ls\\snapvere.exe", installed) < 0 ||
        _wcsicmp(running, expected) || !regular(expected) ||
        swprintf_s(uninstaller, PATH_CAP, L"%ls\\uninstall.exe", installed) < 0 ||
        !regular(uninstaller) ||
        !read_reg(UNINSTALL_KEY, L"InstallLocation", value, PATH_CAP) ||
        swprintf_s(quoted, PATH_CAP, L"\"%ls\"", installed) < 0 ||
        (_wcsicmp(value, installed) && _wcsicmp(value, quoted)) ||
        !read_reg(UNINSTALL_KEY, L"UninstallString", value, PATH_CAP) ||
        swprintf_s(quoted, PATH_CAP, L"\"%ls\"", uninstaller) < 0 ||
        _wcsicmp(value, quoted)) return 0;
    return 1;
}
