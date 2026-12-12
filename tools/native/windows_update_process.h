// Snapvere by Brendigo - fail-closed Windows updater process inventory.
#ifndef SNAPVERE_WINDOWS_UPDATE_PROCESS_H
#define SNAPVERE_WINDOWS_UPDATE_PROCESS_H

#include <windows.h>
#include <tlhelp32.h>
#include <wchar.h>

/* Explicit API parameters permit fault injection without changing system state.
 * Only a successful complete inventory establishes that the app is absent. */
static BOOL snapvere_app_running(
    HANDLE (WINAPI *snapshot_fn)(DWORD, DWORD),
    BOOL (WINAPI *first_fn)(HANDLE, LPPROCESSENTRY32W),
    BOOL (WINAPI *next_fn)(HANDLE, LPPROCESSENTRY32W),
    DWORD (WINAPI *error_fn)(void),
    BOOL (WINAPI *close_fn)(HANDLE)) {
    HANDLE snapshot = snapshot_fn(TH32CS_SNAPPROCESS, 0);
    PROCESSENTRY32W entry = {0};
    BOOL running = TRUE;
    if (snapshot == INVALID_HANDLE_VALUE) return TRUE;
    entry.dwSize = sizeof(entry);
    if (first_fn(snapshot, &entry)) {
        for (;;) {
            if (_wcsicmp(entry.szExeFile, L"snapvere.exe") == 0) break;
            if (!next_fn(snapshot, &entry)) {
                /* Read immediately: CloseHandle or another API can alter it. */
                running = error_fn() != ERROR_NO_MORE_FILES;
                break;
            }
        }
    }
    if (!close_fn(snapshot)) return TRUE;
    return running;
}

/* Existence of the named object, not recursive thread ownership, is the
 * claim. CreateMutexW is atomic across processes in the same session.
 * Fail closed on access denial, name collisions, or an existing claim. */
static HANDLE snapvere_update_claim(const wchar_t *name) {
    HANDLE guard;
    DWORD error;
    SetLastError(ERROR_SUCCESS);
    guard = CreateMutexW(NULL, FALSE, name);
    error = GetLastError();
    if (!guard) return NULL;
    if (error == ERROR_ALREADY_EXISTS) {
        CloseHandle(guard);
        return NULL;
    }
    return guard;
}

#endif
