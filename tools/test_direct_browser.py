#!/usr/bin/env python3
# Snapvere by Brendigo
"""Real Chromium peers, actual Node signaling service, no production traffic."""
import hashlib
import json
import os
from pathlib import Path
import socket
import subprocess
import tempfile
import time
import urllib.request

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SIGNAL_PATH = "/api/v1/direct-signal"
DESKTOP_MODULE = ROOT / "apps/desktop/src/lib/directShare.ts"


def desktop_sender_module():
    return subprocess.check_output(["node", "--input-type=module", "-e",
        'import {stripTypeScriptTypes} from "node:module";'
        'import {readFileSync} from "node:fs";'
        'process.stdout.write(stripTypeScriptTypes(readFileSync(process.argv[1],"utf8")))',
        str(DESKTOP_MODULE)], text=True).replace("../../../../services/sharing/direct.mjs", "/direct.mjs")


def inventory(root):
    return sorted((str(p.relative_to(root)), p.stat().st_size if p.is_file() else None)
                  for p in root.rglob("*"))


def run():
    with tempfile.TemporaryDirectory() as work, sync_playwright() as playwright:
        work = Path(work)
        storage = work / "private"
        storage.mkdir(mode=0o700)
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        base = f"http://127.0.0.1:{port}"
        env = dict(os.environ, PORT=str(port),
                   SNAPVERE_SHARE_STORAGE=str(storage),
                   SNAPVERE_SHARE_KEY="disposable-browser-test-key-not-production")
        server = subprocess.Popen(["node", str(ROOT / "services/sharing/server.mjs")],
                                  env=env, cwd=ROOT, stdout=subprocess.DEVNULL,
                                  stderr=subprocess.DEVNULL)
        try:
            for _ in range(60):
                if server.poll() is not None:
                    raise RuntimeError("Node signaling fixture exited")
                try:
                    with urllib.request.urlopen(base+"/direct", timeout=1) as response:
                        if response.status == 200:
                            break
                except OSError:
                    time.sleep(0.2)
            else:
                raise RuntimeError("Node signaling fixture unavailable")
            before = inventory(storage)
            browser = playwright.chromium.launch(headless=True)
            try:
                desktop_module = desktop_sender_module()
                for size, streamed, desktop in ((2*1024**2+5, False, False),
                                                 (17*1024**2+31, True, False),
                                                 (65*1024**2+31, True, True)):
                    source = work / ("desktop-source.bin" if desktop else "streamed.bin" if streamed else "download.bin")
                    with source.open("wb") as file:
                        remaining = size
                        block = bytes(range(256))*256
                        while remaining:
                            part = block[:min(remaining, len(block))]
                            file.write(part)
                            remaining -= len(part)
                    with source.open("rb") as original:
                        digest = hashlib.file_digest(original, "sha256").hexdigest()
                    sender = browser.new_context(accept_downloads=True)
                    receiver = browser.new_context(accept_downloads=True)
                    signals = []
                    try:
                        def route_request(route):
                            req = route.request
                            if desktop and req.url == base+"/fixture-sender.mjs":
                                route.fulfill(status=200, content_type="text/javascript", body=desktop_module)
                                return
                            if desktop and req.url == base+"/fixture-boot.mjs":
                                route.fulfill(status=200, content_type="text/javascript", body="""
                                  import {startDirectShare} from "/fixture-sender.mjs";
                                  const input=document.querySelector("#source");
                                  document.querySelector("#offer").onclick=async()=>{
                                    const file=input.files[0],controller=new AbortController();
                                    try{
                                      const link=await startDirectShare({
                                        name:file.name,size:file.size,
                                        read:async(offset)=>{
                                          window.nativeReads.push(offset);
                                          return file.slice(offset,offset+262144).arrayBuffer();
                                        },
                                        close:async()=>{window.nativeClosed++;}
                                      },false,controller.signal,event=>{
                                        document.querySelector("#direct-status").textContent=event.phase;
                                      });
                                      document.querySelector("#code").value=link;
                                      document.querySelector("#pairing").hidden=false;
                                    }catch{document.querySelector("#direct-status").textContent="failed";}
                                  };
                                  window.nativeReads=[];window.nativeClosed=0;
                                """)
                                return
                            if desktop and req.url == base+"/fixture-sender":
                                route.fulfill(status=200,content_type="text/html",body="""<!doctype html>
                                  <meta charset="utf-8"><input id="source" type="file">
                                  <button id="offer">Create private invitation</button>
                                  <div id="pairing" hidden><textarea id="code"></textarea></div>
                                  <p id="direct-status"></p><script type="module" src="/fixture-boot.mjs"></script>
                                """, headers={"Content-Security-Policy":"default-src 'self'; script-src 'self'; connect-src 'self' https://snpv.re"})
                                return
                            if desktop and req.url == base+"/direct.mjs":
                                # Only the test's transport URL changes. All
                                # signaling crypto and desktop sender logic is real.
                                module=(ROOT/"services/sharing/direct.mjs").read_text(encoding="utf-8")
                                old='desktop?"https://snpv.re/api/v1/direct-signal":"/api/v1/direct-signal"'
                                assert module.count(old)==1
                                route.fulfill(status=200,content_type="text/javascript",
                                              body=module.replace(old,'"/api/v1/direct-signal"'))
                                return
                            if not req.url.startswith(base+"/"):
                                route.abort()
                                return
                            if req.method == "POST":
                                assert req.url == base+SIGNAL_PATH
                                data = json.loads(req.post_data)
                                assert set(data) <= {"action", "room", "box"}
                                assert len(req.post_data) <= 101000
                                assert len(data["room"]) == 64
                                signals.append(data["action"])
                                # Test-only localhost Origin translation. The
                                # actual server validates production Origin.
                                headers = dict(req.headers, origin="http://tauri.localhost" if desktop else "https://snpv.re")
                                response = route.fetch(headers=headers, max_redirects=0)
                                route.fulfill(response=response)
                            else:
                                route.continue_()
                        sender.route("**/*", route_request)
                        receiver.route("**/*", route_request)
                        if streamed:
                            # Replace only the interactive picker with an OPFS
                            # file handle. Real browser disk streaming remains
                            # in use; no synthetic in-memory receive sink.
                            receiver.add_init_script("""
                                Object.defineProperty(window,"showSaveFilePicker",{
                                  configurable:true,value:async()=>{
                                    const root=await navigator.storage.getDirectory();
                                    return root.getFileHandle("received.bin",{create:true});
                                  }});
                            """)
                        else:
                            receiver.add_init_script("""
                                Object.defineProperty(window,"showSaveFilePicker",{
                                  configurable:true,value:undefined});
                            """)
                        a, b = sender.new_page(), receiver.new_page()
                        a.goto(base+("/fixture-sender" if desktop else "/direct"))
                        a.locator("#source").set_input_files(source)
                        a.locator("#offer").click()
                        try:
                            a.locator("#pairing").wait_for(timeout=45000)
                        except Exception:
                            phase=a.locator("#direct-status").inner_text()
                            if desktop:
                                assert phase!="failed", "Desktop sender failed before invitation"
                            raise
                        link = a.locator("#code").input_value()
                        assert link.startswith(("https://snpv.re" if desktop else base)+"/direct#") and len(link.rsplit("#",1)[1]) == 64
                        b.goto(base+"/direct#"+link.rsplit("#",1)[1])
                        assert "#" not in b.url
                        b.locator("#answer").click()
                        b.locator("#save").wait_for(timeout=45000)
                        assert b.locator("#file-name").inner_text() == source.name
                        assert b.locator("#progress").is_hidden()
                        b.locator("#save").click()
                        if streamed:
                            b.get_by_text("File saved successfully.", exact=True).wait_for(timeout=120000)
                            result = b.evaluate("""async()=>{
                                const root=await navigator.storage.getDirectory();
                                const handle=await root.getFileHandle("received.bin");
                                const file=await handle.getFile();
                                const bytes=new Uint8Array(await crypto.subtle.digest("SHA-256",await file.arrayBuffer()));
                                return {size:file.size,digest:Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("")};
                            }""")
                            assert result == {"size":size,"digest":digest}
                        else:
                            b.locator("#download").wait_for(timeout=120000)
                            with b.expect_download() as downloaded:
                                b.locator("#download").click()
                            received = Path(downloaded.value.path())
                            assert received.stat().st_size == size
                            assert hashlib.sha256(received.read_bytes()).hexdigest() == digest
                        a.get_by_text("complete" if desktop else "Transfer complete. Recipient confirmed all bytes.", exact=True).wait_for(timeout=15000)
                        if desktop:
                            native_reads=a.evaluate("window.nativeReads")
                            assert native_reads==list(range(0,size,262144))
                            assert a.evaluate("window.nativeClosed")==1
                        assert {"create","offer","answer","poll"} <= set(signals)
                        assert inventory(storage) == before
                        print(f"PASS: {'desktop protocol' if desktop else 'browser'} sender, single URL, {size} bytes, exact SHA-256, unchanged server store")
                    finally:
                        sender.close()
                        receiver.close()
            finally:
                browser.close()
        finally:
            server.terminate()
            server.wait(timeout=10)


if __name__ == "__main__":
    run()
