// Snapvere by Brendigo
#include <windows.h>
#include <stdio.h>
int snapvere_confirm(HWND,const wchar_t*,const wchar_t*,const wchar_t*,const wchar_t*,const wchar_t*,int);
static DWORD WINAPI close_test(LPVOID arg) {
    int mode=(int)(INT_PTR)arg;
    int n;
    for(n=0;n<100;n++) {
        HWND dialog=FindWindowW(L"#32770",L"Snapvere by Brendigo - QA");
        if(dialog && IsWindowVisible(dialog)) {
            HWND cancel=GetDlgItem(dialog,IDCANCEL);
            HWND accept=GetDlgItem(dialog,1001);
            if(!cancel||!accept) {PostMessageW(dialog,WM_CLOSE,0,0);return 3;}
            if(mode==1) {
                SendMessageW(dialog,WM_NEXTDLGCTL,(WPARAM)accept,TRUE);
                SendMessageW(accept,BM_CLICK,0,0);
            } else if(mode==2) {SendMessageW(dialog,WM_COMMAND,MAKEWPARAM(1001,BN_CLICKED),0); PostMessageW(dialog,WM_CLOSE,0,0);}
            else {SendMessageW(cancel,BM_CLICK,0,0);}
            return 0;
        }
        Sleep(50);
    }
    return 4;
}
int main(void) {
    HWND owner=CreateWindowExW(0,L"STATIC",L"Snapvere native dialog QA",WS_OVERLAPPEDWINDOW,100,100,500,350,NULL,NULL,GetModuleHandleW(NULL),NULL);
    int i;
    if(!owner)return 10;
    ShowWindow(owner,SW_SHOW);
    for(i=0;i<3;i++) {
        HANDLE worker=CreateThread(NULL,0,close_test,(LPVOID)(INT_PTR)i,0,NULL);
        DWORD status;
        int result=snapvere_confirm(owner,L"Snapvere by Brendigo - QA",L"Test confirmation",L"Synthetic consent test only. No user files are changed.",L"Approve test",L"Cancel",i!=1);
        WaitForSingleObject(worker,INFINITE);
        GetExitCodeThread(worker,&status);CloseHandle(worker);
        printf("case=%d result=%d worker=%lu\n",i,result,status);
        if(status!=0 || result!=(i==1?1:0))return 20+i;
    }
    DestroyWindow(owner);
    return 0;
}