// Snapvere by Brendigo - bounded exact-intent receipt digest.
#ifndef SNAPVERE_WINDOWS_UPDATE_RECEIPT_H
#define SNAPVERE_WINDOWS_UPDATE_RECEIPT_H

#include <windows.h>
#include <bcrypt.h>
#include <string.h>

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

/* Reopen the extracted child without write/delete sharing, reject redirected
 * or multiply linked files and compare the entire embedded payload in bounded
 * chunks. The caller retains the verified handle through child creation. */
static HANDLE snapvere_pin_payload(const wchar_t *path, const void *expected, DWORD length) {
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
static BOOL snapvere_claim_attempt(const wchar_t *attempt, const wchar_t *partial,
    const wchar_t *result, const char digest[65]) {
    HANDLE out;
    DWORD written;
    BOOL ok;
    if (!snapvere_absent(partial) || !snapvere_absent(result)) return FALSE;
    out=CreateFileW(attempt,GENERIC_WRITE,0,NULL,CREATE_NEW,
        FILE_ATTRIBUTE_NORMAL|FILE_FLAG_OPEN_REPARSE_POINT|FILE_FLAG_WRITE_THROUGH,NULL);
    if (out==INVALID_HANDLE_VALUE) return FALSE;
    ok=WriteFile(out,digest,64,&written,NULL) && written==64 && FlushFileBuffers(out);
    if (!CloseHandle(out)) ok=FALSE;
    return ok;
}

#endif
