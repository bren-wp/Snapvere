# Snapvere by Brendigo
"""Browser layout smoke checks of the real web templates, with isolated PHP and no live accounts."""
import json
import os
import shutil
import socket
import subprocess
import tempfile
import time
from pathlib import Path
from urllib.request import urlopen
from playwright.sync_api import expect, sync_playwright

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/"docs/web-visual-audit"
OUT.mkdir(parents=True,exist_ok=True)
def start(root,env,router=None):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1",0)); port=sock.getsockname()[1]
    command=["php","-S",f"127.0.0.1:{port}","-t",str(root)]
    if router: command.append(str(router))
    proc=subprocess.Popen(command,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    base=f"http://127.0.0.1:{port}"
    for _ in range(60):
        try:
            with urlopen(base,timeout=1): return proc,base
        except OSError: time.sleep(.1)
    proc.terminate();proc.wait();raise RuntimeError("Local site did not start")

with tempfile.TemporaryDirectory() as tmp:
    root=Path(tmp); share=root/"links"; update=root/"update"
    shutil.copytree(ROOT/"deploy/snpv.re",share)
    shutil.copytree(ROOT/"deploy/update.snapvere.com",update)
    for target in [share,update]:
        for name in ["styles.css","favicon.svg","fonts/inter-latin.woff2"]:
            dest=target/name;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(ROOT/"branding/web"/name,dest)
    for name in ["index.html","share.js","share-history.js","share.css","direct.html","direct.css","direct.mjs"]:
        shutil.copyfile(ROOT/"services/sharing"/name,share/("viewer.html" if name=="index.html" else name))
    (update/"stable.json").write_text(json.dumps({"product":"snapvere-installed-delta-v1","channel":"stable","version":"1.0.8","notes":"Layout test catalog","packages":[]}))
    router=root/"router.php"
    router.write_text("""<?php $p=parse_url($_SERVER['REQUEST_URI'],PHP_URL_PATH); if ($p==='/' || $p==='/direct' || $p==='/direct.mjs' || $p==='/direct.css' || str_starts_with($p,'/api/v1/')) {require $_SERVER['DOCUMENT_ROOT'].'/index.php';return true;} return false;""")
    env={k:v for k,v in os.environ.items() if not k.startswith("SNAPVERE_")}
    processes=[]
    try:
        p,links=start(share,env,router);processes.append(p)
        p,updates=start(update,env);processes.append(p)
        pages={"links":links+"/","direct":links+"/direct","updates":updates+"/"}
        report=[]
        with sync_playwright() as pw:
            browser=pw.chromium.launch()
            for width in [320,390,768,1440]:
                for label,url in pages.items():
                    page=browser.new_page(viewport={"width":width,"height":900})
                    errors=[];page.on("pageerror",lambda error: errors.append(str(error)))
                    # A page may keep network connections active after its UI is ready.
                    # Verify the actual document, font and application readiness instead.
                    response=page.goto(url,wait_until="domcontentloaded",timeout=45000)
                    assert response is not None and response.ok,(label,width,response.status if response else None)
                    expect(page.locator("h1")).to_be_visible(timeout=15000)
                    page.wait_for_function("document.fonts.status === 'loaded'",timeout=15000)
                    page.wait_for_timeout(350)
                    size=page.evaluate("({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth})")
                    assert size["scroll"]<=size["width"]+1,(label,width,size)
                    assert not errors,(label,width,errors)
                    assert page.locator("h1").count()==1,(label,width)
                    page.screenshot(path=str(OUT/f"{label}-{width}.png"),full_page=True,animations="disabled")
                    report.append({"page":label,"width":width,"overflow":False,"javascriptErrors":errors})
                    page.close()
            browser.close()
        (OUT/"report.json").write_text(json.dumps({"scope":"Public sharing and update pages; no native screenshots", "checks":report},indent=2))
    finally:
        for p in processes:p.terminate()
        for p in processes:p.wait()
print("12 responsive sharing and update page checks passed")
