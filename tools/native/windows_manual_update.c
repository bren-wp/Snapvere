// Snapvere by Brendigo - dedicated, offline, current-user NSIS upgrade launcher.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <tlhelp32.h>
#include <shellapi.h>
#include <objbase.h>
#include <wchar.h>
#include <stdint.h>
#include <stdio.h>
#include "update_version.h"
#include "windows_update_process.h"
#include "windows_update_receipt.h"

#define PATH_CAP 32768
#define PAYLOAD_ID 201
#define UNINSTALL_KEY L"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Snapvere"
#define PRODUCT_KEY L"Software\\Brendigo\\Snapvere"

static wchar_t installed[PATH_CAP], executable[PATH_CAP];
static wchar_t temp_dir[PATH_CAP], payload[PATH_CAP], command[PATH_CAP];
static wchar_t receipt_folder[PATH_CAP];
static struct snapvere_directory_chain payload_chain={0};
static BOOL payload_verified=FALSE;
static char receipt_digest[65];
static HANDLE receipt_intent = INVALID_HANDLE_VALUE;
static HANDLE receipt_attempt = INVALID_HANDLE_VALUE;
static struct snapvere_directory_chain receipt_chain={0};
static BOOL staged_invocation = FALSE;

static BOOL read_reg(const wchar_t *key, const wchar_t *name, wchar_t *value, DWORD count) {
    DWORD bytes = count * sizeof(wchar_t);
    return RegGetValueW(HKEY_CURRENT_USER, key, name,
        RRF_RT_REG_SZ | RRF_NOEXPAND, NULL, value, &bytes) == ERROR_SUCCESS &&
        bytes >= sizeof(wchar_t) && bytes <= count * sizeof(wchar_t) &&
        bytes % sizeof(wchar_t) == 0 &&
        value[bytes / sizeof(wchar_t) - 1] == L'\0' &&
        wcslen(value) == bytes / sizeof(wchar_t) - 1;
}

static BOOL version_value(const wchar_t *s, uint64_t *value) {
    uint64_t v = 0;
    int part;
    for (part = 0; part < 3; part++) {
        unsigned n = 0, digits = 0;
        if (*s < L'0' || *s > L'9' || (*s == L'0' && s[1] >= L'0' && s[1] <= L'9'))
            return FALSE;
        while (*s >= L'0' && *s <= L'9') {
            n = n * 10U + (unsigned)(*s++ - L'0');
            if (++digits > 5 || n > 65535) return FALSE;
        }
        v = (v << 16) | n;
        if (part < 2 && *s++ != L'.') return FALSE;
    }
    if (*s) return FALSE;
    *value = v;
    return TRUE;
}

static BOOL file_version(const wchar_t *path, uint64_t *result) {
    DWORD ignored = 0, bytes = GetFileVersionInfoSizeW(path, &ignored);
    void *buffer;
    VS_FIXEDFILEINFO *info = NULL;
    UINT size = 0;
    BOOL ok = FALSE;
    if (!bytes || bytes > 1024 * 1024) return FALSE;
    buffer = HeapAlloc(GetProcessHeap(), 0, bytes);
    if (!buffer) return FALSE;
    if (GetFileVersionInfoW(path, 0, bytes, buffer) &&
        VerQueryValueW(buffer, L"\\", (void **)&info, &size) &&
        size >= sizeof(*info) && info->dwSignature == 0xFEEF04BD) {
        *result = ((uint64_t)HIWORD(info->dwFileVersionMS) << 32) |
            ((uint64_t)LOWORD(info->dwFileVersionMS) << 16) |
            HIWORD(info->dwFileVersionLS);
        ok = TRUE;
    }
    HeapFree(GetProcessHeap(), 0, buffer);
    return ok;
}

static BOOL regular(const wchar_t *path) {
    DWORD attr = GetFileAttributesW(path);
    return attr != INVALID_FILE_ATTRIBUTES &&
        !(attr & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT));
}

/* Validate all directory components and reject remote, relative and reparse paths. */
static BOOL local_directory(wchar_t *path) {
    wchar_t canonical[PATH_CAP], root[4];
    DWORD length;
    wchar_t *p;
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

static BOOL installation(uint64_t *old, uint64_t *target) {
    wchar_t value[512], reg_location[PATH_CAP], uninstall[PATH_CAP], quoted[PATH_CAP];
    uint64_t registry_version, binary_version;
    if (!version_value(SNAPVERE_TARGET_VERSION, target) ||
        !read_reg(UNINSTALL_KEY,L"DisplayName",value,512) || wcscmp(value,L"Snapvere") ||
        !read_reg(UNINSTALL_KEY,L"Publisher",value,512) || wcscmp(value,L"Brendigo") ||
        !read_reg(UNINSTALL_KEY,L"MainBinaryName",value,512) || _wcsicmp(value,L"snapvere.exe") ||
        !read_reg(UNINSTALL_KEY,L"DisplayVersion",value,512) ||
        !version_value(value,&registry_version) ||
        !read_reg(PRODUCT_KEY,NULL,installed,PATH_CAP) || !local_directory(installed)) return FALSE;
    if (swprintf_s(executable,PATH_CAP,L"%ls\\snapvere.exe",installed)<0 ||
        swprintf_s(uninstall,PATH_CAP,L"%ls\\uninstall.exe",installed)<0 ||
        !regular(executable) || !regular(uninstall) ||
        !file_version(executable,&binary_version) || binary_version != registry_version) return FALSE;
    if (!read_reg(UNINSTALL_KEY,L"InstallLocation",reg_location,PATH_CAP) ||
        swprintf_s(quoted,PATH_CAP,L"\"%ls\"",installed)<0 ||
        (_wcsicmp(reg_location,installed) && _wcsicmp(reg_location,quoted))) return FALSE;
    if (!read_reg(UNINSTALL_KEY,L"UninstallString",reg_location,PATH_CAP) ||
        swprintf_s(quoted,PATH_CAP,L"\"%ls\"",uninstall)<0 ||
        _wcsicmp(reg_location,quoted)) return FALSE;
    *old = binary_version;
    return TRUE;
}

/* Fail closed on process inventory failure; never terminate another process. */
static BOOL app_running(void) {
    return snapvere_app_running(CreateToolhelp32Snapshot, Process32FirstW,
        Process32NextW, GetLastError, CloseHandle);
}

static BOOL extract_payload(HANDLE *verified) {
    wchar_t base[PATH_CAP], id[48];
    DWORD length = GetTempPathW(PATH_CAP,base), bytes, written;
    GUID guid;
    HRSRC res;
    HGLOBAL data;
    const void *address;
    HANDLE out;
    BOOL ok;
    *verified=INVALID_HANDLE_VALUE;
    if (!length || length >= PATH_CAP || CoCreateGuid(&guid)!=S_OK ||
        !StringFromGUID2(&guid,id,48)) return FALSE;
    if (swprintf_s(temp_dir,PATH_CAP,L"%lsSnapvere-Update-%ls",base,id)<0 ||
        !CreateDirectoryW(temp_dir,NULL)) { temp_dir[0]=0; return FALSE; }
    if (!local_directory(temp_dir) || !snapvere_pin_directories(temp_dir,&payload_chain)) {
        /* Do not remove a directory whose identity was never pinned. */
        temp_dir[0]=0;
        return FALSE;
    }
    if (!local_directory(temp_dir) ||
        swprintf_s(payload,PATH_CAP,L"%ls\\Snapvere-Setup.exe",temp_dir)<0) return FALSE;
    res = FindResourceW(NULL,MAKEINTRESOURCEW(PAYLOAD_ID),RT_RCDATA);
    if (!res || !(bytes=SizeofResource(NULL,res)) || bytes>256U*1024U*1024U) return FALSE;
    data = LoadResource(NULL,res);
    address = data ? LockResource(data) : NULL;
    if (!address) return FALSE;
    out = CreateFileW(payload,GENERIC_WRITE,0,NULL,CREATE_NEW,
        FILE_ATTRIBUTE_NORMAL | FILE_FLAG_OPEN_REPARSE_POINT,NULL);
    if (out==INVALID_HANDLE_VALUE) return FALSE;
    ok = WriteFile(out,address,bytes,&written,NULL) && written==bytes && FlushFileBuffers(out);
    if (!CloseHandle(out) || !ok) return FALSE;
    *verified=snapvere_pin_exact_file(payload,address,bytes);
    payload_verified=*verified!=INVALID_HANDLE_VALUE;
    return payload_verified;
}

static void cleanup(void) {
    /* Never delete an unverified payload (including a failed CREATE_NEW).
     * Keep ancestors pinned during leaf cleanup. A failed extraction may
     * leave a private staging directory for later manual inspection. */
    if (payload_verified && *payload) DeleteFileW(payload);
    snapvere_unpin_directories(&payload_chain);
    if (*temp_dir && payload_verified) RemoveDirectoryW(temp_dir);
}

/* Capture the exact immutable intent before any installation mutation.
 * Hold the read handle without write/delete sharing through result publication.
 * Manual invocations use the separate interactive path. The noninteractive
 * apply mode requires this record and a fresh single-use attempt. */
static void prepare_receipt(void) {
    wchar_t intent[PATH_CAP], *leaf, *name;
    DWORD length = GetModuleFileNameW(NULL,receipt_folder,PATH_CAP);
    if (!length || length>=PATH_CAP) return;
    leaf=wcsrchr(receipt_folder,L'\\');
    if (!leaf || _wcsicmp(leaf+1,L"Snapvere-Update.exe")) return;
    *leaf=0;
    name=wcsrchr(receipt_folder,L'\\');
    if (!name || wcsncmp(name+1,L"snapvere-update-",16)) return;
    staged_invocation=TRUE;
    if (wcslen(name+1)<=16 || wcslen(name+1)>80 || !local_directory(receipt_folder) ||
        !snapvere_pin_directories(receipt_folder,&receipt_chain) ||
        !local_directory(receipt_folder)) return;
    if (swprintf_s(intent,PATH_CAP,L"%ls\\handoff.json",receipt_folder)<0) return;
    receipt_intent=CreateFileW(intent,GENERIC_READ,FILE_SHARE_READ,NULL,OPEN_EXISTING,
        FILE_FLAG_OPEN_REPARSE_POINT,NULL);
    if (receipt_intent==INVALID_HANDLE_VALUE) return;
    if (!snapvere_handoff_digest(receipt_intent,receipt_digest)) {
        CloseHandle(receipt_intent);
        receipt_intent=INVALID_HANDLE_VALUE;
    }
}

/* A receipt is observed local evidence, not cryptographic proof of its writer.
 * No caller-supplied path. Never overwrite an earlier receipt. */
static BOOL record_result(DWORD code) {
    wchar_t partial[PATH_CAP], result[PATH_CAP];
    char json[256];
    int count;
    if (receipt_intent==INVALID_HANDLE_VALUE || receipt_attempt==INVALID_HANDLE_VALUE ||
        !receipt_chain.count || !local_directory(receipt_folder)) return FALSE;
    if (swprintf_s(partial,PATH_CAP,L"%ls\\installer-result.partial",receipt_folder)<0 ||
        swprintf_s(result,PATH_CAP,L"%ls\\installer-result.json",receipt_folder)<0) return FALSE;
    count=_snprintf_s(json,sizeof(json),_TRUNCATE,
        "{\"schema\":3,\"target\":\"%ls\",\"exit_code\":%lu,\"intent_sha256\":\"%s\"}",
        SNAPVERE_TARGET_VERSION,(unsigned long)code,receipt_digest);
    if (count<=0) return FALSE;
    return snapvere_publish_receipt(partial,result,json,(DWORD)count);
}

static BOOL claim_attempt(void) {
    wchar_t attempt[PATH_CAP], partial[PATH_CAP], result[PATH_CAP];
    if (receipt_intent==INVALID_HANDLE_VALUE || !local_directory(receipt_folder) ||
        swprintf_s(attempt,PATH_CAP,L"%ls\\installer-attempt.sha256",receipt_folder)<0 ||
        swprintf_s(partial,PATH_CAP,L"%ls\\installer-result.partial",receipt_folder)<0 ||
        swprintf_s(result,PATH_CAP,L"%ls\\installer-result.json",receipt_folder)<0) return FALSE;
    receipt_attempt=snapvere_claim_attempt(attempt,partial,result,receipt_digest);
    return receipt_attempt!=INVALID_HANDLE_VALUE;
}

static int finish_result(int mode, DWORD code) {
    if (mode==2) (void)record_result(code);
    return (int)code;
}

/* Hold an exclusive named kernel object across the entire mutating flow,
 * including validation, consent, child execution and post-install checks. */
static int run_update(int mode) {
    uint64_t old,target,now,again;
    wchar_t original_install[PATH_CAP];
    STARTUPINFOW startup = {0};
    PROCESS_INFORMATION process = {0};
    DWORD code=1;
    HANDLE verified_payload=INVALID_HANDLE_VALUE;
    const wchar_t *caption=L"Snapvere by Brendigo - Update";
    if (mode==2 && (!staged_invocation || receipt_intent==INVALID_HANDLE_VALUE)) {
        MessageBoxW(NULL,L"The update transaction record is unavailable. No installation was attempted.",caption,MB_ICONERROR|MB_OK);
        return 17;
    }
    if (mode==2 && !claim_attempt()) {
        MessageBoxW(NULL,L"This update transaction has already been attempted or cannot be recorded. Check the existing installation before starting a new update.",caption,MB_ICONWARNING|MB_OK);
        return 19;
    }
    if (!installation(&old,&target)) {
        MessageBoxW(NULL,L"No supported current-user Snapvere NSIS installation was found. Use the original installation type.",caption,MB_ICONWARNING|MB_OK);
        return finish_result(mode,10);
    }
    if (wcscpy_s(original_install,PATH_CAP,installed)!=0) return finish_result(mode,14);
    if (old>=target) {
        MessageBoxW(NULL,L"Your installed version is already current or newer.",caption,MB_ICONINFORMATION|MB_OK);
        return finish_result(mode,11);
    }
    if (mode==0 && MessageBoxW(NULL,L"Save your work and exit Snapvere from the tray before continuing. Update your existing installation to " SNAPVERE_TARGET_VERSION L"? Your captures and settings are not removed.",caption,MB_ICONQUESTION|MB_OKCANCEL|MB_DEFBUTTON2)!=IDOK) return 2;
    if (mode==2) {
        unsigned poll;
        for (poll=0; poll<240 && app_running(); poll++) Sleep(250);
    }
    if (app_running()) {
        MessageBoxW(NULL,L"Snapvere is still running. Exit it from the tray and start the update again.",caption,MB_ICONWARNING|MB_OK);
        return finish_result(mode,13);
    }
    if (!installation(&now,&again) || now!=old || again!=target ||
        _wcsicmp(installed,original_install) || !extract_payload(&verified_payload) ||
        swprintf_s(command,PATH_CAP,L"\"%ls\" /UPDATE /P%ls /D=%ls",
            payload,staged_invocation ? L"" : L" /R",installed)<0) {
        if (verified_payload!=INVALID_HANDLE_VALUE) CloseHandle(verified_payload);
        cleanup();
        MessageBoxW(NULL,L"The installation changed or the embedded update could not be prepared.",caption,MB_ICONERROR|MB_OK);
        return finish_result(mode,14);
    }
    startup.cb=sizeof(startup);
    if (CreateProcessW(payload,command,NULL,NULL,FALSE,0,NULL,temp_dir,&startup,&process)) {
        CloseHandle(process.hThread);
        if (WaitForSingleObject(process.hProcess,INFINITE)==WAIT_OBJECT_0) {
            DWORD installer_code;
            if (GetExitCodeProcess(process.hProcess,&installer_code) &&
                installer_code!=STILL_ACTIVE) code=installer_code;
        }
        CloseHandle(process.hProcess);
    }
    CloseHandle(verified_payload);
    cleanup();
    if (code==0 && (!installation(&now,&again) || now!=target || again!=target ||
        _wcsicmp(installed,original_install))) code=15;
    /* For journal-owned updates the installer must not restart the app before
     * the durable receipt exists. A failed restart is distinct from installation. */
    if (staged_invocation) {
        if (!record_result(code)) {
            MessageBoxW(NULL,L"The update result could not be saved. Check the installation before restarting Snapvere.",caption,MB_ICONERROR|MB_OK);
            return 17;
        }
        if (code==0) {
            STARTUPINFOW restart = {0};
            PROCESS_INFORMATION launched = {0};
            restart.cb=sizeof(restart);
            if (!installation(&now,&again) || now!=target || again!=target ||
                _wcsicmp(installed,original_install) ||
                !CreateProcessW(executable,NULL,NULL,NULL,FALSE,0,NULL,installed,&restart,&launched)) {
                MessageBoxW(NULL,L"The installation completed, but Snapvere could not be restarted. Open the installed application manually.",caption,MB_ICONWARNING|MB_OK);
                return 18;
            }
            CloseHandle(launched.hThread);
            CloseHandle(launched.hProcess);
        }
    }
    if (code!=0) MessageBoxW(NULL,L"The update did not complete successfully. Check the existing installation before trying again.",caption,MB_ICONERROR|MB_OK);
    return (int)code;
}

/* No fresh install, arbitrary arguments, silent downgrade, or user-data path. */
int WINAPI wWinMain(HINSTANCE instance,HINSTANCE previous,LPWSTR args,int show) {
    uint64_t old,target;
    int argc=0, mode=0, result;
    HANDLE guard;
    LPWSTR *argv;
    (void)instance; (void)previous; (void)args; (void)show;
    argv=CommandLineToArgvW(GetCommandLineW(),&argc);
    if (!argv) return 12;
    if (argc==2 && wcscmp(argv[1],L"--check")==0) mode=1;
    else if (argc==2 && wcscmp(argv[1],L"--apply")==0) mode=2;
    else if (argc!=1) mode=3;
    LocalFree(argv);
    if (mode==1) {
        if (!installation(&old,&target)) return 10;
        return old<target ? 0 : 11;
    }
    if (mode==3) return 12;
    guard=snapvere_update_claim(L"Local\\Snapvere.Brendigo.NSIS.Upgrade.v1");
    if (!guard) {
        /* Do not overwrite or race the active launcher's receipt. */
        MessageBoxW(NULL,L"Another update is active or exclusive update access is unavailable.",L"Snapvere by Brendigo - Update",MB_ICONWARNING|MB_OK);
        return 16;
    }
    if (mode==2) prepare_receipt();
    result=run_update(mode);
    if (receipt_attempt!=INVALID_HANDLE_VALUE) CloseHandle(receipt_attempt);
    if (receipt_intent!=INVALID_HANDLE_VALUE) CloseHandle(receipt_intent);
    snapvere_unpin_directories(&receipt_chain);
    CloseHandle(guard);
    return result;
}
