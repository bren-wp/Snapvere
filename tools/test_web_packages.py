#!/usr/bin/env python3
# Snapvere by Brendigo
"""Local HTTP acceptance for both extracted root-level deployment archives."""
import base64
import hashlib
import hmac
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import zipfile

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

opener = urllib.request.build_opener(NoRedirect())

def request(url, method="GET", headers=None, data=None):
    try:
        response = opener.open(urllib.request.Request(url, data=data, headers=headers or {}, method=method), timeout=10)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        return response.status, response.headers, response.read()

def start(root, env, router=None):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    enabled = "1" if env.get("SNAPVERE_REQUIRE_APCU")=="1" else "0"
    command = ["php", "-d", "apc.enabled="+enabled, "-d", "apc.enable_cli="+enabled,
               "-S", f"127.0.0.1:{port}", "-t", str(root)]
    if router:
        command.append(str(root / router))
    proc = subprocess.Popen(command, cwd=root, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    base = f"http://127.0.0.1:{port}"
    for _ in range(50):
        try:
            if request(base + "/")[0] == 200:
                return proc, base
        except (OSError, urllib.error.URLError):
            pass
        time.sleep(0.1)
    proc.terminate()
    proc.wait()
    raise RuntimeError("PHP fixture did not start")

def stop(proc):
    proc.terminate()
    proc.wait(timeout=10)

def extract(directory, name, target):
    with zipfile.ZipFile(directory / name) as z:
        names = z.namelist()
        assert "index.php" in names and ".htaccess" in names
        assert all(not Path(n).is_absolute() and ".." not in Path(n).parts for n in names)
        assert not any(n.endswith("/key") or n == "key" for n in names)
        assert not any(n.lower().startswith("cloud/") for n in names), "Retired account service in package"
        z.extractall(target)


def test_web_asset_mirror_contract():
    from build_owner_web import WEB_ASSET_MIRRORS, verified_web_asset_mirrors
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        assert not verified_web_asset_mirrors(root)
        for mirror, canonical in WEB_ASSET_MIRRORS.items():
            for name in (canonical, mirror):
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(canonical.encode("ascii"))
        assert verified_web_asset_mirrors(root) == set(WEB_ASSET_MIRRORS)
        mirror = root / next(iter(WEB_ASSET_MIRRORS))
        mirror.write_bytes(b"unexpected change")
        try:
            verified_web_asset_mirrors(root)
        except ValueError as error:
            assert "differs from canonical source" in str(error)
        else:
            raise AssertionError("Divergent deployment mirror was accepted")
        mirror.unlink()
        try:
            verified_web_asset_mirrors(root)
        except ValueError as error:
            assert "Missing or unsafe" in str(error)
        else:
            raise AssertionError("Missing deployment mirror was accepted")


def main(directory):
    from build_owner_web import design_ready, MARKETING_PACKAGES
    test_web_asset_mirror_contract()
    expected = {"snpv.re-English.zip", "update.snapvere.com-English.zip"}
    if design_ready():
        expected.add("snapvere.com-English.zip")
    assert {path.name for path in directory.glob("*.zip")} == expected, "Unexpected web package inventory"
    if "snapvere.com-English.zip" in expected:
        with zipfile.ZipFile(directory / "snapvere.com-English.zip") as z:
            names = set(z.namelist())
            assert {"index.html", ".htaccess", "early-access/index.php", "assets/css/cloud/plans.css"} <= names
            assert not any(n.lower().startswith(("cloud/", "core/cloud/", "assets/js/cloud/")) for n in names)
            assert all("files/current/" + name in names for name in MARKETING_PACKAGES.values())
            assert "files/current/Snapvere-Setup.msi" not in names
            gate = z.read("core/gate-core.php").decode("utf-8")
            assert "windows-msi" not in gate
            assert "{{SHA_" not in gate
            page = z.read("index.html").decode("utf-8")
            assert "Personal" in page and "250" in page and "Studio" in page
            assert "{{SNAPVERE_VERSION}}" not in page
            assert 'href="/cloud/register"' not in page and 'href="/cloud/"' not in page
            for line in z.read("files/current/SHA256SUMS.txt").decode("ascii").splitlines():
                digest, name = line.split("  ", 1)
                assert hashlib.sha256(z.read("files/current/" + name)).hexdigest() == digest
                assert f"\x27current/{name}\x27=>\x27{digest}\x27" in gate
    if design_ready():
        from build_web_packages import FULL_FORMATS
        from generate_update_manifest import package_names_for_version
        with zipfile.ZipFile(directory / "update.snapvere.com-English.zip") as z:
            inventory = json.loads(z.read("release-assets.json"))
            assert inventory["product"] == "snapvere-full-release-v1"
            formats = {name: FULL_FORMATS[name] for name in package_names_for_version(inventory["version"])}
            assert {p["distribution"] for p in inventory["packages"]} == set(formats.values())
            assert len(inventory["packages"]) == len(formats)
            receipt = json.loads((directory / "deployment-manifest.json").read_bytes())
            assert inventory["version"] == receipt["version"]
            assert inventory["release_id"] == receipt["release_id"]
            assert inventory["source_sha"] == receipt["release_target"]
            for item in inventory["packages"]:
                assert item["path"] == f"/releases/v{inventory['version']}/{item['name']}"
                name = item["path"].lstrip("/")
                assert z.getinfo(name).file_size == item["size"]
                with z.open(name) as stream:
                    assert hashlib.file_digest(stream, "sha256").hexdigest() == item["sha256"]
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        share = tmp / "share"
        update = tmp / "update"
        extract(directory, "snpv.re-English.zip", share)
        extract(directory, "update.snapvere.com-English.zip", update)
        env = dict(os.environ, SNAPVERE_SHARE_STORAGE=str(tmp / "private"), SNAPVERE_TEST_LEGACY_UPLOADS="1")
        production_env = dict(env, SNAPVERE_SHARE_STORAGE=str(tmp / "direct-only"), SNAPVERE_TEST_LEGACY_UPLOADS="0")
        proc, base = start(share, production_env, "index.php")
        try:
            for retired in ("/cloud", "/cloud/", "/cloud/register.php", "/cloud/api.php?action=account"):
                assert request(base+retired)[0]==410, retired
            code, headers, body = request(base+"/direct")
            assert code==200 and b"Direct transfer" in body and "no-store" in headers.get("Cache-Control","")
            assert request(base+"/direct.mjs")[0]==200
            assert request(base+"/direct.css")[0]==200
            headers={"Origin":"https://snpv.re","Content-Type":"application/json"}
            room="a"*64
            def signal(action, box=None):
                data={"action":action,"room":room}
                if box is not None:
                    data["box"]=box
                return request(base+"/api/v1/direct-signal","POST",headers,json.dumps(data).encode())
            assert signal("create","bad")[0]==400
            for origin in ("http://tauri.localhost","https://tauri.localhost","tauri://localhost"):
                code,cors,_=request(base+"/api/v1/direct-signal","OPTIONS",{"Origin":origin,"Access-Control-Request-Method":"POST","Access-Control-Request-Headers":"content-type"})
                assert code==204 and cors.get("Access-Control-Allow-Origin")==origin and cors.get("Access-Control-Allow-Methods")=="POST"
            availability=signal("offer")[0]
            assert availability in (404,503)
            if production_env.get("SNAPVERE_REQUIRE_APCU")=="1":
                assert availability==404, "Required APCu signaling backend unavailable"
            if availability==404:
                assert signal("create","O"*80)[0]==201
                assert json.loads(signal("offer")[2])=={"box":"O"*80}
                assert json.loads(signal("poll")[2])=={"box":None}
                assert signal("answer","A"*80)[0]==201
                assert signal("answer","A"*80)[0]==409
                assert json.loads(signal("poll")[2])=={"box":"A"*80}
                # Same socket address, different rooms. Forwarded headers do not
                # override the trusted connection address. Use distinct slots.
                for i in range(1,8):
                    room=f"{i:02x}"+"b"*62
                    headers["X-Forwarded-For"]=f"192.0.2.{i}"
                    assert signal("create","O"*80)[0]==201
                room="08"+"b"*62
                assert signal("create","O"*80)[0]==429
            else:
                assert signal("create","O"*80)[0]==503
                print("APCu unavailable in PHP test server; fail-closed verified, live APCu acceptance required.")
            for suffix in ("","/grant","/resume/begin","/resume/chunk","/resume/finish"):
                assert request(base+"/api/v1/shares"+suffix,"POST",{"Origin":"http://tauri.localhost"},b"")[0]==410
            assert not (tmp/"direct-only").exists()
        finally:
            stop(proc)
        # Independently exercise fail-closed when the RAM backend is absent.
        disabled_env = dict(production_env, SNAPVERE_REQUIRE_APCU="0")
        proc, base = start(share, disabled_env, "index.php")
        try:
            code, _, _ = request(base+"/api/v1/direct-signal","POST",
                                 {"Origin":"https://snpv.re","Content-Type":"application/json"},
                                 json.dumps({"action":"offer","room":"a"*64}).encode())
            assert code==503, "Signaling must not fall back to disk without APCu"
            assert not (tmp/"direct-only").exists()
        finally:
            stop(proc)
        assert not (share / "setup.php").exists()
        short_env = dict(env, SNAPVERE_SHARE_STORAGE=str(tmp / "private-short"))
        proc, base = start(share, short_env, "index.php")
        try:
            api = base + "/api/v1/links"
            headers = {"Origin": "https://snpv.re", "Content-Type": "application/json"}
            for invalid in ("javascript:alert(1)", "http://127.0.0.1", "https://user@github.com"):
                assert request(api, "POST", headers, json.dumps({"url": invalid}).encode())[0] == 400
            destination = "https://github.com/bren-wp/Snapvere?x=1#readme"
            for ttl in (0,None,"3600",86401):
                assert request(api,"POST",headers,json.dumps({"url":destination,"ttl":ttl}).encode())[0]==400
            started=int(time.time()*1000)
            code, _, body = request(api, "POST", headers, json.dumps({"url": destination,"ttl":3600}).encode())
            assert code == 201
            receipt = json.loads(body)
            token = receipt["url"].rsplit("/", 1)[1]
            assert len(token)==22 and len(receipt["revocation"])==43
            assert started+3600000<=receipt["expiresAt"]<=int(time.time()*1000)+3600000
            endpoint = api + "/" + token
            assert json.loads(request(endpoint)[2]) == {"destination": destination, "expiresAt": receipt["expiresAt"]}
            code, response_headers, _ = request(base + "/l/" + token)
            assert code == 200 and response_headers.get("Location") is None
            assert request(endpoint, "DELETE", {"Authorization": "Bearer bad"})[0] == 404
            assert request(endpoint, "DELETE", {"Authorization": "Bearer " + receipt["revocation"]})[0] == 204
            assert request(endpoint)[0] == 404
            # A pre-upgrade 43-character link remains usable and revocable.
            legacy = "L" * 43
            legacy_secret = "R" * 43
            legacy_id = hashlib.sha256(legacy.encode()).hexdigest()
            legacy_revoke = hashlib.sha256(legacy_secret.encode()).hexdigest()
            expiry = receipt["expiresAt"]
            payload = json.dumps([destination, expiry, legacy_revoke], separators=(",", ":"), ensure_ascii=False)
            key = (tmp / "private-short" / "key").read_bytes()
            mac = hmac.new(key, ("snapvere-short-v1:" + legacy_id + ":" + payload).encode(), hashlib.sha256).hexdigest()
            (tmp / "private-short" / ("short-" + legacy_id)).write_text(json.dumps({"url": destination, "expiresAt": expiry, "revoke": legacy_revoke, "mac": mac}))
            assert request(base + "/l/" + legacy)[0] == 200
            assert json.loads(request(api + "/" + legacy)[2])["destination"] == destination
            assert request(api + "/" + legacy, "DELETE", {"Authorization": "Bearer " + legacy_secret})[0] == 204
            assert request(base+"/maintenance.php")[0]==404
        finally:
            stop(proc)
        proc, base = start(share, env, "index.php")
        try:
            api = base + "/api/v1/shares"
            assert request(api+"/grant", "POST", data=b"")[0] == 400
            origin = {"Origin":"http://tauri.localhost"}
            code, _, body = request(api+"/grant", "POST", origin, b"")
            assert code == 201
            grant = json.loads(body)["grant"]
            private = tmp / "private"
            original_key = (private / "key").read_bytes()
            # Simulate known expired data, a current share, unknown extra
            # content, malformed metadata and old/recent replay markers.
            now = int(time.time()*1000)
            fixture = b"retention fixture"
            def fixture_share(letter, expiry, extra=False, malformed=False):
                folder = private / (letter * 64)
                folder.mkdir(mode=0o700)
                (folder/"media").write_bytes(fixture)
                metadata = {"type":"image/png","size":len(fixture),"expiresAt":expiry,
                            "sha256":hashlib.sha256(fixture).hexdigest(),"grant":"1"*64,"revoke":"2"*64}
                (folder/"meta.json").write_text("invalid" if malformed else json.dumps(metadata))
                if extra:
                    (folder/"unknown").write_bytes(b"keep")
                return folder
            expired = fixture_share("a", now-1000)
            active = fixture_share("b", now+3600000)
            unknown = fixture_share("c", now-1000, extra=True)
            malformed = fixture_share("d", now-1000, malformed=True)
            old_marker=private/("used-"+"e"*64)
            current_marker=private/("used-"+"f"*64)
            old_marker.write_text(str(now-91000000))
            current_marker.write_text(str(now))
            extra_grants=[]
            for _ in range(3):
                code,_,body=request(api+"/grant","POST",origin,b"")
                assert code==201
                extra_grants.append(json.loads(body)["grant"])
            assert request(api+"/grant", "POST", origin, b"")[0] == 429
            assert not expired.exists() and not old_marker.exists()
            assert (active/"media").read_bytes()==fixture
            assert (unknown/"unknown").read_bytes()==b"keep"
            assert (malformed/"meta.json").read_text()=="invalid"
            assert current_marker.read_text()==str(now)
            assert (private/"key").read_bytes() == original_key
            # Scheduled maintenance needs no HTTP request or upload grant.
            scheduled=fixture_share("9",now-1000)
            maintenance=subprocess.run(["php",str(share/"maintenance.php")],env=env,capture_output=True,check=True)
            assert json.loads(maintenance.stdout)["expiredRecordsRemoved"]>=1
            assert not scheduled.exists() and active.exists() and unknown.exists() and malformed.exists()
            assert (private/"key").read_bytes()==original_key
            png = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=")
            headers = {"Authorization": "Bearer " + grant, "Content-Type": "image/png", "X-Share-TTL": "3600"}
            assert request(api, "POST", {**headers, "Authorization": "Bearer bad"}, png)[0] == 401
            assert request(api, "POST", headers, b"invalid")[0] == 415
            code, _, body = request(api, "POST", headers, png)
            assert code == 201
            result = json.loads(body)
            endpoint = api + "/" + result["url"].rsplit("/", 1)[1]
            assert request(api, "POST", headers, png)[0] == 409
            assert json.loads(request(api + "/recover", "POST", {"Authorization": "Bearer " + grant}, b"")[2]) == result
            public_meta=json.loads(request(endpoint)[2])
            assert public_meta["sha256"] == hashlib.sha256(png).hexdigest() and "mac" not in public_meta
            meta_path=private/hashlib.sha256(result["url"].rsplit("/",1)[1].encode()).hexdigest()/"meta.json"
            original_metadata=meta_path.read_bytes()
            changed=json.loads(original_metadata)
            assert changed["version"]==2
            changed["expiresAt"]+=1000
            meta_path.write_text(json.dumps(changed))
            assert request(endpoint)[0]==404
            assert request(endpoint+"/download")[0]==404
            assert request(api+"/recover","POST",{"Authorization":"Bearer "+grant},b"")[0]==404
            assert request(endpoint,"DELETE",{"Authorization":"Bearer "+result["revocation"]})[0]==404
            meta_path.write_bytes(original_metadata)
            assert request(endpoint + "/media")[2] == png
            code, headers_download, body = request(endpoint + "/download")
            assert code==200 and body==png and headers_download.get("Content-Disposition")=="attachment; filename=Snapvere.png"
            code, _, body = request(endpoint + "/media", headers={"Range": "bytes=0-7"})
            assert code == 206 and body == png[:8]
            media_path = private / hashlib.sha256(result["url"].rsplit("/", 1)[1].encode()).hexdigest() / "media"
            media_path.write_bytes(b"x" * len(png))
            assert request(endpoint + "/media")[0] == 404
            assert request(endpoint + "/download")[0] == 404
            assert request(endpoint + "/media", headers={"Range": "bytes=0-7"})[0] == 404
            media_path.write_bytes(png)
            assert request(endpoint + "/media")[2] == png
            assert request(endpoint, "DELETE", {"Authorization": "Bearer bad"})[0] == 404
            assert request(endpoint, "DELETE", {"Authorization": "Bearer " + result["revocation"]})[0] == 204
            assert request(endpoint)[0] == 404
            assert request(api + "/recover", "POST", {"Authorization": "Bearer " + grant}, b"")[0] == 404
            # Resume one logical upload after a simulated lost chunk acknowledgement.
            payload=png+b"x"*(17*1024*1024)
            auth={"Authorization":"Bearer "+extra_grants[0]}
            spec={**auth,"X-Share-Type":"image/png","X-Share-Size":str(len(payload)),
                  "X-Share-SHA256":hashlib.sha256(payload).hexdigest(),"X-Share-TTL":"3600"}
            resume=api+"/resume/"
            assert request(resume+"begin","POST",spec,b"")[0]==200
            assert request(api,"POST",{**headers,**auth},png)[0]==409
            def chunk(offset,body):
                return request(resume+"chunk","POST",{**auth,"Content-Type":"application/octet-stream","X-Share-Offset":str(offset)},body)
            assert chunk(262144,payload[262144:524288])[0]==409
            assert request(resume+"finish","POST",auth,b"")[0]==409
            assert chunk(0,payload[:262144])[0]==200
            assert json.loads(request(resume+"status","POST",auth,b"")[2])["offset"]==262144
            upload_dir=private/("resume-"+hashlib.sha256(extra_grants[0].encode()).hexdigest())
            manifest=upload_dir/"upload.json"
            original_manifest=manifest.read_bytes()
            manifest.write_bytes(original_manifest.replace(b'"ttl":3600',b'"ttl":86400'))
            assert request(resume+"status","POST",auth,b"")[0]==404
            assert request(resume+"begin","POST",spec,b"")[0]==409
            manifest.write_bytes(original_manifest)
            # A pre-authentication checkpoint requires explicit same-spec begin.
            (upload_dir/"upload.mac").unlink()
            assert request(resume+"status","POST",auth,b"")[0]==404
            assert request(resume+"begin","POST",{**spec,"X-Share-TTL":"86400"},b"")[0]==409
            assert request(resume+"begin","POST",spec,b"")[0]==200
            assert (upload_dir/"upload.mac").is_file()
            assert manifest.read_bytes()==original_manifest
            assert json.loads(request(resume+"status","POST",auth,b"")[2])["offset"]==262144
            assert chunk(0,payload[:262144])[0]==200
            assert chunk(0,b"z"*262144)[0]==409
            assert request(resume+"begin","POST",{**spec,"X-Share-TTL":"86400"},b"")[0]==409
            # Simulate a fully written but uncommitted block after interruption.
            staging=upload_dir/"staged-chunk-0001"
            staging.write_bytes(payload[262144:524288])
            assert json.loads(request(resume+"status","POST",auth,b"")[2])["offset"]==262144
            assert chunk(262144,b"z"*262144)[0]==409
            assert staging.read_bytes()==payload[262144:524288]
            assert chunk(262144,payload[262144:524288])[0]==200
            assert not staging.exists()
            for offset in range(524288,len(payload),262144):
                assert chunk(offset,payload[offset:offset+262144])[0]==200
            code,_,body=request(resume+"finish","POST",auth,b"")
            assert code==201
            committed=json.loads(body)
            assert request(api+"/"+committed["url"].rsplit("/",1)[1]+"/media")[2]==payload
            assert json.loads(request(api+"/recover","POST",auth,b"")[2])==committed
            assert request(resume+"finish","POST",auth,b"")[0]==409
            # Model the prepared publication at the journal/rename boundary.
            grant_hash=hashlib.sha256(extra_grants[0].encode()).hexdigest()
            published=private/hashlib.sha256(committed["url"].rsplit("/",1)[1].encode()).hexdigest()
            prepared=private/("publication-"+grant_hash)
            published.rename(prepared)
            journal=private/("used-"+grant_hash)
            original_journal=journal.read_bytes()
            tampered=json.loads(original_journal)
            tampered["meta"]["expiresAt"]+=1
            journal.write_text(json.dumps(tampered))
            assert request(resume+"finish","POST",auth,b"")[0]==409
            journal.write_bytes(original_journal)
            assert json.loads(request(resume+"status","POST",auth,b"")[2])["offset"]==len(payload)
            corrupt=payload[:-1]+b"z"
            (prepared/"media").write_bytes(corrupt)
            assert request(resume+"finish","POST",auth,b"")[0]==409
            assert (prepared/"media").read_bytes()==corrupt
            (prepared/"media").write_bytes(payload)
            code,_,body=request(resume+"finish","POST",auth,b"")
            assert code==201 and json.loads(body)==committed
            bad_auth={"Authorization":"Bearer "+extra_grants[1]}
            assert request(resume+"begin","POST",{**spec,**bad_auth,"X-Share-SHA256":"0"*64},b"")[0]==200
            for offset in range(0,len(payload),262144):
                assert request(resume+"chunk","POST",{**bad_auth,"Content-Type":"application/octet-stream","X-Share-Offset":str(offset)},payload[offset:offset+262144])[0]==200
            assert request(resume+"finish","POST",bad_auth,b"")[0]==415
            assert request(resume+"abort","POST",bad_auth,b"")[0]==204
            assert request(resume+"begin","POST",{**spec,**bad_auth},b"")[0]==409
            # Lost abort acknowledgement: retry is idempotent.
            assert request(resume+"abort","POST",bad_auth,b"")[0]==204
            # The grant may have been issued but begin never reached the server.
            unused={"Authorization":"Bearer "+extra_grants[2]}
            assert request(resume+"abort","POST",unused,b"")[0]==204
            assert request(resume+"abort","POST",unused,b"")[0]==204
            assert request(resume+"begin","POST",{**spec,**unused},b"")[0]==409
            # A committed or previously revoked link must never be treated
            # as a discarded unfinished upload.
            assert request(resume+"abort","POST",auth,b"")[0]==409
            assert request(resume+"abort","POST",{"Authorization":"Bearer "+grant},b"")[0]==409
            assert request(api+"/"+committed["url"].rsplit("/",1)[1]+"/media")[2]==payload
            assert request(api+"/"+committed["url"].rsplit("/",1)[1],"DELETE",{"Authorization":"Bearer "+committed["revocation"]})[0]==204
            assert request(resume+"finish","POST",auth,b"")[0]==409
        finally:
            stop(proc)
        proc, base = start(update, os.environ)
        try:
            manifest = json.loads(request(base + "/stable.json")[2])
            page = request(base + "/")[2].decode()
            if "signed" in manifest:
                catalog = json.loads(manifest["signed"])
                assert catalog["product"] == "snapvere-installed-upgrade-v1"
                entry = catalog["packages"][0]
                version = catalog["version"]
                status, _, body = request(base + "/download.php?version=" + version + "&from=" + entry["from"] + "&package=" + entry["name"])
                assert status == 200 and len(body) == entry["size"]
                assert hashlib.sha256(body).hexdigest() == entry["sha256"]
                assert "Download update" in page
            else:
                assert manifest["product"] == "snapvere-installed-delta-v1"
                assert manifest["packages"] == []
                assert "No compatible update available" in page
                version = manifest["version"]
            for name in ["Snapvere-Setup.exe","Snapvere-Pro-Setup.exe","Snapvere-Portable.exe","Snapvere-Pro-Linux-x86_64.AppImage","Snapvere-Linux-amd64.deb","Snapvere-Pro-Update.exe"]:
                assert request(base + "/download.php?version=" + version + "&from=0.0.0&package=" + name)[0] == 404
        finally:
            stop(proc)
    print("Both deployment ZIPs passed local HTTP lifecycle acceptance")

if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve())
