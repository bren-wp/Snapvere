#!/usr/bin/env python3
# Snapvere by Brendigo
"""Fixed-origin production acceptance. Read-only unless --exercise is explicit."""
import argparse
import base64
import hashlib
import json
import re
import secrets
import sys
import urllib.error
import urllib.request

BASE = "https://snpv.re"
SHARES = "/api/v1/shares"
LINKS = "/api/v1/links"
ORIGIN = "http://tauri.localhost"
TOKEN = re.compile(r"[A-Za-z0-9_-]{43}")
GRANT = re.compile(r"[0-9]{13}\.[A-Za-z0-9_-]{32}\.[A-Za-z0-9_-]{43}")
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


OPENER = urllib.request.build_opener(NoRedirect())


def require(condition, label):
    if not condition:
        raise RuntimeError(label)


def request(label, path, status, *, method="GET", headers=None, data=None, limit=4096):
    require(path.startswith("/") and not path.startswith("//") and not any(
        c in path for c in "?#\r\n"
    ), "Invalid probe route")
    req = urllib.request.Request(BASE + path, method=method, data=data,
                                 headers=headers or {})
    try:
        try:
            response = OPENER.open(req, timeout=20)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            require(response.status == status, f"{label}: unexpected HTTP {response.status}")
            require(response.geturl() == BASE + path, f"{label}: unexpected redirect")
            body = response.read(limit + 1)
            require(len(body) <= limit, f"{label}: oversized response")
            return response.headers, body
    except RuntimeError:
        raise
    except Exception:
        # Never log bearer credentials, URLs with capabilities, response
        # bodies or exception details that may contain private paths.
        raise RuntimeError(f"{label}: HTTPS request failed") from None


def read_json(label, headers, body):
    require(headers.get_content_type() == "application/json", f"{label}: expected JSON")
    try:
        value = json.loads(body)
    except (ValueError, UnicodeError):
        raise RuntimeError(f"{label}: invalid JSON") from None
    require(isinstance(value, dict), f"{label}: expected object")
    return value


def readonly():
    headers, body = request("Home", "/", 200, limit=262144)
    require(b'id="open-link"' in body and b'id="shorten-link"' in body,
            "Home: viewer or shortener is missing")
    require("no-store" in headers.get("Cache-Control", "").lower(),
            "Home: no-store header missing")
    require(headers.get("Referrer-Policy") == "no-referrer", "Home: referrer policy missing")
    for route, method, requested in [
        (SHARES + "/grant", "POST", []),
        (SHARES + "/resume/begin", "POST", ["authorization", "x-share-type",
                                           "x-share-size", "x-share-sha256", "x-share-ttl"]),
        (SHARES + "/resume/chunk", "POST", ["authorization", "content-type", "x-share-offset"]),
        (SHARES + "/resume/finish", "POST", ["authorization"]),
        (SHARES + "/" + secrets.token_urlsafe(32), "DELETE", ["authorization"]),
    ]:
        for origin in (ORIGIN, "https://tauri.localhost", "tauri://localhost"):
            preflight = {"Origin": origin, "Access-Control-Request-Method": method}
            if requested:
                preflight["Access-Control-Request-Headers"] = ", ".join(requested)
            cors, _ = request("Desktop CORS preflight", route, 204, method="OPTIONS",
                              headers=preflight)
            require(cors.get("Access-Control-Allow-Origin") == origin, "CORS: wrong origin")
            require(method in cors.get("Access-Control-Allow-Methods", "").upper(),
                    "CORS: method missing")
            allowed = {x.strip().lower() for x in cors.get(
                "Access-Control-Allow-Headers", "").split(",")}
            require(set(requested) <= allowed, "CORS: required headers missing")
    request("Unknown media", SHARES + "/" + secrets.token_urlsafe(32), 404)
    request("Private maintenance route", "/maintenance.php", 404)
    print("PASS: public viewer, HTTPS, desktop CORS, unavailable media and private maintenance")


def receipt(value, kind):
    url = value.get("url")
    secret = value.get("revocation")
    pattern = r"https://snpv\.re/" + (r"l/(?:[A-Za-z0-9_-]{22}|[A-Za-z0-9_-]{43})"
                                      if kind == "short" else TOKEN.pattern)
    require(isinstance(url, str) and re.fullmatch(pattern, url) is not None
            and isinstance(secret, str) and TOKEN.fullmatch(secret) is not None
            and type(value.get("expiresAt")) is int, "Invalid publication receipt")
    return url.rsplit("/", 1)[1], secret


def exercise_media():
    grant = None
    saved = None
    revoked = False
    try:
        grant_result = read_json("Grant", *request("Grant", SHARES + "/grant", 201,
                                 method="POST", headers={"Origin": ORIGIN}, data=b""))
        grant = grant_result.get("grant")
        require(isinstance(grant, str) and GRANT.fullmatch(grant) is not None, "Invalid grant")
        auth = {"Authorization": "Bearer " + grant, "Origin": ORIGIN}
        root = SHARES + "/resume/"
        digest = hashlib.sha256(PNG).hexdigest()
        spec = {**auth, "X-Share-Type": "image/png", "X-Share-Size": str(len(PNG)),
                "X-Share-SHA256": digest, "X-Share-TTL": "3600"}
        chunk = {**auth, "Content-Type": "application/octet-stream", "X-Share-Offset": "0"}
        expected = {"offset": 0, "size": len(PNG), "blockSize": 262144}
        require(read_json("Begin", *request("Begin", root+"begin", 200, method="POST",
                headers=spec, data=b"")) == expected, "Begin: wrong offset")
        expected["offset"] = len(PNG)
        require(read_json("Chunk", *request("Chunk", root+"chunk", 200, method="POST",
                headers=chunk, data=PNG)) == expected, "Chunk: wrong offset")
        require(read_json("Status", *request("Status", root+"status", 200, method="POST",
                headers=auth, data=b"")) == expected, "Status: wrong offset")
        require(read_json("Replay", *request("Replay", root+"chunk", 200, method="POST",
                headers=chunk, data=PNG)) == expected, "Replay: wrong offset")
        saved = receipt(read_json("Finish", *request("Finish", root+"finish", 201,
                        method="POST", headers=auth, data=b"")), "media")
        token, secret = saved
        endpoint = SHARES + "/" + token
        request("Viewer", "/" + token, 200, limit=262144)
        meta = read_json("Metadata", *request("Metadata", endpoint, 200))
        require(meta.get("sha256") == digest and meta.get("size") == len(PNG),
                "Metadata: digest or size mismatch")
        _, media = request("Preview", endpoint+"/media", 200)
        require(media == PNG, "Preview: media mismatch")
        _, part = request("Range", endpoint+"/media", 206, headers={"Range": "bytes=0-7"})
        require(part == PNG[:8], "Range: media mismatch")
        headers, downloaded = request("Download", endpoint+"/download", 200)
        require(downloaded == PNG and headers.get("Content-Disposition", "").startswith("attachment;"),
                "Download: expected verified attachment")
        require(receipt(read_json("Recover", *request("Recover", SHARES+"/recover", 200,
                        method="POST", headers=auth, data=b"")), "media") == saved,
                "Recover: changed capabilities")
        request("Revoke", endpoint, 204, method="DELETE",
                headers={"Authorization": "Bearer " + secret, "Origin": ORIGIN})
        revoked = True
        request("Revoked download", endpoint+"/download", 404)
        request("Revoked recovery", SHARES+"/recover", 404, method="POST", headers=auth, data=b"")
        print("PASS: disposable media begin, chunk, replay, finish, preview, download, range, recover, revoke")
    finally:
        if isinstance(grant, str) and GRANT.fullmatch(grant) and not revoked:
            try:
                auth = {"Authorization": "Bearer " + grant, "Origin": ORIGIN}
                if saved is None:
                    try:
                        saved = receipt(read_json("Cleanup recover", *request(
                            "Cleanup recover", SHARES+"/recover", 200, method="POST",
                            headers=auth, data=b"")), "media")
                    except RuntimeError:
                        request("Cleanup abort", SHARES+"/resume/abort", 204,
                                method="POST", headers=auth, data=b"")
                if saved is not None:
                    request("Cleanup revoke", SHARES+"/"+saved[0], 204, method="DELETE",
                            headers={"Authorization": "Bearer "+saved[1], "Origin": ORIGIN})
            except RuntimeError:
                print("WARNING: disposable media cleanup unconfirmed; original lifetime is one hour",
                      file=sys.stderr)


def exercise_short():
    destination = "https://snapvere.com/"
    saved = None
    revoked = False
    try:
        saved = receipt(read_json("Shorten", *request("Shorten", LINKS, 201, method="POST",
                        headers={"Origin": BASE, "Content-Type": "application/json"},
                        data=json.dumps({"url": destination, "ttl": 3600}).encode())), "short")
        token, secret = saved
        require(len(token) == 22, "Shorten: outdated identifier format")
        request("Short viewer", "/l/"+token, 200, limit=262144)
        meta = read_json("Short destination", *request("Short destination", LINKS+"/"+token, 200))
        require(meta.get("destination") == destination, "Short destination mismatch")
        request("Short revoke", LINKS+"/"+token, 204, method="DELETE",
                headers={"Authorization": "Bearer "+secret, "Origin": BASE})
        revoked = True
        request("Revoked short link", LINKS+"/"+token, 404)
        print("PASS: disposable short URL, destination preview, revoke")
    finally:
        if saved is not None and not revoked:
            try:
                request("Cleanup short revoke", LINKS+"/"+saved[0], 204, method="DELETE",
                        headers={"Authorization": "Bearer "+saved[1], "Origin": BASE})
            except RuntimeError:
                print("WARNING: disposable short link cleanup unconfirmed", file=sys.stderr)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--exercise", action="store_true", help="Create and revoke disposable test links")
    args = parser.parse_args()
    try:
        readonly()
        if args.exercise:
            exercise_media()
            exercise_short()
    except RuntimeError as error:
        print("FAIL:", error, file=sys.stderr)
        sys.exit(1)
