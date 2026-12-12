// Snapvere by Brendigo - bounded exact-intent receipt digest.
#ifndef SNAPVERE_WINDOWS_UPDATE_RECEIPT_H
#define SNAPVERE_WINDOWS_UPDATE_RECEIPT_H

#include <windows.h>
#include <bcrypt.h>
#include <string.h>
#include <wchar.h>

/* The caller retains the original no-write/no-delete-sharing handle.
 * Reject reparse points, hard links and oversized or empty records. */
static BOOL snapvere_handoff_digest(HANDLE file, char hex[65]) {
    static const char digits[]="0123456789abcdef";
    BY_HANDLE_FILE_INFORMATION info;
    BYTE bytes[4097], digest[32];
    DWORD count;
    BCRYPT_ALG_HANDLE alg=NULL;
    NTSTATUS status;
    unsigned i;
    if (file==INVALID_HANDLE_VALUE || GetFileType(file)!=FILE_TYPE_DISK ||
        !GetFileInformationByHandle(file,&info) ||
        (info.dwFileAttributes & (FILE_ATTRIBUTE_DIRECTORY|FILE_ATTRIBUTE_REPARSE_POINT)) ||
        info.nNumberOfLinks!=1 || info.nFileSizeHigh!=0 ||
        !info.nFileSizeLow || info.nFileSizeLow>4096 ||
        !ReadFile(file,bytes,(DWORD)sizeof(bytes),&count,NULL) ||
        count!=info.nFileSizeLow) return FALSE;
    if (BCryptOpenAlgorithmProvider(&alg,BCRYPT_SHA256_ALGORITHM,NULL,0)!=0) return FALSE;
    status=BCryptHash(alg,NULL,0,bytes,count,digest,(ULONG)sizeof(digest));
    if (BCryptCloseAlgorithmProvider(alg,0)!=0 || status!=0) return FALSE;
    for (i=0;i<32;i++) {
        hex[i*2]=digits[digest[i]>>4];
        hex[i*2+1]=digits[digest[i]&15];
    }
    hex[64]=0;
    return TRUE;
}

/* Pin each non-root directory component before using its child path.
 * This prevents ordinary ancestor rename/delete while the chain is held;
 * it is not a substitute for a privileged filesystem security boundary. */
struct snapvere_directory_chain {
    HANDLE *handles;
    size_t count;
};

static void snapvere_unpin_directories(struct snapvere_directory_chain *chain) {
    while (chain->count) CloseHandle(chain->handles[--chain->count]);
    if (chain->handles) HeapFree(GetProcessHeap(),0,chain->handles);
    chain->handles=NULL;
}

static BOOL snapvere_pin_directories(wchar_t *path, struct snapvere_directory_chain *chain) {
    size_t length=wcslen(path), capacity=1;
    wchar_t *part;
    if (chain->handles || chain->count || length<4 || length>=32768 ||
        path[1]!=L':' || path[2]!=L'\\' || path[length-1]==L'\\') return FALSE;
    for (part=path+3; *part; ++part) if (*part==L'\\') ++capacity;
    chain->handles=HeapAlloc(GetProcessHeap(),0,capacity*sizeof(HANDLE));
    if (!chain->handles) return FALSE;
    for (part=path+3;; ++part) {
        if (*part==L'\\' || !*part) {
            wchar_t old=*part;
            HANDLE directory;
            BY_HANDLE_FILE_INFORMATION info;
            *part=0;
            directory=CreateFileW(path,GENERIC_READ,FILE_SHARE_READ|FILE_SHARE_WRITE,
                NULL,OPEN_EXISTING,FILE_FLAG_BACKUP_SEMANTICS|FILE_FLAG_OPEN_REPARSE_POINT,NULL);
            *part=old;
            if (directory==INVALID_HANDLE_VALUE) goto fail;
            chain->handles[chain->count++]=directory;
            if (!GetFileInformationByHandle(directory,&info) ||
                !(info.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) ||
                (info.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT)) goto fail;
            if (!old) return TRUE;
        }
    }
fail:
    snapvere_unpin_directories(chain);
    return FALSE;
}

/* Reopen an exact expected file without write/delete sharing, reject redirected
 * or multiply linked files and compare all expected bytes in bounded chunks.
 * The caller retains the verified read-only handle for its operation. */
static HANDLE snapvere_pin_exact_file(const wchar_t *path, const void *expected, DWORD length) {
    HANDLE file;
    BY_HANDLE_FILE_INFORMATION info;
    BYTE buffer[32768];
    const BYTE *source=(const BYTE *)expected;
    DWORD offset=0, count, wanted;
    if (!expected || !length || length>256U*1024U*1024U) return INVALID_HANDLE_VALUE;
    file=CreateFileW(path,GENERIC_READ,FILE_SHARE_READ,NULL,OPEN_EXISTING,
        FILE_FLAG_OPEN_REPARSE_POINT|FILE_FLAG_SEQUENTIAL_SCAN,NULL);
    if (file==INVALID_HANDLE_VALUE) return file;
    if (GetFileType(file)!=FILE_TYPE_DISK || !GetFileInformationByHandle(file,&info) ||
        (info.dwFileAttributes & (FILE_ATTRIBUTE_DIRECTORY|FILE_ATTRIBUTE_REPARSE_POINT)) ||
        info.nNumberOfLinks!=1 || info.nFileSizeHigh!=0 || info.nFileSizeLow!=length) goto fail;
    while (offset<length) {
        wanted=length-offset;
        if (wanted>(DWORD)sizeof(buffer)) wanted=(DWORD)sizeof(buffer);
        if (!ReadFile(file,buffer,wanted,&count,NULL) || !count || count>wanted ||
            memcmp(buffer,source+offset,count)!=0) goto fail;
        offset+=count;
    }
    if (!ReadFile(file,buffer,1,&count,NULL) || count!=0) goto fail;
    return file;
fail:
    CloseHandle(file);
    return INVALID_HANDLE_VALUE;
}

/* Publish one durable result without overwriting existing evidence. */
static BOOL snapvere_publish_receipt(const wchar_t *partial, const wchar_t *result,
    const char *json, DWORD length) {
    DWORD written;
    HANDLE out;
    BOOL ok;
    if (!length || length>4096) return FALSE;
    out=CreateFileW(partial,GENERIC_WRITE,0,NULL,CREATE_NEW,
        FILE_ATTRIBUTE_NORMAL|FILE_FLAG_OPEN_REPARSE_POINT|FILE_FLAG_WRITE_THROUGH,NULL);
    if (out==INVALID_HANDLE_VALUE) return FALSE;
    ok=WriteFile(out,json,length,&written,NULL) && written==length && FlushFileBuffers(out);
    if (!CloseHandle(out)) ok=FALSE;
    return ok && MoveFileExW(partial,result,MOVEFILE_WRITE_THROUGH);
}

/* Missing is the only acceptable state: access failures and existing
 * directories, files or reparse points cannot authorize another attempt. */
static BOOL snapvere_absent(const wchar_t *path) {
    return GetFileAttributesW(path)==INVALID_FILE_ATTRIBUTES &&
        GetLastError()==ERROR_FILE_NOT_FOUND;
}

/* Durable single-use claim, written before any child installer can mutate
 * the installation. Retain even a partial claim after failure. */
static HANDLE snapvere_claim_attempt(const wchar_t *attempt, const wchar_t *partial,
    const wchar_t *result, const char digest[65]) {
    HANDLE out;
    DWORD written;
    BOOL ok;
    if (!snapvere_absent(partial) || !snapvere_absent(result)) return INVALID_HANDLE_VALUE;
    out=CreateFileW(attempt,GENERIC_WRITE,0,NULL,CREATE_NEW,
        FILE_ATTRIBUTE_NORMAL|FILE_FLAG_OPEN_REPARSE_POINT|FILE_FLAG_WRITE_THROUGH,NULL);
    if (out==INVALID_HANDLE_VALUE) return INVALID_HANDLE_VALUE;
    ok=WriteFile(out,digest,64,&written,NULL) && written==64 && FlushFileBuffers(out);
    if (!CloseHandle(out) || !ok) return INVALID_HANDLE_VALUE;
    /* Reopen and verify after the write handle closes. A read-only pin
     * permits startup reconciliation while denying mutation/deletion. */
    out=snapvere_pin_exact_file(attempt,digest,64);
    if (out==INVALID_HANDLE_VALUE) return out;
    if (!snapvere_absent(partial) || !snapvere_absent(result)) {
        CloseHandle(out);
        return INVALID_HANDLE_VALUE;
    }
    return out;
}

#endif
