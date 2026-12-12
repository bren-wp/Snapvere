// Snapvere by Brendigo - deterministic native updater inventory regression.
#define WIN32_LEAN_AND_MEAN
#include "windows_update_process.h"
#include "windows_update_receipt.h"
#include <string.h>
#include <stdio.h>

enum Scenario { SNAPSHOT_FAILED, FIRST_FAILED, NEXT_FAILED, ABSENT,
    FOUND_FIRST, FOUND_LATER, CLOSE_FAILED };
static enum Scenario scenario;
static unsigned close_calls, next_calls;
static HANDLE handle(void) { return (HANDLE)(INT_PTR)42; }

static HANDLE WINAPI fake_snapshot(DWORD flags, DWORD pid) {
    if (flags != TH32CS_SNAPPROCESS || pid != 0 || scenario == SNAPSHOT_FAILED)
        return INVALID_HANDLE_VALUE;
    return handle();
}
static BOOL WINAPI fake_first(HANDLE h, LPPROCESSENTRY32W entry) {
    if (h != handle() || entry->dwSize != sizeof(*entry) || scenario == FIRST_FAILED)
        return FALSE;
    wcscpy_s(entry->szExeFile, MAX_PATH,
        scenario == FOUND_FIRST ? L"SNAPVERE.EXE" : L"other.exe");
    return TRUE;
}
static BOOL WINAPI fake_next(HANDLE h, LPPROCESSENTRY32W entry) {
    if (h != handle()) return FALSE;
    ++next_calls;
    if (scenario == FOUND_LATER && next_calls == 1) {
        wcscpy_s(entry->szExeFile, MAX_PATH, L"snapvere.exe");
        return TRUE;
    }
    return FALSE;
}
static DWORD WINAPI fake_error(void) {
    return scenario == NEXT_FAILED ? ERROR_ACCESS_DENIED : ERROR_NO_MORE_FILES;
}
static BOOL WINAPI fake_close(HANDLE h) {
    ++close_calls;
    return h == handle() && scenario != CLOSE_FAILED;
}

int main(void) {
    const struct { enum Scenario value; BOOL expected; unsigned closes, nexts; } cases[] = {
        {SNAPSHOT_FAILED, TRUE, 0, 0},
        {FIRST_FAILED, TRUE, 1, 0},
        {NEXT_FAILED, TRUE, 1, 1},
        {ABSENT, FALSE, 1, 1},
        {FOUND_FIRST, TRUE, 1, 0},
        {FOUND_LATER, TRUE, 1, 1},
        {CLOSE_FAILED, TRUE, 1, 1},
    };
    for (size_t i = 0; i < sizeof(cases) / sizeof(cases[0]); ++i) {
        scenario = cases[i].value;
        close_calls = next_calls = 0;
        BOOL result = snapvere_app_running(fake_snapshot, fake_first, fake_next,
            fake_error, fake_close);
        if (result != cases[i].expected || close_calls != cases[i].closes ||
            next_calls != cases[i].nexts) {
            fprintf(stderr, "Process inventory case %zu failed\n", i);
            return 1;
        }
    }
    {
        wchar_t name[128];
        HANDLE first, second, collision;
        if (swprintf_s(name, 128, L"Local\\Snapvere.Updater.Test.%lu",
                (unsigned long)GetCurrentProcessId()) < 0) return 1;
        first = snapvere_update_claim(name);
        if (!first) return 1;
        second = snapvere_update_claim(name);
        if (second) {
            CloseHandle(second);
            CloseHandle(first);
            return 1;
        }
        if (!CloseHandle(first)) return 1;
        second = snapvere_update_claim(name);
        if (!second || !CloseHandle(second)) return 1;
        collision = CreateEventW(NULL, TRUE, FALSE, name);
        if (!collision) return 1;
        second = snapvere_update_claim(name);
        if (second) {
            CloseHandle(second);
            CloseHandle(collision);
            return 1;
        }
        if (!CloseHandle(collision)) return 1;
    }
    {
        wchar_t base[MAX_PATH], path[MAX_PATH];
        char digest[65];
        DWORD written;
        LARGE_INTEGER zero = {0};
        HANDLE file;
        BOOL ok;
        DWORD length=GetTempPathW(MAX_PATH,base);
        if (!length || length>=MAX_PATH || !GetTempFileNameW(base,L"svr",0,path)) return 1;
        file=CreateFileW(path,GENERIC_READ|GENERIC_WRITE,0,NULL,CREATE_ALWAYS,
            FILE_ATTRIBUTE_TEMPORARY|FILE_FLAG_DELETE_ON_CLOSE,NULL);
        if (file==INVALID_HANDLE_VALUE) {
            DeleteFileW(path);
            return 1;
        }
        ok=WriteFile(file,"abc",3,&written,NULL) && written==3 &&
            SetFilePointerEx(file,zero,NULL,FILE_BEGIN) &&
            snapvere_handoff_digest(file,digest) &&
            strcmp(digest,"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")==0;
        if (!CloseHandle(file) || !ok || snapvere_handoff_digest(INVALID_HANDLE_VALUE,digest))
            return 1;
    }
    {
        wchar_t base[MAX_PATH], partial[MAX_PATH], result[MAX_PATH];
        char buffer[8]={0};
        DWORD count;
        HANDLE file;
        BOOL ok;
        DWORD length=GetTempPathW(MAX_PATH,base);
        if (!length || length>=MAX_PATH ||
            !GetTempFileNameW(base,L"svp",0,partial) ||
            !GetTempFileNameW(base,L"svr",0,result)) return 1;
        if (!DeleteFileW(partial) || !DeleteFileW(result)) return 1;
        if (!snapvere_publish_receipt(partial,result,"first",5)) return 1;
        if (snapvere_publish_receipt(partial,result,"second",6)) return 1;
        if (snapvere_publish_receipt(partial,result,"third",5)) return 1;
        file=CreateFileW(result,GENERIC_READ,FILE_SHARE_READ,NULL,OPEN_EXISTING,
            FILE_ATTRIBUTE_NORMAL,NULL);
        if (file==INVALID_HANDLE_VALUE) return 1;
        ok=ReadFile(file,buffer,(DWORD)sizeof(buffer),&count,NULL) &&
            count==5 && memcmp(buffer,"first",5)==0;
        if (!CloseHandle(file) || !DeleteFileW(result) || !DeleteFileW(partial) || !ok) return 1;
    }
    {
        wchar_t base[MAX_PATH], attempt[MAX_PATH], partial[MAX_PATH], result[MAX_PATH];
        char digest[65], bytes[65]={0};
        DWORD count;
        HANDLE file, claim, competing;
        BOOL ok;
        DWORD length=GetTempPathW(MAX_PATH,base);
        memset(digest,'a',64);
        digest[64]=0;
        if (!length || length>=MAX_PATH ||
            !GetTempFileNameW(base,L"sva",0,attempt) ||
            !GetTempFileNameW(base,L"svp",0,partial) ||
            !GetTempFileNameW(base,L"svr",0,result)) return 1;
        if (!DeleteFileW(attempt)) return 1;
        if (snapvere_claim_attempt(attempt,partial,result,digest)!=INVALID_HANDLE_VALUE) return 1;
        if (!DeleteFileW(partial)) return 1;
        if (snapvere_claim_attempt(attempt,partial,result,digest)!=INVALID_HANDLE_VALUE) return 1;
        if (!DeleteFileW(result)) return 1;
        claim=snapvere_claim_attempt(attempt,partial,result,digest);
        if (claim==INVALID_HANDLE_VALUE) return 1;
        if (snapvere_claim_attempt(attempt,partial,result,digest)!=INVALID_HANDLE_VALUE) return 1;
        competing=CreateFileW(attempt,GENERIC_WRITE,FILE_SHARE_READ,NULL,OPEN_EXISTING,0,NULL);
        if (competing!=INVALID_HANDLE_VALUE) { CloseHandle(competing); return 1; }
        if (DeleteFileW(attempt)) return 1;
        file=CreateFileW(attempt,GENERIC_READ,FILE_SHARE_READ,NULL,OPEN_EXISTING,
            FILE_ATTRIBUTE_NORMAL,NULL);
        if (file==INVALID_HANDLE_VALUE) return 1;
        ok=ReadFile(file,bytes,(DWORD)sizeof(bytes),&count,NULL) &&
            count==64 && memcmp(bytes,digest,64)==0;
        if (!CloseHandle(file) || !CloseHandle(claim) || !ok) return 1;
        /* Releasing a live handle must not grant a second attempt. */
        if (snapvere_claim_attempt(attempt,partial,result,digest)!=INVALID_HANDLE_VALUE ||
            !DeleteFileW(attempt)) return 1;
    }
    {
        wchar_t base[MAX_PATH], path[MAX_PATH], moved[MAX_PATH];
        BYTE expected[32770];
        DWORD written;
        HANDLE writer, verified, competing;
        DWORD length=GetTempPathW(MAX_PATH,base);
        memset(expected,0x5a,sizeof(expected));
        if (!length || length>=MAX_PATH || !GetTempFileNameW(base,L"svp",0,path) ||
            !GetTempFileNameW(base,L"svm",0,moved) || !DeleteFileW(moved)) return 1;
        writer=CreateFileW(path,GENERIC_WRITE,0,NULL,CREATE_ALWAYS,FILE_ATTRIBUTE_NORMAL,NULL);
        if (writer==INVALID_HANDLE_VALUE) return 1;
        if (!WriteFile(writer,expected,(DWORD)sizeof(expected),&written,NULL) ||
            written!=(DWORD)sizeof(expected) || !CloseHandle(writer)) return 1;
        verified=snapvere_pin_exact_file(path,expected,(DWORD)sizeof(expected));
        if (verified==INVALID_HANDLE_VALUE) return 1;
        competing=CreateFileW(path,GENERIC_WRITE,FILE_SHARE_READ,NULL,OPEN_EXISTING,0,NULL);
        if (competing!=INVALID_HANDLE_VALUE) { CloseHandle(competing); return 1; }
        if (MoveFileExW(path,moved,0) || DeleteFileW(path) || !CloseHandle(verified)) return 1;
        expected[sizeof(expected)-1]^=1;
        if (snapvere_pin_exact_file(path,expected,(DWORD)sizeof(expected))!=INVALID_HANDLE_VALUE ||
            snapvere_pin_exact_file(path,expected,(DWORD)sizeof(expected)-1)!=INVALID_HANDLE_VALUE ||
            snapvere_pin_exact_file(path,expected,(DWORD)sizeof(expected)+1)!=INVALID_HANDLE_VALUE ||
            snapvere_pin_exact_file(path,expected,0)!=INVALID_HANDLE_VALUE || !DeleteFileW(path)) return 1;
    }
    {
        wchar_t base[MAX_PATH], parent[MAX_PATH], child[MAX_PATH], moved[MAX_PATH];
        struct snapvere_directory_chain chain={0};
        DWORD length=GetTempPathW(MAX_PATH,base);
        if (!length || length>=MAX_PATH ||
            !GetTempFileNameW(base,L"svd",0,parent) ||
            !GetTempFileNameW(base,L"svm",0,moved) ||
            !DeleteFileW(parent) || !DeleteFileW(moved) || !CreateDirectoryW(parent,NULL) ||
            swprintf_s(child,MAX_PATH,L"%ls\\child",parent)<0 ||
            !CreateDirectoryW(child,NULL)) return 1;
        if (!snapvere_pin_directories(child,&chain)) return 1;
        if (MoveFileExW(parent,moved,0) || RemoveDirectoryW(child)) return 1;
        snapvere_unpin_directories(&chain);
        if (!RemoveDirectoryW(child) || !MoveFileExW(parent,moved,0) ||
            !RemoveDirectoryW(moved)) return 1;
        if (snapvere_pin_directories(moved,&chain) || chain.handles || chain.count) return 1;
    }
    puts("Windows updater directory chain: rename/delete denial and failed-open cleanup passed");
    puts("Windows updater extracted payload: exact bytes, size and exclusive read pin passed");
    puts("Windows updater attempt claim: prior result, partial result, replay and live mutation rejected");
    puts("Windows updater receipt publication: durable result and no overwrite passed");
    puts("Windows updater receipt digest: native SHA-256 known-answer and invalid handle passed");
    puts("Windows updater process inventory: 7/7 cases passed");
    puts("Windows updater exclusive claim: duplicate, release/reacquire and type collision passed");
    return 0;
}
