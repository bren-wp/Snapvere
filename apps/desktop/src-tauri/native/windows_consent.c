// Snapvere by Brendigo - local native consent, no WebView approval.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <dwmapi.h>

#define ACCEPT_BUTTON 1001
#define APP_ICON 32512

typedef struct {
    const wchar_t *title, *message, *accept, *cancel;
    BOOL dark, high_contrast;
    COLORREF bg, fg, accent, neutral, neutral_fg, border;
    HBRUSH background;
    HFONT normal, heading;
    HWND yes, no;
    int dpi;
} Consent;

static int scaled(Consent *c, int value) {
    return MulDiv(value, c->dpi, 96);
}

static HWND child(HWND dialog, Consent *c, const wchar_t *kind,
                  const wchar_t *text, DWORD style, int id,
                  int x, int y, int w, int h, HFONT font) {
    HWND control = CreateWindowExW(0, kind, text, WS_CHILD | WS_VISIBLE | style,
        scaled(c, x), scaled(c, y), scaled(c, w), scaled(c, h),
        dialog, (HMENU)(INT_PTR)id, GetModuleHandleW(NULL), NULL);
    if (control && font) SendMessageW(control, WM_SETFONT, (WPARAM)font, TRUE);
    return control;
}

static BOOL initialize(HWND dialog, Consent *c) {
    RECT work, window, text_rect;
    MONITORINFO monitor = {0};
    HIGHCONTRASTW contrast = {0};
    HDC dc;
    HGDIOBJ old;
    HWND icon, heading, body, brand;
    HICON mark;
    int width, body_height, body_needed, height, max_height, left, top;
    BOOL dark;
    c->dpi = (int)GetDpiForWindow(dialog);
    if (c->dpi <= 0) c->dpi = 96;
    contrast.cbSize = sizeof(contrast);
    c->high_contrast = SystemParametersInfoW(SPI_GETHIGHCONTRAST, sizeof(contrast),
        &contrast, 0) && (contrast.dwFlags & HCF_HIGHCONTRASTON);
    dark = c->dark && !c->high_contrast;
    c->bg = dark ? RGB(21,24,49) : RGB(246,247,249);
    c->fg = dark ? RGB(247,246,255) : RGB(28,28,30);
    c->accent = dark ? RGB(118,72,235) : RGB(95,56,194);
    c->neutral = dark ? RGB(28,36,65) : RGB(240,240,242);
    c->neutral_fg = c->fg;
    c->border = dark ? RGB(92,86,144) : RGB(209,209,214);
    if (c->high_contrast) {
        c->bg = GetSysColor(COLOR_WINDOW);
        c->fg = GetSysColor(COLOR_WINDOWTEXT);
        c->accent = GetSysColor(COLOR_HIGHLIGHT);
        c->neutral = GetSysColor(COLOR_BTNFACE);
        c->neutral_fg = GetSysColor(COLOR_BTNTEXT);
        c->border = GetSysColor(COLOR_WINDOWTEXT);
    }
    c->background = CreateSolidBrush(c->bg);
    c->normal = CreateFontW(-scaled(c, 15),0,0,0,FW_NORMAL,FALSE,FALSE,FALSE,
        DEFAULT_CHARSET,OUT_DEFAULT_PRECIS,CLIP_DEFAULT_PRECIS,CLEARTYPE_QUALITY,
        DEFAULT_PITCH,L"Segoe UI");
    c->heading = CreateFontW(-scaled(c, 21),0,0,0,FW_SEMIBOLD,FALSE,FALSE,FALSE,
        DEFAULT_CHARSET,OUT_DEFAULT_PRECIS,CLIP_DEFAULT_PRECIS,CLEARTYPE_QUALITY,
        DEFAULT_PITCH,L"Segoe UI");
    if (!c->background || !c->normal || !c->heading) return FALSE;
    monitor.cbSize = sizeof(monitor);
    if (!GetMonitorInfoW(MonitorFromWindow(dialog, MONITOR_DEFAULTTONEAREST), &monitor))
        return FALSE;
    work = monitor.rcWork;
    width = MulDiv(work.right - work.left, 96, c->dpi) - 48;
    if (width > 540) width = 540;
    max_height = MulDiv(work.bottom - work.top, 96, c->dpi) - 96;
    if (width < 340 || max_height < 250) return FALSE;

    dc = GetDC(dialog);
    if (!dc) return FALSE;
    old = SelectObject(dc, c->normal);
    SetRect(&text_rect, 0, 0, scaled(c, width - 48), 0);
    DrawTextW(dc, c->message, -1, &text_rect, DT_CALCRECT | DT_WORDBREAK | DT_NOPREFIX);
    body_needed = MulDiv(text_rect.bottom, 96, c->dpi) + 18;
    SelectObject(dc, old);
    ReleaseDC(dialog, dc);
    body_height = body_needed < 76 ? 76 : body_needed;
    if (body_height > max_height - 178) body_height = max_height - 178;
    height = body_height + 178;

    SetRect(&window, 0, 0, scaled(c, width), scaled(c, height));
    if (!AdjustWindowRectExForDpi(&window, (DWORD)GetWindowLongPtrW(dialog,GWL_STYLE),
            FALSE, (DWORD)GetWindowLongPtrW(dialog,GWL_EXSTYLE), (UINT)c->dpi))
        return FALSE;
    left = work.left + (work.right-work.left-(window.right-window.left))/2;
    top = work.top + (work.bottom-work.top-(window.bottom-window.top))/2;
    if (!SetWindowPos(dialog,NULL,left,top,window.right-window.left,
            window.bottom-window.top,SWP_NOZORDER|SWP_NOACTIVATE)) return FALSE;
    if (!c->high_contrast)
        (void)DwmSetWindowAttribute(dialog, 20, &dark, sizeof(dark));

    mark = (HICON)LoadImageW(GetModuleHandleW(NULL), MAKEINTRESOURCEW(APP_ICON),
        IMAGE_ICON, scaled(c,44), scaled(c,44), LR_SHARED);
    if (!mark) return FALSE;
    icon = child(dialog,c,L"STATIC",L"",SS_ICON,2001,24,20,44,44,NULL);
    heading = child(dialog,c,L"STATIC",c->title,SS_LEFT|SS_NOPREFIX,2002,
        82,20,width-106,50,c->heading);
    brand = child(dialog,c,L"STATIC",L"Snapvere by Brendigo",SS_LEFT|SS_NOPREFIX,
        2003,24,body_height+98,width-48,24,c->normal);
    // Read-only native edit retains text selection and accessibility. Scroll only
    // when the entire translated message does not fit the monitor work area.
    body = child(dialog,c,L"EDIT",c->message,ES_MULTILINE|ES_READONLY|ES_AUTOVSCROLL|
        (body_needed > body_height ? WS_VSCROLL | WS_TABSTOP : 0),2004,24,80,width-48,body_height,c->normal);
    c->yes = child(dialog,c,L"BUTTON",c->accept,BS_OWNERDRAW|WS_TABSTOP,
        ACCEPT_BUTTON,24,body_height+128,(width-60)/2,38,c->normal);
    c->no = child(dialog,c,L"BUTTON",c->cancel,BS_OWNERDRAW|WS_TABSTOP,
        IDCANCEL,36+(width-60)/2,body_height+128,(width-60)/2,38,c->normal);
    if (!icon || !heading || !brand || !body || !c->yes || !c->no) return FALSE;
    SendMessageW(icon, STM_SETICON, (WPARAM)mark, 0);
    SendMessageW(dialog, WM_SETICON, ICON_SMALL, (LPARAM)mark);
    SendMessageW(dialog, DM_SETDEFID, IDCANCEL, 0);
    SetFocus(c->no);
    return TRUE;
}

static void draw_button(Consent *c, const DRAWITEMSTRUCT *item) {
    RECT r = item->rcItem, text = r;
    BOOL yes = item->CtlID == ACCEPT_BUTTON;
    COLORREF bg = yes ? c->accent : c->neutral;
    COLORREF fg = yes ? (c->high_contrast ? GetSysColor(COLOR_HIGHLIGHTTEXT) : RGB(255,255,255)) : c->neutral_fg;
    HBRUSH brush, outside;
    HPEN pen;
    HGDIOBJ old_brush, old_pen, old_font;
    wchar_t label[512];
    outside = CreateSolidBrush(c->bg);
    if (outside) { FillRect(item->hDC, &r, outside); DeleteObject(outside); }
    brush = CreateSolidBrush(bg);
    pen = CreatePen(PS_SOLID, 1, c->border);
    if (!brush || !pen) {
        if (brush) DeleteObject(brush);
        if (pen) DeleteObject(pen);
        return;
    }
    old_brush = SelectObject(item->hDC, brush);
    old_pen = SelectObject(item->hDC, pen);
    RoundRect(item->hDC,r.left,r.top,r.right,r.bottom,scaled(c,14),scaled(c,14));
    SelectObject(item->hDC, old_pen);
    SelectObject(item->hDC, old_brush);
    DeleteObject(pen);
    DeleteObject(brush);
    old_font = SelectObject(item->hDC,c->normal);
    GetWindowTextW(item->hwndItem,label,(int)(sizeof(label)/sizeof(label[0])));
    SetBkMode(item->hDC,TRANSPARENT);
    SetTextColor(item->hDC,fg);
    DrawTextW(item->hDC,label,-1,&text,DT_CENTER|DT_VCENTER|DT_SINGLELINE|DT_NOPREFIX|DT_END_ELLIPSIS);
    SelectObject(item->hDC,old_font);
    if (item->itemState & ODS_FOCUS) {
        InflateRect(&r,-scaled(c,4),-scaled(c,4));
        DrawFocusRect(item->hDC,&r);
    }
}

static INT_PTR CALLBACK procedure(HWND dialog, UINT msg, WPARAM w, LPARAM l) {
    Consent *c = (Consent *)GetWindowLongPtrW(dialog,DWLP_USER);
    if (msg == WM_INITDIALOG) {
        c = (Consent *)l;
        SetWindowLongPtrW(dialog,DWLP_USER,(LONG_PTR)c);
        if (!initialize(dialog,c)) EndDialog(dialog,-1);
        return FALSE; // focus was set explicitly to Cancel
    }
    if (!c) return FALSE;
    switch (msg) {
        case WM_CTLCOLORDLG:
        case WM_CTLCOLORSTATIC:
        case WM_CTLCOLOREDIT:
            SetTextColor((HDC)w,c->fg);
            SetBkColor((HDC)w,c->bg);
            return (INT_PTR)c->background;
        case WM_DRAWITEM:
            if (w == ACCEPT_BUTTON || w == IDCANCEL) {
                draw_button(c,(const DRAWITEMSTRUCT *)l);
                return TRUE;
            }
            break;
        case WM_COMMAND:
            if (LOWORD(w) == IDCANCEL) { EndDialog(dialog,0); return TRUE; }
            // Only the native Accept button can approve; Enter/Escape and the
            // close button must not produce implicit consent.
            if (LOWORD(w) == ACCEPT_BUTTON && HIWORD(w) == BN_CLICKED &&
                    (HWND)l == c->yes && GetFocus() == c->yes) {
                EndDialog(dialog,1);
                return TRUE;
            }
            break;
        case WM_CLOSE:
            EndDialog(dialog,0);
            return TRUE;
    }
    return FALSE;
}

int snapvere_confirm(HWND parent, const wchar_t *caption, const wchar_t *title,
        const wchar_t *message, const wchar_t *accept, const wchar_t *cancel, int dark) {
    union { DWORD alignment; WORD words[512]; } storage = {0};
    DLGTEMPLATE *dlg = (DLGTEMPLATE *)storage.words;
    WORD *tail;
    Consent c = {0};
    INT_PTR result;
    size_t length;
    if (!IsWindow(parent) || !caption || !title || !message || !accept || !cancel) return -1;
    length = wcslen(caption);
    if (length > 400) return -1;
    dlg->style = WS_POPUP|WS_CAPTION|WS_SYSMENU|DS_MODALFRAME|DS_CENTER;
    dlg->dwExtendedStyle = WS_EX_DLGMODALFRAME;
    dlg->cdit = 0;
    dlg->cx = 260;
    dlg->cy = 160;
    tail = (WORD *)((BYTE *)dlg + sizeof(DLGTEMPLATE));
    *tail++ = 0; // menu
    *tail++ = 0; // default dialog class
    CopyMemory(tail,caption,(length+1)*sizeof(wchar_t));
    c.title=title; c.message=message; c.accept=accept; c.cancel=cancel;
    c.dark=dark != 0;
    result = DialogBoxIndirectParamW(GetModuleHandleW(NULL),dlg,parent,procedure,(LPARAM)&c);
    if (c.heading) DeleteObject(c.heading);
    if (c.normal) DeleteObject(c.normal);
    if (c.background) DeleteObject(c.background);
    return result == 1 ? 1 : (result == 0 ? 0 : -1);
}
